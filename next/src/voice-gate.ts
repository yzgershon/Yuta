// Hysteresis plus a short release keeps words connected without scrolling in
// silence. This consumes endpoint levels, never speech recordings or transcripts.
export class VoiceGate {
 private lastSpeech=-Infinity;
 private started=-Infinity;
 private active=false;
 reset(){this.lastSpeech=-Infinity;this.started=-Infinity;this.active=false;}
 update(level:number,now:number){
  const threshold=this.active?.18:.28;
  if(Number.isFinite(level)&&level>=threshold){
   if(!Number.isFinite(this.started))this.started=now;
   if(this.active||now-this.started>=60){this.lastSpeech=now;this.active=true;}
  }else this.started=-Infinity;
  if(now-this.lastSpeech>=420)this.active=false;
  return this.active;
 }
}
