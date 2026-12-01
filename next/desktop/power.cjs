'use strict';
const fs=require('node:fs'),path=require('node:path');
const MAX_MINUTES=7*24*60;

// A journal is accepted only for the exact two lid settings this feature owns.
// Interrupted awake requests are never resumed: Windows drops those with the process.
function readLid(value){
 if(!value||typeof value!=='object'||!/^[a-f0-9]{32}$/i.test(value.plan)||!Array.isArray(value.values)||value.values.length!==2)return null;
 const values=['ac','dc'].map(mode=>value.values.find(v=>v?.mode===mode));
 if(values.some(v=>!v||v.key!=='lid'||v.ours!==0||!Number.isInteger(v.before)||v.before<0||v.before>3))return null;
 return{plan:value.plan,values:values.map(({mode,before})=>({key:'lid',mode,before,ours:0}))};
}
class PowerControls{
 constructor({directory,native,blocker,onUpdate=()=>{},now=Date.now,monotonic}){
  Object.assign(this,{native,blocker,onUpdate,now});
  this.monotonic=monotonic||(now===Date.now?()=>performance.now():now);
  this.file=path.join(directory,'power-controls.json');this.saved={lid:null,session:null};this.block=null;this.error='';
  try{
   const value=JSON.parse(fs.readFileSync(this.file,'utf8'));
   this.saved.lid=readLid(value?.lid);
   if(value?.lid&&!this.saved.lid)this.error='The saved lid actions could not be read. Windows settings were left unchanged.';
  }catch(e){if(e.code!=='ENOENT')this.error='The saved power preferences could not be read. Windows settings were left unchanged.';}
 }
 save(){fs.mkdirSync(path.dirname(this.file),{recursive:true});fs.writeFileSync(this.file+'.tmp',JSON.stringify(this.saved));fs.renameSync(this.file+'.tmp',this.file);}
 start(){clearInterval(this.timer);this.release();this.saved.session=null;this.deadline=null;this.save();this.refresh();this.timer=setInterval(()=>this.tick(),1000);this.timer.unref?.();}
 capture(){const plan=this.native.active();return{plan,values:['ac','dc'].map(mode=>({key:'lid',mode,before:this.native.read(plan,'lid',mode),ours:0}))};}
 restore(record){
  if(!record)return;
  const failures=[];
  // Preserve settings changed elsewhere since our override. Leave the journal
  // intact on failure so an explicit retry can finish restoring the remainder.
  for(const value of record.values)try{if(this.native.read(record.plan,value.key,value.mode)===value.ours)this.native.write(record.plan,value.key,value.mode,value.before);}catch(e){failures.push(e);}
  try{this.native.apply(record.plan);}catch(e){failures.push(e);}
  if(failures.length)throw failures[0];
 }
 write(record){
  try{for(const value of record.values)this.native.write(record.plan,value.key,value.mode,value.ours);this.native.apply(record.plan);}
  catch(e){try{this.restore(record);}catch{/* Preserve the journal if rollback cannot finish. */}throw e;}
 }
 fail(error){this.error=error instanceof Error?error.message:String(error);this.refresh();}
 setLid(enabled){
  if(typeof enabled!=='boolean')throw new Error('Choose a lid behavior');
  try{
   if(enabled){
    const plan=this.native.active();
    if(this.saved.lid?.plan===plan&&this.saved.lid.values.every(v=>this.native.read(plan,v.key,v.mode)===0)){this.error='';return this.refresh();}
    if(this.saved.lid){this.restore(this.saved.lid);this.saved.lid=null;this.save();}
    const record=this.capture();this.saved.lid=record;this.save();this.write(record);
   }else{this.restore(this.saved.lid);this.saved.lid=null;this.save();}
   this.error='';return this.refresh();
  }catch(e){this.fail(e);throw e;}
 }
 startAwake(minutes){
  if(!Number.isInteger(minutes)||minutes<1||minutes>MAX_MINUTES)throw new Error('Choose a duration from 1 minute to 7 days');
  try{
   if(this.saved.session||this.block!==null)this.stopAwake();
   this.native.pulse();this.lastPulse=this.monotonic();
   this.block=this.blocker.start('prevent-app-suspension');
   this.deadline=this.monotonic()+minutes*60000;
   this.saved.session={expires:this.now()+minutes*60000,minutes};this.save();
   this.error='';return this.refresh();
  }catch(e){this.saved.session=null;this.deadline=null;try{this.release();}catch{}this.fail(e);throw e;}
 }
 release(){if(this.block!==null){this.blocker.stop(this.block);this.block=null;}}
 stopAwake(){
  this.saved.session=null;this.deadline=null;
  try{try{this.save();}finally{this.release();}this.error='';return this.refresh();}
  catch(e){this.fail(e);throw e;}
 }
 tick(){
  try{
   if(this.saved.session&&this.monotonic()>=this.deadline)this.stopAwake();
   else if(this.saved.session&&this.monotonic()-this.lastPulse>=20000){this.native.pulse();this.lastPulse=this.monotonic();}
   if(!this.lastRead||this.monotonic()-this.lastRead>=30000)this.refresh();
  }catch(e){this.saved.session=null;this.deadline=null;try{this.release();}catch{}this.fail(e);}
 }
 refresh(){
  // Monotonic time controls duration; wall-clock changes only update the label.
  if(this.saved.session&&this.deadline!=null)this.saved.session.expires=this.now()+Math.max(0,this.deadline-this.monotonic());
  try{
   const plan=this.native.active(),ac=this.native.read(plan,'lid','ac'),dc=this.native.read(plan,'lid','dc');
   this.state={available:true,lid:{battery:dc,plugged:ac,keepOn:ac===0&&dc===0,managed:this.saved.lid?.plan===plan},awake:this.saved.session?{...this.saved.session}:null,error:this.error};
  }catch(e){this.state={available:true,lid:null,awake:this.saved.session?{...this.saved.session}:null,error:this.error||'Lid settings are unavailable. '+e.message};}
  this.lastRead=this.monotonic();this.onUpdate(this.state);return this.state;
 }
 close(){clearInterval(this.timer);try{if(this.saved.session)this.stopAwake();}finally{this.release();}}
}
module.exports={PowerControls};
