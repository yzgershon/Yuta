'use strict';
const net=require('node:net');
const os=require('node:os');
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const PHASES=new Set(['idle','loading','disabled','unavailable','listening','processing','complete','cancelled','error']);
const idleFlow=()=>({connected:false,ready:false,phase:'disconnected',text:'',level:0,elapsed:0,captureId:0,owner:'hotkey',hotkey:'Ctrl + Space',error:''});
function sanitizeState(data){
 if(!data||data.protocol!==1||!PHASES.has(data.phase))throw new Error('Unsupported Flow protocol');
 return {connected:true,ready:data.ready===true,phase:data.phase,text:typeof data.text==='string'?data.text.slice(0,200000):'',level:Number.isFinite(data.level)?Math.max(0,Math.min(1,data.level)):0,elapsed:Number.isFinite(data.elapsed)?Math.max(0,data.elapsed):0,captureId:Number.isSafeInteger(data.captureId)?data.captureId:0,owner:data.owner==='composer'?'composer':'hotkey',hotkey:typeof data.hotkey==='string'?data.hotkey.slice(0,80):'Ctrl + Space',error:typeof data.error==='string'?data.error.slice(0,600):'',hosted:data.hosted===true};
}
class FlowBridge{
 constructor(root,onState,{pipeName,connect=net.createConnection,launch=spawn,retryMs=2000}={}){
  this.root=root;this.onState=onState;this.connect=connect;this.launch=launch;this.retryMs=retryMs;
  this.pipeName=pipeName||`\\\\.\\pipe\\Notch.Flow.${os.userInfo().username.toLowerCase()}`;
  this.state=idleFlow();this.pending=new Map();this.seq=0;this.enabled=false;this.launchTried=false;
 }
 start({launch=true}={}){this.enabled=true;this.allowLaunch=launch;this.attach();}
 publish(data){if(JSON.stringify(this.state)===JSON.stringify(data))return;this.state=data;this.onState(data);}
 attach(){
  if(!this.enabled||this.socket)return;
  const socket=this.connect(this.pipeName);this.socket=socket;let buffer='';let failed=false;
  const handshake=setTimeout(()=>{failed=true;socket.destroy(new Error('Flow did not respond'));},5000);handshake.unref?.();
  socket.setEncoding('utf8');
  socket.on('data',chunk=>{
   buffer+=chunk;if(buffer.length>1024*1024){socket.destroy(new Error('Flow response is too large'));return;}
   let split;while((split=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,split);buffer=buffer.slice(split+1);
    try{const event=JSON.parse(line);if(event.type==='state'){const next=sanitizeState(event.data);clearTimeout(handshake);this.publish(next);}
     else if(event.type==='reply'){const p=this.pending.get(event.id);if(p){this.pending.delete(event.id);clearTimeout(p.timeout);event.ok?p.resolve(event.data):p.reject(new Error(String(event.error||'Flow action failed')));}}
    }catch(e){socket.destroy(e);break;}
   }
  });
  socket.on('error',e=>{failed=true;this.lastError=e.message;});
  socket.on('close',()=>{
   clearTimeout(handshake);if(this.socket===socket)this.socket=null;
   for(const p of this.pending.values()){clearTimeout(p.timeout);p.reject(new Error('Flow disconnected'));}this.pending.clear();
   this.publish({...idleFlow(),error:this.enabled?(this.launchError||'Connecting to Flow…'):''});
   if(this.enabled){if(failed&&this.allowLaunch&&!this.launchTried)this.startEngine();this.retry=setTimeout(()=>this.attach(),this.retryMs);this.retry.unref?.();}
  });
 }
 startEngine(){
  this.launchTried=true;
  const file=[path.join(this.root,'artifacts/payload',`win-${process.arch}`,'flow','GatedVoice.exe'),path.join(this.root,'artifacts/flow',`win-${process.arch}`,'GatedVoice.exe'),path.join(process.resourcesPath||this.root,'native','GatedVoice.exe'),path.join(process.resourcesPath||this.root,'flow','GatedVoice.exe')].find(p=>fs.existsSync(p));
  if(!file){this.launchError='The Flow engine is not installed for this architecture.';return;}
  this.child=this.launch(file,['--notch-host','--notch-parent',String(process.pid)],{windowsHide:true,stdio:'ignore'});
  this.child.on('error',e=>{this.launchError=e.message;});
  this.child.on('exit',()=>{this.child=null;if(this.enabled&&!this.state.connected)this.launchError='Another version of Flow may already be running. Close it, then reconnect Flow in Settings.';});
 }
 command(command){
  if(!['status','start','stop','cancel','settings','quitHosted'].includes(command))return Promise.reject(new Error('Unknown Flow action'));
  if(!this.state.connected||!this.socket?.writable)return Promise.reject(new Error(this.launchError||'Flow is not connected yet'));
  if(this.pending.size>=4)return Promise.reject(new Error('Wait for the current Flow action'));
  return new Promise((resolve,reject)=>{const id=String(++this.seq);const timeout=setTimeout(()=>{this.pending.delete(id);reject(new Error('Flow did not finish in time'));},command==='stop'?180000:8000);this.pending.set(id,{resolve,reject,timeout});this.socket.write(JSON.stringify({id,command})+'\n');});
 }
 async close(){
  this.enabled=false;clearTimeout(this.retry);
  if(this.child&&this.state.connected&&this.state.owner!=='composer'){
   try{await this.command('quitHosted');}catch{/* An engine can close before replying. Do not kill user-owned capture. */}
  }
  this.socket?.destroy();this.publish(idleFlow());
 }
 async reconnect(){await this.close();this.launchTried=false;this.launchError='';this.start();}
}
module.exports={FlowBridge,idleFlow,sanitizeState};
