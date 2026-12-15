'use strict';
// Reads the already-enabled, authenticated local GatedSpace API. Never enables
// its bridge, changes accounts, sends prompts or acknowledges a request on a timer.
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto');
const {execFile}=require('node:child_process'),{promisify}=require('node:util');const exec=promisify(execFile);
const hash=value=>crypto.createHash('sha256').update(value).digest('hex').slice(0,24);
const clean=(value,max=12000)=>typeof value==='string'?value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').slice(0,max):'';
function localOrigin(value){try{const u=new URL(value);return u.protocol==='http:'&&u.hostname==='127.0.0.1'&&u.port&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash?u.origin:null;}catch{return null;}}
function origins(config){return [...new Set(Object.values(config?.Web||{}).map(site=>localOrigin(site.Handlers?.['/']?.Proxy)).filter(Boolean))];}
async function discover(){for(const binary of ['C:/Program Files/Tailscale/tailscale.exe','tailscale.exe'])try{const {stdout}=await exec(binary,['serve','status','--json'],{windowsHide:true,timeout:5000,maxBuffer:250000});return origins(JSON.parse(stdout));}catch{}return [];}
function request(origin,route,token,body){
 if(!localOrigin(origin)||!/^\/api\/(mobile\/(sessions|(?:claude|codex)\/[^/?]+(?:\/answer)?)|sessions\/[^/?]+\/events\?limit=100)$/.test(route))return Promise.reject(new Error('Invalid local GatedSpace route'));
 return new Promise((resolve,reject)=>{const data=body===undefined?null:JSON.stringify(body);const req=http.request(origin+route,{method:data?'POST':'GET',headers:{...(token?{'x-bridge-token':token}:{}),...(data?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(data)}:{})}},res=>{let text='',size=0;res.on('data',chunk=>{size+=chunk.length;if(size>2_000_000){req.destroy(new Error('GatedSpace response was too large'));return;}text+=chunk;});res.on('end',()=>{try{resolve({status:res.statusCode,data:JSON.parse(text)});}catch{reject(new Error('GatedSpace returned an invalid response'));}});res.on('error',reject);});req.setTimeout(7000,()=>req.destroy(new Error('GatedSpace did not respond')));req.on('error',reject);req.end(data);});
}
function sessionFrom(live,view,history,previous){
 const messages=Array.isArray(view.messages)?view.messages:[],lastUser=messages.findLastIndex(m=>m.kind==='user'),turn=messages.slice(lastUser+1);
 const replies=turn.filter(m=>m.kind==='assistant').map(m=>clean(m.text)).filter(Boolean),summary=replies.at(-1)||'';
 const limited=!view.working&&/^(you.ve hit your .{0,40}limit|usage limit|rate limit)/i.test(summary);
 const last=messages.at(-1);
 const interrupted=last?.kind==='notice'&&/interrupt|cancelled|canceled|aborted/i.test(last.text||'');
 const status=view.questions?.length?'waiting':view.error?'error':interrupted?'interrupted':view.loading?'loading':view.working?'working':limited?'limited':summary?'complete':'idle';
 const activity=messages.filter(m=>m.kind==='activity').slice(-12);const signature=JSON.stringify([status,messages.at(-1)?.id,summary]);
 const updatedAt=previous?.signature===signature?previous.updatedAt:Date.now();
 const final=turn.findLast(m=>m.kind==='assistant'&&m.text?.trim());
 const completionKey=final?hash(JSON.stringify([messages[lastUser]?.id||'',final.id||summary])):'';
 return {id:hash(`${live.provider}:${live.sessionId}`),provider:live.provider,sessionId:live.sessionId,pane:live.key,cwd:clean(live.cwd||history?.cwd,2000),title:clean(view.title||live.title,160),model:'',status,step:status==='limited'?'Usage limit reached':status==='waiting'?'Waiting for you':status==='error'?clean(view.error,180):status==='working'?clean(activity.at(-1)?.title,180)||'Working':'Ready to review',summary,updatedAt,connection:'gatedspace',steps:activity.map(m=>({label:clean(m.title,200),at:updatedAt})),tokens:null,limits:null,signature,completionKey};
}
class GatedSpace{
 constructor({onUpdate,onNotice,discoverOrigins=discover,requestLocal=request,readToken=()=>fs.readFile(path.join(os.homedir(),'.superset/bridge-token'),'utf8')}){Object.assign(this,{onUpdate,onNotice,discoverOrigins,requestLocal,readToken});this.sessions=[];this.pending=new Map();this.dismissed=new Set();this.inflight=new Set();this.uncertain=new Set();this.status='disconnected';this.message='Open GatedSpace with its local connection enabled.';this.stopped=true;this.epoch=0;}
 snapshot(){return{sessions:this.sessions.map(({signature,...s})=>s),requests:[...this.pending.values()].filter(p=>!this.dismissed.has(p.id)).map(({raw,live,fingerprint,...p})=>({...p,acceptDisabled:p.acceptDisabled||this.uncertain.has(p.id),uncertain:this.uncertain.has(p.id)})),status:this.status,message:this.message};}
 publish(){this.onUpdate(this.snapshot());}
 async start(){if(!this.stopped)return;this.stopped=false;this.epoch++;await this.poll();}
 stop(){this.stopped=true;this.epoch++;clearTimeout(this.timer);this.pending.clear();this.sessions=[];this.origin=null;this.token=null;this.status='disabled';this.publish();}
 async discover(){this.origin=null;this.token=null;const candidates=await this.discoverOrigins();if(!candidates.length)return false;let token;try{token=(await this.readToken()).trim();}catch{return false;}if(!token||token.length>1000)return false;
  for(const origin of candidates){if(!localOrigin(origin))continue;try{const probe=await this.requestLocal(origin,'/api/mobile/sessions');if(probe.status!==401||probe.data?.error!=='unauthorized')continue;const response=await this.requestLocal(origin,'/api/mobile/sessions',token);if(response.status===200&&Array.isArray(response.data.sessions)){this.origin=origin;this.token=token;return true;}}catch{}}
  return false;
 }
 async api(route,body){if(!this.origin||!this.token)throw new Error('GatedSpace is not connected');const result=await this.requestLocal(this.origin,route,this.token,body);if(result.status!==200)throw new Error(clean(result.data?.error,200)||`GatedSpace returned ${result.status}`);return result.data;}
 async poll(){if(this.busy||this.stopped)return;this.busy=true;const epoch=this.epoch;try{
  if(!this.origin&&!await this.discover()){if(this.stopped||epoch!==this.epoch)return;this.status='disconnected';this.message='Open GatedSpace with its local connection enabled.';this.pending.clear();this.publish();return;}
  const data=await this.api('/api/mobile/sessions');const rows=(data.sessions||[]).filter(s=>['claude','codex'].includes(s.provider)&&/^pane-[a-f0-9-]+$/.test(s.key)&&typeof s.sessionId==='string').slice(0,12);const next=[],pending=new Map(),notices=[];let unavailable=0;
  // A bounded pair of concurrent reads avoids loading every historical session.
  for(let index=0;index<rows.length;index+=2)await Promise.all(rows.slice(index,index+2).map(async live=>{try{
   const endpoint=`/api/mobile/${live.provider}/${encodeURIComponent(live.key)}`;const view=await this.api(endpoint);if(view.sessionId!==live.sessionId)return;
   const previous=this.sessions.find(s=>s.provider===live.provider&&s.sessionId===live.sessionId),history=data.history?.find(s=>s.provider===live.provider&&s.sessionId===live.sessionId),session=sessionFrom(live,view,history,previous);next.push(session);
   if(previous&&previous.status!=='loading'&&session.status==='complete'&&session.summary&&
      (previous.status==='working'||previous.completionKey!==session.completionKey))notices.push(session);
   for(const raw of (view.questions||[]).slice(0,8)){
    if(typeof raw.id!=='string'||raw.questions?.some(q=>q.secret||!q.id||!q.question)||raw.questions?.length>4)continue;
    const questions=(raw.questions||[]).map((q,index)=>({id:String(index),header:clean(q.id,80),question:clean(q.question,2000),multiSelect:q.multiSelect===true,options:(q.options||[]).slice(0,8).map((label,i)=>({label:clean(label,300),description:clean(q.descriptions?.[i],1000)}))}));
    const fingerprint=JSON.stringify(raw);
    const id='gs-'+hash(JSON.stringify([live.provider,live.key,live.sessionId,raw.id,fingerprint]));pending.set(id,{id,sessionId:session.id,provider:live.provider,kind:questions.length?'question':'permission',tool:clean(raw.title,140),detail:clean(raw.detail),expires:Date.now()+60000,questions,alwaysLabel:null,acceptDisabled:raw.acceptDisabled===true,source:'gatedspace',raw,live,fingerprint});
   }
  }catch{unavailable++;const previous=this.sessions.find(s=>s.provider===live.provider&&s.sessionId===live.sessionId);if(previous)next.push({...previous,status:'disconnected',step:'Reconnecting to this session'});}}));
  if(this.stopped||epoch!==this.epoch)return;this.sessions=next;this.pending=pending;this.status='connected';this.message=`${next.length} open agent session${next.length===1?'':'s'}${unavailable?' ? reconnecting to '+unavailable:''}`;this.publish();for(const session of notices)this.onNotice?.(session);
 }catch{if(this.stopped||epoch!==this.epoch)return;this.origin=null;this.token=null;this.status='disconnected';this.message='GatedSpace is unavailable. Reconnecting…';this.pending.clear();this.sessions=this.sessions.map(s=>({...s,status:'disconnected',step:'Connection lost'}));this.publish();}finally{this.busy=false;if(!this.stopped){this.timer=setTimeout(()=>this.poll(),this.status==='connected'?2500:15000);this.timer.unref?.();}}}
 remember(set,id){set.add(id);if(set.size>512)set.delete(set.values().next().value);}
 async respond(args){const p=this.pending.get(args.id);if(!p||p.expires<Date.now()||this.dismissed.has(args.id))throw new Error('This GatedSpace request has expired');if(args.choice==='defer'){this.remember(this.dismissed,p.id);this.publish();return;}
  if(this.inflight.has(p.id)||this.uncertain.has(p.id))throw new Error('Inspect the original GatedSpace request before trying again');
  const allowed=p.kind==='question'?['answer','deny']:['allow','deny'];
  if(!allowed.includes(args.choice)||p.acceptDisabled&&args.choice!=='deny')throw new Error('This request must be handled in GatedSpace');
  this.inflight.add(p.id);let posted=false;
  try{const data=await this.api('/api/mobile/sessions');if(!data.sessions?.some(s=>s.key===p.live.key&&s.provider===p.live.provider&&s.sessionId===p.live.sessionId))throw new Error('The GatedSpace conversation changed');
   const endpoint=`/api/mobile/${p.live.provider}/${encodeURIComponent(p.live.key)}`,view=await this.api(endpoint),current=view.questions?.find(q=>q.id===p.raw.id);if(view.sessionId!==p.live.sessionId||!current||JSON.stringify(current)!==p.fingerprint)throw new Error('The GatedSpace request changed or was already answered');
   const answers=Object.create(null);if(p.kind==='question'&&args.choice!=='deny'){if(args.choice!=='answer')throw new Error('Answer each question');for(const [index,q] of p.raw.questions.entries()){const answer=args.answersById?.[String(index)]??args.answers?.[q.question];if(typeof answer!=='string'||!answer.trim()||answer.length>4000)throw new Error('Answer each question');answers[q.id]=answer;}}
   posted=true;const result=await this.api(endpoint+'/answer',{id:p.raw.id,allow:args.choice!=='deny',...(p.kind==='question'?{answers:Object.fromEntries(Object.entries(answers))}:{})});if(result.ok!==true)throw new Error('GatedSpace did not acknowledge the answer');this.remember(this.dismissed,p.id);this.pending.delete(p.id);this.publish();
  }catch(e){if(posted){this.remember(this.uncertain,p.id);this.publish();throw new Error('The reply could not be confirmed. Check this request in GatedSpace; it will not be resent automatically.');}throw e;}finally{this.inflight.delete(p.id);}
 }
}
module.exports={GatedSpace,localOrigin,origins,sessionFrom,request};
