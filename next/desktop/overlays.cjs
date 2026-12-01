'use strict';
const {BrowserWindow,screen,globalShortcut,desktopCapturer}=require('electron');
const fs=require('node:fs'),path=require('node:path');
class ScreenOverlays{
 constructor({options,secure,route,display,native,settings,brightness,directory,onUpdate,onError}){Object.assign(this,{options,secure,route,display,native,settings,brightness,onUpdate,onError});this.recovery=path.join(directory,'edge-light-recovery.json');this.light=null;this.cloaks=[];this.active=false;this.cloak=false;this.busy=false;this.samples=[];}
 windows(){return [this.light,...this.cloaks].filter(w=>w&&!w.isDestroyed());}
 state(){return{edgeLight:this.active,cloak:this.cloak,brightnessRaised:!!this.lease};}
 update(){this.onUpdate(this.state());for(const w of this.windows())w.webContents.send('notch:ui',{type:'overlaySettings',value:{width:this.settings().edgeLightWidth,warmth:this.settings().edgeLightWarmth}});}
 configure(){if(this.settings().cloakEnabled){if(!globalShortcut.isRegistered('Control+Alt+H')&&!globalShortcut.register('Control+Alt+H',()=>void this.toggleCloak().catch(this.onError)))this.onError(new Error('Ctrl + Alt + H is already used by another app.'));}else{globalShortcut.unregister('Control+Alt+H');this.hideCloak();}this.update();}
 async lightToggle(){if(this.busy)return;this.busy=true;try{if(this.active){await this.lightOff();return;}const d=this.display();const w=new BrowserWindow(this.options({...d.workArea,skipTaskbar:true,focusable:false,alwaysOnTop:true,resizable:false,title:'Notch Edge Light'}));this.light=w;this.secure(w);w.setIgnoreMouseEvents(true);w.setContentProtection(true);w.setAlwaysOnTop(true,'screen-saver');await this.route(w,'#edge-light');w.showInactive();this.active=true;
   const previous=this.brightness();if(previous!=null&&previous<100){try{this.lease={value:previous,displayId:String(d.id)};fs.writeFileSync(this.recovery,JSON.stringify(this.lease));await this.native('brightness.set',{value:100});}catch(e){this.onError(e);}}this.update();
  }finally{this.busy=false;}}
 async lightOff(){this.active=false;const w=this.light;this.light=null;if(w&&!w.isDestroyed())w.destroy();const lease=this.lease;this.lease=null;try{if(lease)await this.native('brightness.read');if(lease&&String(this.display().id)===lease.displayId&&this.brightness()===100)await this.native('brightness.set',{value:lease.value});fs.rmSync(this.recovery,{force:true});}finally{this.update();}}
 async recover(){if(this.active||this.busy)return;let saved;try{saved=JSON.parse(fs.readFileSync(this.recovery,'utf8'));}catch{return;}if(!saved||!Number.isFinite(saved.value)||saved.value<0||saved.value>100){fs.rmSync(this.recovery,{force:true});return;}if(String(this.display().id)!==saved.displayId)return;if(this.brightness()==null)return;if(this.brightness()===100)await this.native('brightness.set',{value:saved.value});fs.rmSync(this.recovery,{force:true});}
 async toggleCloak(){if(this.cloak){this.hideCloak();return;}if(!this.settings().cloakEnabled)throw new Error('Enable Invisibility Cloak in Widgets first.');if(this.cloakBusy)return;this.cloakBusy=true;try{
  const displays=screen.getAllDisplays();const sources=await desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:1600,height:1600}});
  this.cloak=true;
  for(const d of displays){const w=new BrowserWindow(this.options({...d.bounds,skipTaskbar:true,alwaysOnTop:true,resizable:false,title:'Notch Privacy'}));this.cloaks.push(w);this.secure(w);w.setAlwaysOnTop(true,'screen-saver');const source=sources.find(s=>s.display_id===String(d.id));w.notchPrivacyImage=source?.thumbnail.toDataURL()||null;await this.route(w,'#privacy');w.webContents.send('notch:ui',{type:'privacyImage',value:w.notchPrivacyImage});w.showInactive();}
  this.cloaks.find(w=>w.getBounds().x===this.display().bounds.x)?.focus();globalShortcut.register('Escape',()=>this.hideCloak());this.update();
 }catch(e){this.hideCloak();throw e;}finally{this.cloakBusy=false;}}
 hideCloak(){for(const w of this.cloaks)if(!w.isDestroyed())w.destroy();this.cloaks=[];this.cloak=false;globalShortcut.unregister('Escape');this.update();}
 pointer(point,inside){if(!this.settings().cloakEnabled||!inside||this.cloak||Date.now()<(this.shakeAfter||0)){this.samples=[];return;}const now=Date.now();this.samples.push({...point,time:now});this.samples=this.samples.filter(p=>now-p.time<750);let turns=0,distance=0,last=0;for(let i=1;i<this.samples.length;i++){const dx=this.samples[i].x-this.samples[i-1].x;if(Math.abs(dx)<5)continue;distance+=Math.abs(dx);const sign=Math.sign(dx);if(last&&sign!==last)turns++;last=sign;}if(turns>=5&&distance>210){this.samples=[];this.shakeAfter=now+3000;void this.toggleCloak().catch(this.onError);}}
 async displayChanged(){this.hideCloak();if(this.active)await this.lightOff();}
 async close(){globalShortcut.unregister('Control+Alt+H');this.hideCloak();await this.lightOff();}
}
module.exports={ScreenOverlays};
