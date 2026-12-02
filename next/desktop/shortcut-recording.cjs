'use strict';
// Only our shortcuts are paused. Flow, Windows and other apps keep their keys.
class ShortcutRecording {
 constructor(shortcuts,{onError=()=>{},onEnd=()=>{},setTimer=setTimeout,clearTimer=clearTimeout}={}){this.shortcuts=shortcuts;this.onError=onError;this.onEnd=onEnd;this.setTimer=setTimer;this.clearTimer=clearTimer;this.current=null;}
 command(owner,args){
  if(typeof args?.recording!=='boolean'||typeof args.id!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(args.id))throw Error('Invalid shortcut recording request');
  if(!args.recording){if(this.current?.owner===owner&&this.current.id===args.id)this.finish();return;}
  if(!owner||owner.isDestroyed()||!owner.isFocused())throw Error('Focus Yuta settings to record a shortcut.');
  if(this.current)this.finish();
  const current={owner,id:args.id,cleanups:[]};this.current=current;
  const finish=()=>{if(this.current===current)this.finish();};
  for(const [emitter,event]of [[owner,'blur'],[owner,'closed'],[owner.webContents,'destroyed'],[owner.webContents,'did-start-navigation']]){
   emitter.once(event,finish);current.cleanups.push(()=>emitter.removeListener(event,finish));
  }
  current.timer=this.setTimer(finish,30000);current.timer?.unref?.();
  try{this.shortcuts.suspend();}catch(error){this.finish();throw error;}
 }
 finish(){
  const current=this.current;if(!current)return;this.current=null;
  this.clearTimer(current.timer);for(const cleanup of current.cleanups)cleanup();
  for(const [key,message]of this.shortcuts.resume())this.onError(key,message);
  this.onEnd(current.owner,current.id);
 }
 dispose(){this.finish();}
}
module.exports={ShortcutRecording};
