'use strict';
class Morphs{
 constructor(settings,onUpdate,{now=Date.now}={}){this.settings=settings;this.onUpdate=onUpdate;this.now=now;this.prior={};this.state=null;this.serial=0;}
 push(kind,data={},duration=4000){const s=this.settings();if(s.smartMorph===false||s.morphActivation==='manual'&&!['batteryCritical','timerDone'].includes(kind))return;if(kind==='music'&&s.morphMusic===false||['power','batteryCritical'].includes(kind)&&s.morphPower===false||kind==='downloadDone'&&s.morphDownloads===false||kind==='timerDone'&&s.morphFocus===false)return;this.state={...data,kind,id:++this.serial,expires:this.now()+duration};this.onUpdate(this.state);}
 observe(name,data){const old=this.prior[name];this.prior[name]=data;
  if(name==='media'){
   // The first playing packet can also be the first packet we ever see.
   // Preserve an existing notice on metadata or cover updates for the same
   // song, and avoid restarting it for every position update.
   const changed=data&&(data.title!==old?.title||data.source!==old?.source||data.artist!==old?.artist);
   if(data?.playing&&data.title&&(changed||!old?.playing)){
    this.push('music',{title:data.title,detail:data.artist,artwork:data.artwork},4800);
   }else if(!data&&this.state?.kind==='music')this.dismiss();
  }
  if(name==='stats'&&old&&data?.battery!=null){if(data.charging!==old.charging)this.push('power',{title:data.charging?'Charging':'On battery',detail:`${Math.round(data.battery)}%`,value:data.battery,charging:data.charging},3500);else if(!data.charging&&data.battery<=20&&(old.battery>20||data.battery<=10&&old.battery>10))this.push('batteryCritical',{title:'Battery low',detail:`${Math.round(data.battery)}% remaining`,value:data.battery},6000);}
  if(name==='bluetooth'&&old?.devices&&data?.devices){const before=new Map(old.devices.map(d=>[d.id,d]));for(const d of data.devices){const previous=before.get(d.id);if((!previous&&d.connected)||(previous&&d.connected!==previous.connected))this.push('device',{title:d.name,deviceId:d.id,detail:d.connected?'Connected':'Disconnected',connected:d.connected,battery:d.battery},4500);else if(d.connected&&this.state?.kind==='device'&&this.state.deviceId===d.id&&this.state.expires>this.now()&&d.battery!=null&&this.state.battery!==d.battery){this.state={...this.state,battery:d.battery};this.onUpdate(this.state);}}}
 }
 dismiss(){this.state=null;this.onUpdate(null);}
}
module.exports={Morphs};
