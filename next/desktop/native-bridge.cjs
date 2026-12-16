'use strict';
const {spawn}=require('node:child_process'),path=require('node:path'),fs=require('node:fs');
class NativeBridge{
 constructor(root,onEvent,{launch=spawn,resolveFile,retryBase=1000}={}){this.pending=new Map();this.seq=0;this.root=root;this.onEvent=onEvent;this.launch=launch;this.resolveFile=resolveFile;this.retryBase=retryBase;this.failures=0;this.closed=false;this.profile='balanced';}
 start(){
  if(this.process||this.closed)return;
  const candidates=[path.join(this.root,'artifacts/payload',`win-${process.arch}`,'native','Notch.Native.exe'),path.join(this.root,'artifacts/native',`win-${process.arch}`,'Notch.Native.exe'),path.join(process.resourcesPath||this.root,'native','Notch.Native.exe')];
  const file=this.resolveFile?.()||candidates.find(p=>fs.existsSync(p));
  if(!file){this.onEvent({type:'error',service:'native',error:'Native helper is not built for this architecture'});return;}
  const child=this.process=this.launch(file,[],{windowsHide:true,stdio:['pipe','pipe','pipe']});let input='',artwork=null;
  child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{
   input+=chunk;if(input.length>16*1024*1024){child.kill();this.onEvent({type:'error',service:'native',error:'Native response exceeded its size limit'});return;}
   let index;while((index=input.indexOf('\n'))>=0){const line=input.slice(0,index);input=input.slice(index+1);try{
    const event=JSON.parse(line);
    if(event.type==='media'){
     // Per-process cache. Neither a new helper nor an empty session can
     // inherit the cover of a previously selected player.
     if(event.data&&event.reuseArtwork===true)event.data.artwork=artwork;
     else artwork=event.data?.artwork||null;
     delete event.reuseArtwork;
    }
    if(event.type==='reply'){const pending=this.pending.get(event.id);if(pending){clearTimeout(pending.timeout);this.pending.delete(event.id);event.ok?pending.resolve(event.data):pending.reject(new Error(event.error));}}
    else{if(event.type==='ready'){clearTimeout(this.stable);this.stable=setTimeout(()=>{this.failures=0;},30000);this.stable.unref?.();void this.command('runtime.profile',{profile:this.profile}).catch(()=>{});}this.onEvent(event);}
   }catch{this.onEvent({type:'error',service:'native',error:'Unreadable native response'});}}
  });
  child.stderr.on('data',chunk=>this.onEvent({type:'error',service:'native',error:chunk.toString().slice(0,400)}));
  child.stdin.on('error',()=>{});child.on('error',e=>this.onEvent({type:'error',service:'native',error:e.message}));
  child.on('close',()=>{clearTimeout(this.stable);if(this.process!==child)return;this.process=null;for(const p of this.pending.values()){clearTimeout(p.timeout);p.reject(new Error('Native helper closed'));}this.pending.clear();if(!this.closed){this.onEvent({type:'disconnected'});const delay=Math.min(30000,this.retryBase*2**Math.min(5,this.failures++));this.retry=setTimeout(()=>this.start(),delay);this.retry.unref?.();}});
 }
 setProfile(profile){if(!['saver','balanced','best'].includes(profile))return;this.profile=profile;if(this.process?.stdin.writable)void this.command('runtime.profile',{profile}).catch(()=>{});}
 command(command,args={}){
  if(this.closed||!this.process?.stdin.writable)return Promise.reject(new Error('Windows service is unavailable'));
  if(this.pending.size>=64)return Promise.reject(new Error('Windows is busy; try again shortly'));
  return new Promise((resolve,reject)=>{const id=String(++this.seq),timeout=setTimeout(()=>{this.pending.delete(id);reject(new Error('Windows did not answer in time'));},12000);this.pending.set(id,{resolve,reject,timeout});this.process.stdin.write(JSON.stringify({id,command,args})+'\n');});
 }
 close(){this.closed=true;clearTimeout(this.retry);const child=this.process;if(!child)return;child.stdin.end();setTimeout(()=>{if(child.exitCode===null)child.kill();},2500).unref();}
}
module.exports={NativeBridge};
