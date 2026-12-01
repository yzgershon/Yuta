'use strict';
const fs=require('node:fs'),path=require('node:path');
class CaptureService{
 constructor(electron,directory,onState,getDisplay){this.e=electron;this.directory=directory;this.onState=onState;this.getDisplay=getDisplay;this.state={status:'idle',startedAt:0,bytes:0,file:'',error:''};this.queue=Promise.resolve();this.install();}
 publish(changes){Object.assign(this.state,changes);this.onState({...this.state});}
 trusted(event){return this.worker&&!this.worker.isDestroyed()&&event.sender===this.worker.webContents&&event.senderFrame===event.sender.mainFrame;}
 install(){
  const ipc=this.e.ipcMain;
  ipc.handle('capture:config',event=>{if(!this.trusted(event))throw new Error('Unknown capture window');return this.config;});
  ipc.handle('capture:chunk',async(event,bytes)=>{if(!this.trusted(event)||!this.output)throw new Error('Recording is not active');if(!(bytes instanceof Uint8Array)||bytes.byteLength>16*1024*1024)throw new Error('Invalid recording chunk');this.queue=this.queue.then(async()=>{let offset=0;while(offset<bytes.byteLength){const result=await this.output.write(bytes,offset,bytes.byteLength-offset);if(!result.bytesWritten)throw new Error('Recording storage stopped accepting data');offset+=result.bytesWritten;}});await this.queue;this.publish({bytes:this.state.bytes+bytes.byteLength});});
  ipc.handle('capture:status',async(event,data)=>{if(!this.trusted(event))throw new Error('Unknown capture window');if(data.type==='started'){this.publish({status:'recording',startedAt:Date.now()});this.startResolve?.();this.startResolve=null;}else if(data.type==='stopped')await this.finish();else if(data.type==='error')await this.fail(String(data.message||'Recording failed').slice(0,500));});
  ipc.handle('capture:region',(event,region)=>{if(!this.picker||event.sender!==this.picker.webContents||event.senderFrame!==event.sender.mainFrame)throw new Error('Unknown selection');const d=this.getDisplay();if(region!==null&&(!['x','y','width','height'].every(k=>Number.isFinite(region[k]))||region.width<16||region.height<16||region.x<0||region.y<0||region.x+region.width>d.bounds.width+1||region.y+region.height>d.bounds.height+1))throw new Error('Invalid area');this.regionResolve?.(region);this.regionResolve=null;this.picker.close();});
 }
 async selectArea(){
  if(this.picker)throw new Error('Finish selecting an area first');const d=this.getDisplay();
  this.picker=new this.e.BrowserWindow({...d.bounds,show:false,transparent:true,frame:false,alwaysOnTop:true,skipTaskbar:true,resizable:false,hasShadow:false,webPreferences:{preload:path.join(__dirname,'capture/preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,partition:'notch-area'}});
  this.picker.setContentProtection(true);this.lockNavigation(this.picker);const promise=new Promise(resolve=>this.regionResolve=resolve);
  this.picker.on('closed',()=>{this.picker=null;this.regionResolve?.(null);this.regionResolve=null;});await this.picker.loadFile(path.join(__dirname,'capture/region.html'));this.picker.show();return promise;
 }
 lockNavigation(window){window.webContents.setWindowOpenHandler(()=>({action:'deny'}));window.webContents.on('will-navigate',event=>event.preventDefault());}
 async start(args={}){
  if(['starting','recording','stopping'].includes(this.state.status))throw new Error('A recording is already active');
  const d=this.getDisplay();const microphone=args.microphone===true;const systemAudio=args.systemAudio!==false;
  this.publish({status:'starting',error:'',bytes:0,file:'',startedAt:0});
  try{
   const region=args.mode==='area'?await this.selectArea():null;if(args.mode==='area'&&!region){this.publish({status:'idle'});return;}
   const sources=await this.e.desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:0,height:0}});const source=sources.find(s=>s.display_id===String(d.id));if(!source)throw new Error('The selected display is unavailable');
   fs.mkdirSync(this.directory,{recursive:true});const stamp=new Date().toISOString().replace(/[:.]/g,'-');this.file=path.join(this.directory,`Recording-${stamp}.webm`);this.temp=this.file+'.partial';this.output=await fs.promises.open(this.temp,'wx');this.queue=Promise.resolve();
   this.config={systemAudio,microphone,region,displayWidth:d.bounds.width,displayHeight:d.bounds.height};
   const w=this.worker=new this.e.BrowserWindow({show:false,width:320,height:200,skipTaskbar:true,webPreferences:{preload:path.join(__dirname,'capture/preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false,partition:'notch-capture'}});this.lockNavigation(w);w.setContentProtection(true);
   const session=w.webContents.session;
   const allowed=(wc,permission,details)=>wc===w.webContents&&this.worker===w&&['starting','recording','stopping'].includes(this.state.status)&&(permission==='display-capture'||permission==='media'&&microphone&&(details.mediaType==='audio'||Array.isArray(details.mediaTypes)&&details.mediaTypes.length>0&&details.mediaTypes.every(type=>type==='audio')));
   session.setPermissionCheckHandler((wc,p,origin,details)=>allowed(wc,p,details));session.setPermissionRequestHandler((wc,p,cb,details)=>cb(allowed(wc,p,details)));
   session.setDisplayMediaRequestHandler((request,callback)=>{if(request.frame!==w.webContents.mainFrame||this.worker!==w){callback(null);return;}callback({video:source,...(systemAudio?{audio:'loopback'}:{})});});
   const started=new Promise((resolve,reject)=>{this.startResolve=resolve;this.startReject=reject;});
   w.on('closed',()=>{if(this.worker===w){this.worker=null;if(['starting','recording','stopping'].includes(this.state.status))void this.fail('The recorder closed unexpectedly.');}});w.webContents.on('render-process-gone',()=>void this.fail('The capture process stopped.'));
   await w.loadFile(path.join(__dirname,'capture/worker.html'));
   const timer=setTimeout(()=>this.startReject?.(new Error('Windows did not start screen recording')),15000);
   try{await started;}finally{clearTimeout(timer);this.startReject=null;}
  }catch(e){await this.fail(e.message);throw e;}
 }
 async stop(cancel=false){
  if(!this.worker){if(this.picker)this.picker.close();return;}
  if(this.state.status==='stopping')return this.stopped;
  this.cancelled=cancel;this.publish({status:'stopping'});this.stopped=new Promise(resolve=>this.stopResolve=resolve);this.worker.webContents.send('capture:stop');
  this.stopTimeout=setTimeout(()=>void this.fail('Recording did not stop cleanly.'),12000);return this.stopped;
 }
 async finish(){
  if(this.finishing)return;this.finishing=true;
  try{await this.queue;await this.output?.sync();await this.output?.close();this.output=null;if(this.cancelled)await fs.promises.rm(this.temp,{force:true});else await fs.promises.rename(this.temp,this.file);this.publish({status:this.cancelled?'idle':'complete',file:this.cancelled?'':this.file});}
  catch(e){this.publish({status:'error',error:e.message});}
  finally{this.clean();this.finishing=false;}
 }
 async fail(message){
  if(this.finishing)return;this.finishing=true;this.startReject?.(new Error(message));this.publish({status:'error',error:message});
  try{await this.queue.catch(()=>{});await this.output?.close();this.output=null;if(this.temp)await fs.promises.rm(this.temp,{force:true});}catch{}
  finally{this.clean();this.finishing=false;}
 }
 clean(){clearTimeout(this.stopTimeout);const w=this.worker;this.worker=null;if(w&&!w.isDestroyed())w.destroy();this.cancelled=false;this.stopResolve?.();this.stopResolve=null;this.startResolve=null;}
 async close(){if(this.picker)this.picker.close();if(this.worker)await this.stop();}
}
module.exports={CaptureService};
