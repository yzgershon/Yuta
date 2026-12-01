'use strict';
const {Worker}=require('node:worker_threads');const fs=require('node:fs'),path=require('node:path');
function browserRoots(){const local=process.env.LOCALAPPDATA||'',roaming=process.env.APPDATA||'';return[['Chrome',local,'Google/Chrome/User Data'],['Edge',local,'Microsoft/Edge/User Data'],['Brave',local,'BraveSoftware/Brave-Browser/User Data'],['Vivaldi',local,'Vivaldi/User Data'],['Opera',roaming,'Opera Software/Opera Stable'],['Opera GX',roaming,'Opera Software/Opera GX Stable'],['Arc',local,'Packages/TheBrowserCompany.Arc_ttt1ap7aakyb4/LocalCache/Local/Arc/User Data']].map(([name,root,sub])=>({name,path:path.join(root,sub)}));}
class Downloads{
 constructor({directory,dataDirectory,onUpdate=()=>{},onComplete=()=>{},roots=browserRoots()}){this.options={directory,roots};this.file=path.join(dataDirectory,'downloads.json');this.onUpdate=onUpdate;this.onComplete=onComplete;this.state={items:[],enabled:false,error:null};this.seen=new Map();this.initial=true;try{const saved=JSON.parse(fs.readFileSync(this.file,'utf8'));if(Array.isArray(saved))this.state.items=saved.filter(x=>x&&typeof x.id==='string'&&typeof x.name==='string'&&typeof x.path==='string'&&path.isAbsolute(x.path)&&Number.isFinite(x.startedAt)&&['complete','cancelled','interrupted'].includes(x.status)).slice(0,30);}catch{}}
 start(){
  if(this.worker)return;
  clearTimeout(this.retry);
  const worker=new Worker(path.join(__dirname,'downloads-worker.cjs'),{workerData:this.options});
  this.worker=worker;
  this.initial=true;
  this.busy=false;
  this.state.enabled=true;
  worker.on('message',data=>{
   if(this.worker!==worker)return;
   this.busy=false;
   if(data.error){this.state.error=data.error;this.onUpdate(this.state);}
   else this.accept(data.items);
  });
  worker.on('error',error=>{
   if(this.worker!==worker)return;
   this.state.error=error.message;
   this.onUpdate(this.state);
  });
  worker.on('exit',()=>{
   if(this.worker!==worker)return;
   this.worker=null;
   this.clearWatch();
   if(this.state.enabled){this.retry=setTimeout(()=>this.start(),3000);this.retry.unref();}
  });
  this.timer=setInterval(()=>this.poll(),2500);
  this.timer.unref();
  this.poll();
  try{
   this.watcher=fs.watch(this.options.directory,()=>{
    if(this.worker!==worker)return;
    clearTimeout(this.debounce);
    this.debounce=setTimeout(()=>this.poll(),350);
   });
   this.watcher.on('error',()=>{});
  }catch{}
  this.onUpdate(this.state);
 }
 clearWatch(){
  this.busy=false;
  clearInterval(this.timer);
  clearTimeout(this.debounce);
  this.watcher?.close();
  this.watcher=null;
 }
 poll(){if(this.busy||!this.worker)return;this.busy=true;this.worker.postMessage('poll');}
 accept(items){const initial=this.initial;this.initial=false;for(const item of items){const before=this.seen.get(item.id);if(!initial&&item.status==='complete'&&before&&['active','paused','stalled'].includes(before.status))this.onComplete(item);this.seen.set(item.id,item);}const map=new Map([...this.state.items,...items].map(x=>[x.id,x]));const ordered=[...map.values()].sort((a,b)=>b.startedAt-a.startedAt);const active=ordered.filter(x=>['active','paused','stalled'].includes(x.status));const history=ordered.filter(x=>!['active','paused','stalled'].includes(x.status)).slice(0,30);this.state={enabled:true,items:[...active,...history],error:null};this.onUpdate(this.state);const serialized=JSON.stringify(history);if(serialized!==this.saved){this.saved=serialized;try{fs.mkdirSync(path.dirname(this.file),{recursive:true});fs.writeFileSync(this.file+'.tmp',serialized);fs.renameSync(this.file+'.tmp',this.file);}catch(e){this.state.error=e.message;}}if(this.seen.size>200)this.seen=new Map(this.state.items.map(x=>[x.id,x]));}
 find(id){const item=this.state.items.find(x=>x.id===id);if(!item)throw new Error('Download no longer available');return item;}
 async stop(){
  const worker=this.worker;
  this.worker=null;
  this.state.enabled=false;
  clearTimeout(this.retry);
  this.clearWatch();
  this.onUpdate(this.state);
  if(worker)await worker.terminate();
 }
}
module.exports={Downloads,browserRoots};
