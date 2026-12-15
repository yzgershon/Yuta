'use strict';
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto');
const {execFile}=require('node:child_process'),{promisify}=require('node:util'),{Worker}=require('node:worker_threads');
const {GatedSpace}=require('./gatedspace.cjs');
const {clean}=require('./agent-observer.cjs');const exec=promisify(execFile);
const PROVIDERS=['claude','codex'];const MARKER='Notch.Hook.exe';
function hookConfig(original,provider,command,enabled){const next=structuredClone(original||{});next.hooks=next.hooks||{};for(const [event,groups] of Object.entries(next.hooks)){if(!Array.isArray(groups))throw new Error('Unrecognized existing hooks configuration');next.hooks[event]=groups.map(group=>({...group,hooks:(group.hooks||[]).filter(h=>!String(h.command||'').includes(MARKER))})).filter(g=>g.hooks.length);if(!next.hooks[event].length)delete next.hooks[event];}
 if(enabled)for(const event of ['SessionStart','UserPromptSubmit','PreToolUse','PostToolUse','Stop','SessionEnd','PermissionRequest']){(next.hooks[event]??=[]).push({matcher:'',hooks:[{type:'command',command,timeout:event==='PermissionRequest'||event==='PreToolUse'?120:5}]});}return next;}
function decision(p,answer){
 if(answer.choice==='defer')return{};
 if(p.kind==='question'){
  if(p.provider!=='claude'||answer.choice!=='answer')throw new Error('This provider does not support answering here');
  const answers={};for(const q of p.questions){const a=answer.answers?.[q.question];if(typeof a!=='string'||!a.trim()||a.length>4000)throw new Error('Answer each question');answers[q.question]=a;}
  return{hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:'allow',updatedInput:{...p.input,answers}}};
 }
 if(!['allow','deny','always'].includes(answer.choice))throw new Error('Choose Allow or Deny');
 const d={behavior:answer.choice==='deny'?'deny':'allow'};if(answer.choice==='deny')d.message='Declined by the user in Notch.';
 if(answer.choice==='always'){if(p.provider!=='claude'||!p.suggestion)throw new Error('A scoped persistent rule is unavailable for this request');d.updatedPermissions=[p.suggestion];}
 return{hookSpecificOutput:{hookEventName:'PermissionRequest',decision:d}};
}
class Agents{
 constructor({directory,root,settings,onUpdate,onNotice,shell,verification=false}){Object.assign(this,{directory,root,settings,onUpdate,onNotice,shell,verification});this.sessions=[];this.hooked=new Map();this.pending=new Map();this.files=new Map();this.connection=path.join(directory,'agent-connection.json');this.tokens=crypto.randomBytes(32).toString('hex');this.status={claude:'not-connected',codex:'not-connected',antigravity:'adapter-required'};this.error='';this.gated={sessions:[],requests:[],status:'disabled',message:''};this.gatedspace=new GatedSpace({onUpdate:data=>{this.gated=data;this.update();},onNotice:s=>this.onNotice?.(s)});}
 snapshot(){
  const combined=new Map();for(const s of this.sessions)combined.set(s.provider+':'+s.sessionId,s);
  for(const s of this.hooked.values()){const key=s.provider+':'+s.sessionId,observed=combined.get(key);combined.set(key,{...observed,...s,summary:s.summary||observed?.summary||'',tokens:observed?.tokens||null,limits:observed?.limits||null});}
  for(const s of this.gated.sessions){const key=s.provider+':'+s.sessionId,observed=combined.get(key);combined.set(key,{...observed,...s,cwd:s.cwd||observed?.cwd||'',tokens:observed?.tokens||null,limits:observed?.limits||null});}
  return{sessions:[...combined.values()].sort((a,b)=>Number(b.connection==='gatedspace')-Number(a.connection==='gatedspace')||b.updatedAt-a.updatedAt).slice(0,32),requests:[...this.gated.requests,...[...this.pending.values()].map(p=>({id:p.id,sessionId:p.sessionId,provider:p.provider,kind:p.kind,tool:p.tool,detail:p.detail,questions:p.questions,expires:p.expires,alwaysLabel:p.suggestion?JSON.stringify(p.suggestion.rules):null}))],providers:this.status,error:this.error,observing:this.settings().agentObserve===true,gatedspace:{status:this.gated.status,message:this.gated.message}};
 }
 update(){this.onUpdate(this.snapshot());}
 observed(rows){
  for(const row of rows){
   if(row.status!=='complete'||!row.summary||Date.now()-row.updatedAt>60000)continue;
   if(this.gated.sessions.some(session=>session.provider===row.provider&&session.sessionId===row.sessionId)||this.hooked.has(row.provider+':'+row.sessionId))continue;
   const previous=this.sessions.find(session=>session.provider===row.provider&&session.sessionId===row.sessionId);
   if(previous&&(previous.status!=='complete'||previous.summary!==row.summary))this.onNotice?.(row);
  }
  this.sessions=rows;this.update();
 }
 async start(){if(this.server)return;this.server=http.createServer((req,res)=>void this.receive(req,res));this.server.requestTimeout=120000;this.server.headersTimeout=5000;this.server.maxConnections=20;await new Promise((resolve,reject)=>{this.server.once('error',reject);this.server.listen(0,'127.0.0.1',resolve);});fs.mkdirSync(this.directory,{recursive:true});fs.writeFileSync(this.connection,JSON.stringify({url:`http://127.0.0.1:${this.server.address().port}/hook`,token:this.tokens}),{mode:0o600});this.configure();this.timer=setInterval(()=>this.update(),5000);this.timer.unref?.();}
 configure(){if(this.settings().gatedspaceEnabled!==false&&!this.verification)void this.gatedspace.start();else this.gatedspace.stop();if(this.settings().agentObserve&&!this.verification&&!this.worker){this.worker=new Worker(path.join(__dirname,'agent-worker.cjs'));this.worker.on('message',rows=>this.observed(rows));this.worker.on('error',e=>{this.error=e.message;this.update();});this.worker.on('exit',()=>{this.worker=null;});}else if((!this.settings().agentObserve||this.verification)&&this.worker){void this.worker.terminate();this.worker=null;this.sessions=[];}this.update();}
 async receive(req,res){const deny=(status=400)=>{res.writeHead(status);res.end('{}');};if(req.method!=='POST'||req.url!=='/hook'||req.headers.origin||req.headers['x-notch-token']!==this.tokens)return deny(403);if(!String(req.headers['content-type']).startsWith('application/json'))return deny();
  let body='';try{for await(const chunk of req){body+=chunk;if(body.length>250000)return deny(413);}const {provider,event:e}=JSON.parse(body);if(!PROVIDERS.includes(provider)||!e||typeof e.session_id!=='string'||e.session_id.length>200)return deny();this.status[provider]='connected';const key=provider+':'+e.session_id;const previous=this.hooked.get(key);const session=previous||{id:crypto.createHash('sha256').update(key).digest('hex').slice(0,24),provider,sessionId:e.session_id,title:'Agent session',model:'',cwd:'',steps:[],summary:'',connection:'hook',tokens:null,limits:null};session.cwd=clean(e.cwd,2000)||session.cwd;session.model=clean(e.model,100)||session.model;session.updatedAt=Date.now();session.status='working';const type=e.hook_event_name,input=e.tool_input||{};
   if(type==='UserPromptSubmit'){session.title=clean(e.prompt,120)||session.title;session.summary='';}
   session.step=type==='PreToolUse'?clean(e.tool_name,80):type==='PostToolUse'?'Working':type==='Stop'?'Completed':type==='SessionEnd'?'Session closed':'Thinking';
   if(type==='PreToolUse'){session.step+=(input.file_path?' · '+clean(input.file_path,180):input.description?' · '+clean(input.description,180):'');session.steps=[...session.steps,{label:session.step,at:Date.now()}].slice(-20);}
   if(type==='Stop'){session.status='complete';session.summary=clean(e.last_assistant_message,12000)||session.summary;this.onNotice?.(session);}
   if(type==='SessionEnd')session.status='disconnected';this.hooked.set(key,session);if(this.hooked.size>32)this.hooked.delete(this.hooked.keys().next().value);
   const question=provider==='claude'&&type==='PreToolUse'&&e.tool_name==='AskUserQuestion'&&Array.isArray(input.questions);
   const permitted=this.settings().agentApprovals==='all'||this.settings().agentApprovals==='claude'&&provider==='claude';
   if(permitted&&(type==='PermissionRequest'||question)&&this.pending.size<8){
    const id=crypto.randomUUID();const questions=question?input.questions.slice(0,4).map(q=>({question:clean(q.question,2000),header:clean(q.header,80),multiSelect:q.multiSelect===true,options:(q.options||[]).slice(0,8).map(o=>({label:clean(o.label,300),description:clean(o.description,1000)}))})):[];
    const suggestion=provider==='claude'?(e.permission_suggestions||[]).find(p=>p.type==='addRules'&&p.behavior==='allow'&&['localSettings','projectSettings','userSettings'].includes(p.destination)&&p.rules?.length===1&&p.rules[0].toolName===e.tool_name&&typeof p.rules[0].ruleContent==='string'&&p.rules[0].ruleContent.length>0&&!p.rules[0].ruleContent.includes('*')):null;
    const p={id,provider,sessionId:session.id,kind:question?'question':'permission',tool:clean(e.tool_name,120),detail:clean(JSON.stringify(input,null,2),12000),questions,input,suggestion,expires:Date.now()+110000,res};
    session.status='waiting';session.step=question?'Waiting for your answer':'Permission requested';this.pending.set(id,p);p.timer=setTimeout(()=>this.finish(id,{}),110000);res.on('close',()=>{if(this.pending.has(id)){clearTimeout(p.timer);this.pending.delete(id);session.status='working';this.update();}});this.update();return;
   }
   this.update();res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');
  }catch{if(!res.headersSent)deny();else res.end();}
 }
 finish(id,result){const p=this.pending.get(id);if(!p)throw new Error('This request has expired or was already answered');clearTimeout(p.timer);this.pending.delete(id);const s=[...this.hooked.values()].find(s=>s.id===p.sessionId);if(s){s.status='working';s.step='Response sent';}p.res.writeHead(200,{'Content-Type':'application/json'});p.res.end(JSON.stringify(result));this.update();}
 respond(args){if(typeof args.id==='string'&&args.id.startsWith('gs-'))return this.gatedspace.respond(args);const p=this.pending.get(args.id);if(!p||p.expires<Date.now())throw new Error('This request has expired');this.finish(args.id,decision(p,args));}
 session(id){const s=this.snapshot().sessions.find(s=>s.id===id);if(!s||!path.isAbsolute(s.cwd))throw new Error('The session has no available working folder');return s;}
 async workspace(id){const s=this.session(id);const {stdout}=await exec('git',['--no-pager','-c','core.fsmonitor=false','-C',s.cwd,'diff','--no-ext-diff','--no-textconv','--numstat','HEAD'],{windowsHide:true,timeout:6000,maxBuffer:1000000});const rows=stdout.trim().split('\n').filter(Boolean).slice(0,200).map(line=>{const [added,removed,...name]=line.split('\t');const file=name.join('\t');const key=crypto.createHash('sha256').update(s.cwd+'\0'+file).digest('hex');this.files.set(key,{cwd:s.cwd,file});return{id:key,file,added:Number(added)||0,removed:Number(removed)||0,binary:added==='-'};});return rows;}
 async diff(id){const file=this.files.get(id);if(!file)throw new Error('Refresh the changed files first');const {stdout}=await exec('git',['--no-pager','-c','core.fsmonitor=false','-C',file.cwd,'diff','--no-ext-diff','--no-textconv','HEAD','--',file.file],{windowsHide:true,timeout:6000,maxBuffer:1000000});return stdout.slice(0,200000);}
 async open(id,kind){const s=this.session(id);if(kind==='folder'){const err=await this.shell.openPath(s.cwd);if(err)throw new Error(err);return;}if(kind==='editor'){await this.shell.openExternal('vscode://file/'+s.cwd.replace(/\\/g,'/').split('/').map(encodeURIComponent).join('/'));return;}throw new Error('Choose folder or editor');}
 async install(provider,enabled){if(!PROVIDERS.includes(provider))throw new Error('Unknown provider');const base=provider==='claude'?process.env.CLAUDE_CONFIG_DIR||path.join(os.homedir(),'.claude'):process.env.CODEX_HOME||path.join(os.homedir(),'.codex');const file=path.join(base,provider==='claude'?'settings.json':'hooks.json');const helper=[path.join(this.root,'artifacts/payload',`win-${process.arch}`,'hook',MARKER),path.join(this.root,'artifacts','hook',`win-${process.arch}`,MARKER),path.join(process.resourcesPath||this.root,'native',MARKER),path.join(process.resourcesPath||this.root,'hook',MARKER)].find(p=>fs.existsSync(p));if(enabled&&!helper)throw new Error('The agent hook helper is missing');let original={};try{original=JSON.parse(await fsp.readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw new Error('Existing hook settings could not be parsed; they were not changed');}
  const command=`"${helper?.replace(/\\/g,'/')}" --provider ${provider} --connection "${this.connection.replace(/\\/g,'/')}"`;const next=hookConfig(original,provider,command,enabled);await fsp.mkdir(base,{recursive:true});if(fs.existsSync(file))await fsp.copyFile(file,file+'.notch-backup-'+Date.now());await fsp.writeFile(file+'.notch-tmp',JSON.stringify(next,null,2)+'\n');await fsp.rename(file+'.notch-tmp',file);this.status[provider]=enabled?'review-required':'not-connected';this.update();return{file,review:enabled};
 }
 async close(){this.gatedspace.stop();clearInterval(this.timer);if(this.worker)await this.worker.terminate();for(const id of [...this.pending.keys()])this.finish(id,{});this.server?.close();this.server?.closeAllConnections();}
}
module.exports={Agents,hookConfig,decision};
