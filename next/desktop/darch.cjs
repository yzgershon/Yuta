'use strict';
const {spawn}=require('node:child_process'),fs=require('node:fs'),path=require('node:path');
const ORIGIN='https://darch-sepia.vercel.app';
const sections=['today','assignments','calendar','focus','timelog','grades','games','sat','settings','admin'];
function frameUrl(value){const url=new URL(value);if(url.origin!==ORIGIN||url.pathname!=='/yuta'||url.search||!/^#dt\.[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}$/.test(url.hash))throw new Error('Invalid Darch workspace URL');return url.href;}
class Darch {
 constructor({root,directory,onUpdate,verification=false,launch=spawn}){Object.assign(this,{root,directory,onUpdate,verification,launch});this.pending=new Map();this.serial=0;this.failures=0;this.closed=false;}
 publish(data){this.state=data;this.onUpdate(data);}
 start(){
  if(this.closed||this.child)return;
  const file=[path.join(this.root,'artifacts/payload',`win-${process.arch}`,'darch','Notch.Darch.exe'),path.join(this.root,'artifacts/darch',`win-${process.arch}`,'Notch.Darch.exe'),path.join(process.resourcesPath||this.root,'native/Notch.Darch.exe'),path.join(process.resourcesPath||this.root,'darch/Notch.Darch.exe')].find(fs.existsSync);
  if(!file){this.publish({status:'unavailable',message:'The Darch service is missing from this build.',snapshot:null,clockOffset:0});return;}
  const child=this.child=this.launch(file,[this.directory,...(this.verification?['--verify']:[])],{windowsHide:true,stdio:['pipe','pipe','pipe']});let input='';
  child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{input+=chunk;if(input.length>2_000_000){child.kill();return;}let pos;while((pos=input.indexOf('\n'))>=0){const line=input.slice(0,pos);input=input.slice(pos+1);try{const event=JSON.parse(line);if(event.type==='state')this.publish(event.data);else if(event.type==='reply'){const p=this.pending.get(event.id);if(p){this.pending.delete(event.id);clearTimeout(p.timer);event.ok?p.resolve(event.data):p.reject(new Error(event.error));}}}catch{}}});
  child.stdin.on('error',()=>{});child.stderr.resume();child.on('error',()=>this.publish({status:'unavailable',message:'Darch could not start.',snapshot:null,clockOffset:0}));
  child.on('close',()=>{if(this.child!==child)return;this.child=null;for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(new Error('Darch service closed.'));}this.pending.clear();if(!this.closed){this.publish({...this.state,status:'offline',message:'Reconnecting to Darch…'});this.retry=setTimeout(()=>this.start(),Math.min(30000,1000*2**Math.min(5,this.failures++)));this.retry.unref?.();}});
 }
 async command(name,args={}){
  const key=name.replace(/^darch\./,'');if(!['state','refresh','connect','disconnect','frame','focus','open'].includes(key))throw new Error('Unknown Darch command');
  if(key==='open'&&!sections.includes(args.section))args={section:'today'};
  if(!this.child?.stdin.writable)throw new Error('Darch service is unavailable.');
  if(this.pending.size>=8)throw new Error('Darch is busy.');
  const data=await new Promise((resolve,reject)=>{const id=String(++this.serial),timer=setTimeout(()=>{this.pending.delete(id);reject(new Error('Darch did not respond. Try again.'));},35000);this.pending.set(id,{resolve,reject,timer});this.child.stdin.write(JSON.stringify({id,command:key,args})+'\n');});
  return key==='frame'?{url:frameUrl(data.url)}:data;
 }
 close(){this.closed=true;clearTimeout(this.retry);const child=this.child;if(!child)return;child.stdin.end();setTimeout(()=>{if(child.exitCode===null)child.kill();},2500).unref();}
}
module.exports={Darch,frameUrl,ORIGIN,sections};
