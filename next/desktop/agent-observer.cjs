'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {createHash}=require('node:crypto');
const clean=(v,n=600)=>typeof v==='string'?v.replace(/[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,n):'';
const text=c=>typeof c==='string'?c:Array.isArray(c)?c.filter(x=>['text','output_text','input_text'].includes(x.type)).map(x=>x.text||'').join('\n'):'';
function createSession(provider,file){return{id:createHash('sha256').update(provider+file).digest('hex').slice(0,24),provider,file,sessionId:'',cwd:'',title:'Agent session',model:'',status:'idle',step:'',summary:'',updatedAt:0,steps:[],tokens:null,limits:null,connection:'observed'};}
function step(s,name,input,at){const target=clean(input?.file_path||input?.path||input?.description||input?.command,180);s.step=clean(name,80)+(target?' · '+target:'');s.status='working';s.steps=[...s.steps,{at,label:s.step}].slice(-20);}
function consume(s,event){
 const at=Date.parse(event.timestamp||event.message?.timestamp)||0;if(at)s.updatedAt=Math.max(s.updatedAt,at);
 if(event.cwd)s.cwd=clean(event.cwd,2000);if(event.sessionId)s.sessionId=clean(event.sessionId,200);
 if(s.provider==='codex'){
  const p=event.payload||{};
  if(event.type==='session_meta'){s.sessionId=clean(p.id,200);s.cwd=clean(p.cwd,2000);}
  if(event.type==='turn_context')s.model=clean(p.model,100);
  if(event.type==='event_msg'){
   if(p.type==='user_message'){s.title=clean(p.message,120)||s.title;s.status='working';s.summary='';}
   if(p.type==='task_started')s.status='working';
   if(p.type==='task_complete'){s.status='complete';s.summary=clean(p.last_agent_message,12000)||s.summary;s.step='Completed';}
   if(p.type==='turn_aborted'){s.status='interrupted';s.step='Interrupted';}
   if(p.type==='token_count'){s.tokens=p.info?.total_token_usage||s.tokens;s.limits=p.rate_limits||s.limits;}
  }
  if(event.type==='response_item'){
   if(['function_call','custom_tool_call'].includes(p.type)){let input={};try{input=JSON.parse(p.arguments||p.input||'{}');}catch{}step(s,p.name,input,at);}
   if(p.type==='message'&&p.role==='assistant'&&p.channel!=='analysis'){const answer=clean(text(p.content),12000);if(answer)s.summary=answer;}
  }
 }else if(s.provider==='claude'){
  if(event.type==='user'&&!event.isMeta){const v=text(event.message?.content);if(v){s.title=clean(v,120);s.status='working';s.summary='';}}
  if(event.type==='assistant'){
   const m=event.message||{};s.model=clean(m.model,100)||s.model;
   for(const c of m.content||[])if(c.type==='tool_use')step(s,c.name,c.input,at);
   const answer=clean(text(m.content),12000);if(answer)s.summary=answer;
   if(m.stop_reason==='end_turn'){s.status='complete';s.step='Completed';}
   if(m.usage)s.tokens={input_tokens:m.usage.input_tokens,output_tokens:m.usage.output_tokens,cached_input_tokens:m.usage.cache_read_input_tokens,scope:'Last message'};
  }
  if(event.type==='system'&&event.subtype==='turn_duration'){s.status='complete';s.step='Completed';}
 }
 return s;
}
class AgentObserver{
 constructor(onUpdate,{roots,interval=2500}={}){this.onUpdate=onUpdate;this.roots=roots||[{provider:'claude',dir:path.join(process.env.CLAUDE_CONFIG_DIR||path.join(os.homedir(),'.claude'),'projects'),depth:2},{provider:'codex',dir:path.join(process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),'sessions'),depth:4}];this.interval=interval;this.files=new Map();this.sessions=new Map();this.active=false;this.nextScan=0;}
 async discover(){const candidates=[];for(const root of this.roots){const walk=async(dir,depth)=>{if(!depth||candidates.length>4000)return;let entries;try{entries=await fs.readdir(dir,{withFileTypes:true});}catch{return;}for(const e of entries){if(e.isSymbolicLink())continue;const file=path.join(dir,e.name);if(e.isDirectory()&&e.name!=='subagents')await walk(file,depth-1);else if(e.isFile()&&e.name.endsWith('.jsonl')){const st=await fs.stat(file).catch(()=>null);if(st&&Date.now()-st.mtimeMs<7*86400000)candidates.push({file,provider:root.provider,mtime:st.mtimeMs});}}};await walk(root.dir,root.depth);}
  candidates.sort((a,b)=>b.mtime-a.mtime);this.selected=candidates.slice(0,24);this.nextScan=Date.now()+30000;
 }
 async read({file,provider}){const st=await fs.stat(file).catch(()=>null);if(!st)return;let cursor=this.files.get(file);if(cursor&&cursor.size===st.size&&cursor.mtime===st.mtimeMs)return;let session=this.sessions.get(file)||createSession(provider,file);let start=cursor&&st.size>=cursor.size?cursor.size:Math.max(0,st.size-524288),partial=cursor&&start===cursor.size?cursor.partial:'';
  const handle=await fs.open(file,'r');try{if(!cursor&&start){const first=Buffer.alloc(Math.min(8192,st.size));await handle.read(first,0,first.length,0);try{consume(session,JSON.parse(first.toString('utf8').split('\n')[0]));}catch{}}
   const length=Math.min(524288,st.size-start);if(st.size-start>length){start=st.size-length;partial='';}const bytes=Buffer.alloc(length);await handle.read(bytes,0,length,start);let lines=(partial+bytes.toString('utf8')).split('\n');if(!cursor&&start)lines.shift();partial=lines.pop()||'';for(const line of lines){if(line.length>300000)continue;try{consume(session,JSON.parse(line));}catch{}}this.files.set(file,{size:start+length,mtime:st.mtimeMs,partial:partial.slice(-300000)});this.sessions.set(file,session);
  }finally{await handle.close();}
 }
 snapshot(){return [...this.sessions.values()].filter(s=>s.sessionId||s.cwd).sort((a,b)=>b.updatedAt-a.updatedAt).slice(0,24).map(s=>({...s,file:undefined,status:s.status==='working'&&Date.now()-s.updatedAt>180000?'idle':s.status}));}
 async poll(){if(!this.active||this.busy)return;this.busy=true;try{if(Date.now()>this.nextScan)await this.discover();await Promise.all((this.selected||[]).map(s=>this.read(s)));if(this.active)this.onUpdate(this.snapshot());}catch{}finally{this.busy=false;}}
 start(){if(this.active)return;this.active=true;void this.poll();this.timer=setInterval(()=>void this.poll(),this.interval);this.timer.unref?.();}
 stop(){this.active=false;clearInterval(this.timer);this.files.clear();this.sessions.clear();this.selected=[];this.nextScan=0;}
}
module.exports={AgentObserver,createSession,consume,clean};
