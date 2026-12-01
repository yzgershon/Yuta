'use strict';
const fs=require('node:fs'),path=require('node:path');
class CaptureService{
 constructor(electron,directory,onState,getDisplay){this.e=electron;this.directory=directory;this.onState=onState;this.getDisplay=getDisplay;this.state={status:'idle',startedAt:0,bytes:0,file:'',error:''};this.queue=Promise.resolve();this.operation=null;this.closed=false;this.install();}
 publish(changes){Object.assign(this.state,changes);this.onState({...this.state});}
 trusted(event){return this.worker&&!this.worker.isDestroyed()&&event.sender===this.worker.webContents&&event.senderFrame===event.sender.mainFrame;}
 install(){
  const ipc=this.e.ipcMain;
  ipc.handle('capture:config',event=>{if(!this.trusted(event))throw new Error('Unknown capture window');return this.config;});
  ipc.handle('capture:chunk',async(event,bytes)=>{if(!this.trusted(event)||!this.output)throw new Error('Recording is not active');if(!(bytes instanceof Uint8Array)||bytes.byteLength>16*1024*1024)throw new Error('Invalid recording chunk');this.queue=this.queue.then(async()=>{let offset=0;while(offset<bytes.byteLength){const result=await this.output.write(bytes,offset,bytes.byteLength-offset);if(!result.bytesWritten)throw new Error('Recording storage stopped accepting data');offset+=result.bytesWritten;}});await this.queue;this.publish({bytes:this.state.bytes+bytes.byteLength});});
  ipc.handle('capture:status',async(event,data)=>{if(!this.trusted(event))throw new Error('Unknown capture window');if(data.type==='started'){if(this.state.status==='starting'&&!this.operation?.cancelled)this.publish({status:'recording',startedAt:Date.now()});this.startResolve?.();this.startResolve=null;if(this.state.status==='stopping')this.worker?.webContents.send('capture:stop');}else if(data.type==='stopped')await this.finish();else if(data.type==='error')await this.fail(String(data.message||'Recording failed').slice(0,500));});
  ipc.handle('capture:region',(event,region)=>{if(!this.picker||event.sender!==this.picker.webContents||event.senderFrame!==event.sender.mainFrame)throw new Error('Unknown selection');const d=this.getDisplay();if(region!==null&&(!['x','y','width','height'].every(k=>Number.isFinite(region[k]))||region.width<16||region.height<16||region.x<0||region.y<0||region.x+region.width>d.bounds.width+1||region.y+region.height>d.bounds.height+1))throw new Error('Invalid area');this.regionResolve?.(region);this.regionResolve=null;this.picker.close();});
 }
 async selectArea(){
  if(this.picker)throw new Error('Finish selecting an area first');const d=this.getDisplay();
  const picker=this.picker=new this.e.BrowserWindow({...d.bounds,show:false,transparent:true,frame:false,alwaysOnTop:true,skipTaskbar:true,resizable:false,hasShadow:false,webPreferences:{preload:path.join(__dirname,'capture/preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,partition:'notch-area'}});
  picker.setContentProtection(true);this.lockNavigation(picker);const promise=new Promise(resolve=>this.regionResolve=resolve);
  picker.on('closed',()=>{if(this.picker!==picker)return;this.picker=null;this.regionResolve?.(null);this.regionResolve=null;});try{await picker.loadFile(path.join(__dirname,'capture/region.html'));if(!picker.isDestroyed())picker.show();}catch(e){if(!picker.isDestroyed()){picker.close();throw e;}}return promise;
 }
 lockNavigation(window){window.webContents.setWindowOpenHandler(()=>({action:'deny'}));window.webContents.on('will-navigate',event=>event.preventDefault());}
 async start(args={}){
  if(this.closed)throw new Error('The recorder is closed');
  if(this.finishing||this.startCancelling||['starting','recording','stopping'].includes(this.state.status))throw new Error('A recording is already active');
  const operation=this.operation={cancelled:false};const current=()=>this.operation===operation&&!operation.cancelled&&!this.closed;
  const d=this.getDisplay();const microphone=args.microphone===true;const systemAudio=args.systemAudio!==false;
  this.publish({status:'starting',error:'',bytes:0,file:'',startedAt:0});
  try{
   const region=args.mode==='area'?await this.selectArea():null;if(!current())return;if(args.mode==='area'&&!region){this.operation=null;this.publish({status:'idle'});return;}
   const sources=await this.e.desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:0,height:0}});if(!current())return;const source=sources.find(s=>s.display_id===String(d.id));if(!source)throw new Error('The selected display is unavailable');
   fs.mkdirSync(this.directory,{recursive:true});const stamp=new Date().toISOString().replace(/[:.]/g,'-'),file=path.join(this.directory,`Recording-${stamp}.webm`),temp=file+'.partial';const output=await fs.promises.open(temp,'wx');
   if(!current()){await output.close();await fs.promises.rm(temp,{force:true});return;}
   this.file=file;this.temp=temp;this.output=output;this.queue=Promise.resolve();
   this.config={systemAudio,microphone,region,displayWidth:d.bounds.width,displayHeight:d.bounds.height};
   const w=this.worker=new this.e.BrowserWindow({show:false,width:320,height:200,skipTaskbar:true,webPreferences:{preload:path.join(__dirname,'capture/preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false,partition:'notch-capture'}});this.lockNavigation(w);w.setContentProtection(true);
   const session=w.webContents.session;
   const allowed=(wc,permission,details)=>wc===w.webContents&&this.worker===w&&['starting','recording','stopping'].includes(this.state.status)&&(permission==='display-capture'||permission==='media'&&microphone&&(details.mediaType==='audio'||Array.isArray(details.mediaTypes)&&details.mediaTypes.length>0&&details.mediaTypes.every(type=>type==='audio')));
   session.setPermissionCheckHandler((wc,p,origin,details)=>allowed(wc,p,details));session.setPermissionRequestHandler((wc,p,cb,details)=>cb(allowed(wc,p,details)));
   session.setDisplayMediaRequestHandler((request,callback)=>{if(request.frame!==w.webContents.mainFrame||this.worker!==w){callback(null);return;}callback({video:source,...(systemAudio?{audio:'loopback'}:{})});});
   const started=new Promise((resolve,reject)=>{this.startResolve=resolve;this.startReject=reject;});
   // The renderer may fail while loadFile is still pending. Observe the rejection
   // immediately; start() awaits and reports it after the load boundary.
   void started.catch(()=>{});
   w.on('closed',()=>{if(this.worker===w){this.worker=null;if(['starting','recording','stopping'].includes(this.state.status))void this.fail('The recorder closed unexpectedly.');}});w.webContents.on('render-process-gone',()=>void this.fail('The capture process stopped.'));
   await w.loadFile(path.join(__dirname,'capture/worker.html'));
   if(!current())return;
   const timer=setTimeout(()=>this.startReject?.(new Error('Windows did not start screen recording')),15000);
   try{await started;}finally{clearTimeout(timer);this.startReject=null;}
  }catch(e){if(!current())return;await this.fail(e.message);throw e;}
 }
 async stop(cancel=false){
  if(cancel)this.cancelled=true;
  if(this.finalization)return this.finalization;
  if(this.state.status==='starting'){
   if(this.operation)this.operation.cancelled=true;
   if(this.picker)this.picker.close();
   if(this.startCancelling)return this.startCancelling;
   this.publish({status:'stopping'});
   this.startCancelling=(async()=>{
    const worker=this.worker;this.worker=null;if(worker&&!worker.isDestroyed())worker.destroy();
    this.startResolve?.();this.startResolve=null;this.startReject=null;
    try{await this.queue.catch(()=>{});await this.output?.close();this.output=null;if(this.temp)await fs.promises.rm(this.temp,{force:true});}
    finally{this.operation=null;this.temp=null;this.file=null;this.cancelled=false;this.publish({status:'idle',file:'',error:'',bytes:0,startedAt:0});this.startCancelling=null;}
   })();
   return this.startCancelling;
  }
  if(this.startCancelling)return this.startCancelling;
  if(!this.worker){if(this.picker)this.picker.close();return;}
  if(this.state.status==='stopping')return this.stopped;
  this.cancelled=cancel;this.publish({status:'stopping'});this.stopped=new Promise(resolve=>this.stopResolve=resolve);this.worker.webContents.send('capture:stop');
  this.stopTimeout=setTimeout(()=>void this.fail('Recording did not stop cleanly.'),12000);return this.stopped;
 }
 finish(){
  if(this.finalization)return this.finalization;this.finishing=true;
  this.finalization=(async()=>{
   try{await this.queue;await this.output?.sync();await this.output?.close();this.output=null;if(this.cancelled)await fs.promises.rm(this.temp,{force:true});else await fs.promises.rename(this.temp,this.file);this.publish({status:this.cancelled?'idle':'complete',file:this.cancelled?'':this.file});}
   catch(e){this.publish({status:'error',error:e.message});}
   finally{try{await this.output?.close();}catch{}this.output=null;this.clean();this.finishing=false;this.finalization=null;}
  })();return this.finalization;
 }
 fail(message){
  if(this.finalization)return this.finalization;this.finishing=true;
  this.finalization=(async()=>{
   this.startReject?.(new Error(message));this.publish({status:'error',error:message});
   try{await this.queue.catch(()=>{});await this.output?.close();this.output=null;if(this.temp)await fs.promises.rm(this.temp,{force:true});}catch{}
   finally{this.clean();this.finishing=false;this.finalization=null;}
  })();return this.finalization;
 }
 clean(){clearTimeout(this.stopTimeout);const w=this.worker;this.worker=null;if(w&&!w.isDestroyed())w.destroy();this.cancelled=false;this.operation=null;this.temp=null;this.file=null;this.stopResolve?.();this.stopResolve=null;this.startResolve=null;}
 async close(){this.closed=true;await this.stop();}
}
module.exports={CaptureService};
