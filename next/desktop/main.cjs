'use strict';
const {app,globalShortcut,BrowserWindow,ipcMain,screen,Tray,Menu,nativeImage,shell,clipboard,safeStorage,dialog,desktopCapturer,Notification,protocol}=require('electron');
const clipApi=require('./clipboard-api.cjs').clipboardApi(require('electron'));
const updateFlowWindow=require('./flow-window.cjs').flowWindow();
const {prepareShelfFiles}=require('./shelf-files.cjs');
const fs=require('node:fs');const path=require('node:path');const os=require('node:os');const crypto=require('node:crypto');
const koffi=require('koffi');
const {PowerControls}=require('./power.cjs');const {createPowerNative}=require('./power-native.cjs');let power;
const {StateStore,pruneClipboard,validSettings}=require('./state.cjs');const {NativeBridge}=require('./native.cjs');const {WeatherService}=require('./weather.cjs');let weatherService;
const {cleanLink,colorFormats,clipKind}=require('./clipboard-tools.cjs');
const {saveClipboardHistory,loadClipboardHistory}=require('./clipboard-history.cjs');
const {FlowBridge}=require('./flow.cjs');
const {PhoneLink}=require('./phone.cjs');
const {MirrorRouter,commands:mirrorCommands}=require('./mirror-router.cjs');
let mirrorRouter;
let hotkey,shortcutRecorder,darch,agents,phone,capture,mediaServices,downloads,morphs,quickApps,notifications,overlays,widgets;
const {Darch}=require('./darch.cjs');
const {Agents}=require('./agents.cjs');
const {Widgets}=require('./widgets.cjs');
const {ScreenOverlays}=require('./overlays.cjs');
const {NotificationPreviews,notificationDisposition,notificationPeeking}=require('./notifications.cjs');
const {NotificationInbox,sourceOf}=require('./notification-inbox.cjs');
const {runAction:runNoticeAction}=require('./notification-actions.cjs');
let notificationInbox;
const {AgentNotices}=require('./agent-notices.cjs');
let agentNotices,agentSurfaceAvailable=false,agentEditorId=null;
const {QuickApps}=require('./quick-apps.cjs');
const {Downloads}=require('./downloads.cjs');
const {Morphs}=require('./morphs.cjs');
const {MediaServices}=require('./media-services.cjs');
const {CaptureService}=require('./capture.cjs');
const {chooseDisplay,placement,shouldSuppress,shouldAvoid}=require('./placement.cjs');
const {finiteRect,pointerRegion,pointerPresence}=require('./pointer-region.cjs');
const {createForegroundReader}=require('./foreground.cjs');
const foregroundReader=createForegroundReader(koffi,screen);
const {HoverIntent}=require('./hover-intent.cjs');const hoverIntent=new HoverIntent();
const {ShortcutManager}=require('./hotkey.cjs');
let visibility,lastApp=null,siteContext={key:'',host:null,at:0},siteBusy=false;
 const browserProcesses=['chrome.exe','msedge.exe','brave.exe','opera.exe','vivaldi.exe','firefox.exe','arc.exe'];
 let avoiding=false;let hidden=false,peekUntil=0,forceRevealUntil=0;let notificationSuppressed=false,notificationSurfaceAvailable=false;
let flow,nativeDialogDepth=0;
const root=path.resolve(__dirname,'..');
const {ImageAssets}=require('./assets.cjs');const imageAssets=new ImageAssets();
protocol.registerSchemesAsPrivileged([{scheme:'yuta-asset',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);
app.setName('Yuta');
let packageFamily='';try{const kernel=koffi.load('kernel32.dll'),getFamily=kernel.func('int32 __stdcall GetCurrentPackageFamilyName(void*,void*)'),size=Buffer.alloc(4),name=Buffer.alloc(1024);size.writeUInt32LE(512);if(getFamily(size,name)===0)packageFamily=name.toString('utf16le').split('\0')[0];}catch{}
app.setAppUserModelId(packageFamily?packageFamily+'!Yuta':'Yuta.Notch.App');
const verificationMode=process.argv.includes('--verify');
const verificationProfiles=app.isPackaged?path.join(os.tmpdir(),'Yuta-verification-profiles'):path.join(root,'artifacts','verification','profiles');
if(verificationMode)fs.mkdirSync(verificationProfiles,{recursive:true});
app.setPath('userData',verificationMode?fs.mkdtempSync(path.join(verificationProfiles,'run-')):path.join(process.env.LOCALAPPDATA||app.getPath('appData'),'YutaNext'));
const diagnostic=require('./diagnostics.cjs').diagnostics(app.getPath('userData'));
process.on('uncaughtExceptionMonitor',(e,origin)=>diagnostic('uncaught',{origin,message:e.message,stack:e.stack?.split('\n').slice(0,8)}));
app.on('child-process-gone',(_e,details)=>diagnostic('child-process-gone',details));
app.on('will-quit',()=>diagnostic('will-quit'));
diagnostic('startup',{pid:process.pid,version:app.getVersion(),arch:process.arch,verificationMode});
if(!app.requestSingleInstanceLock()){app.exit(0);}else{app.on('second-instance',()=>{if(app.isReady())void openSettings();});}
let island,settingsWindow,fullWindow,tray,store,bridge;let bounds={x:352.5,y:0,width:195,height:40,hoverOpen:true};let lastExternal=0n;let inside=false;let collapseJob;let shuttingDown=false;let lastClipboard='';let weatherBusy=false;
const voiceInterest=new Set();const audioInterest=new Set();let audioMetadata='',lastClipboardPoll=0,lastPointerPoll=0;
function performanceProfile(){const selected=store.data.settings.performance;if(selected!=='auto')return selected;const b=store.data.stats;if((b?.battery!=null&&!b.charging&&b.battery<30)||os.cpus().length<=4||os.totalmem()<7.5*1024**3)return 'saver';return os.cpus().length>=8&&os.totalmem()>=15*1024**3?'best':'balanced';}
function updateNativeMonitor(){if(!bridge)return;const d=selectedDisplay(),point=screen.dipToScreenPoint({x:Math.round(d.bounds.x+d.bounds.width/2),y:Math.round(d.bounds.y+d.bounds.height/2)});void bridge.command('runtime.monitor',point).catch(e=>error('brightness',e));}
function applyPerformance(){const p=performanceProfile();if(store.data.performanceProfile!==p){store.data.performanceProfile=p;bridge?.setProfile(p);broadcast();}}
const timers=[];const windows=()=>[island,settingsWindow,fullWindow,...(overlays?.windows()||[]),...(widgets?.windows()||[])].filter(w=>w&&!w.isDestroyed());
const user32=koffi.load('user32.dll');
const privateClipboardFormat=user32.func('uint32 __stdcall RegisterClipboardFormatW(str16)')('ExcludeClipboardContentFromMonitorProcessing');
const hasClipboardFormat=user32.func('int __stdcall IsClipboardFormatAvailable(uint32)');
const isPrivateClipboard=()=>!!privateClipboardFormat&&!!hasClipboardFormat(privateClipboardFormat);
const {clipboardSequence,readPublicClipboard}=require('./clipboard-sequence.cjs');
const getClipboardSequence=user32.func('uint32 __stdcall GetClipboardSequenceNumber()');
const clipboardChanged=clipboardSequence(getClipboardSequence);
const getForeground=user32.func('uintptr_t __stdcall GetForegroundWindow()');
const setForeground=user32.func('bool __stdcall SetForegroundWindow(uintptr_t hwnd)');
const isWindow=user32.func('bool __stdcall IsWindow(uintptr_t hwnd)');
function handleOf(w){const b=w.getNativeWindowHandle();return b.length===8?b.readBigUInt64LE():BigInt(b.readUInt32LE());}
const ui=(type,value,target=island)=>{if(target&&!target.isDestroyed())target.webContents.send('notch:ui',{type,value});};
let notifyScheduled=false;
function broadcast(){if(notifyScheduled||shuttingDown)return;notifyScheduled=true;setTimeout(()=>{notifyScheduled=false;for(const w of windows())w.webContents.send('notch:state',store.data);},70);}
function error(service,e){store.data.errors[service]=e instanceof Error?e.message:String(e);broadcast();}
function route(w,hash=''){
 if(process.argv.includes('--dev'))return w.loadURL('http://127.0.0.1:5194/'+hash);
 return w.loadURL(require('./app-origin.cjs').APP_ORIGIN+'/'+hash);
}
function secure(w){
 const contentsId=w.webContents.id;w.webContents.once('destroyed',()=>{audioInterest.delete(contentsId);voiceInterest.delete(contentsId);void bridge?.command('teleprompter.voice',{enabled:voiceInterest.size>0}).catch(()=>{});void bridge?.command('runtime.meter',{enabled:audioInterest.size>0}).catch(()=>{});});
 w.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 const allowedPage=require('./app-origin.cjs').APP_ORIGIN+'/';
 const navigation=(event,url)=>{const page=url.split('#')[0].split('?')[0];if(page!==allowedPage&&!(process.argv.includes('--dev')&&page==='http://127.0.0.1:5194/'))event.preventDefault();};
 w.webContents.on('will-navigate',navigation);w.webContents.on('will-redirect',navigation);
 w.webContents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
 w.webContents.session.setPermissionCheckHandler(()=>false);
 w.webContents.on('render-process-gone',(_event,details)=>{diagnostic('renderer-exited',{id:contentsId,reason:details.reason,exitCode:details.exitCode});});
}
function options(extra={}){return{show:false,frame:false,transparent:true,hasShadow:false,backgroundColor:'#00000000',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false},...extra};}
function selectedDisplay(){return chooseDisplay(screen.getAllDisplays(),screen.getPrimaryDisplay(),store.data.settings);}
function position(){
 if(!island)return;const displays=screen.getAllDisplays();const primary=screen.getPrimaryDisplay();const result=placement(selectedDisplay(),store.data.settings);
 store.data.displays=displays.map(d=>({id:String(d.id),label:d.label||`Display ${d.id}`,primary:d.id===primary.id}));store.data.layout=result.layout;
 // Old renderer coordinates belong to the prior viewport/monitor. Wait for a
 // fresh report instead of leaving an invisible target at the old offset.
 bounds={x:0,y:0,width:0,height:0,hoverOpen:true,mode:'closed'};hoverIntent.reset();
 island.setBounds(result.window);broadcast();
}
function reveal(){forceRevealUntil=Date.now()+2000;hidden=false;island?.showInactive();ui('visibility',true);ui('expand');}
function revealClipboard(){const external=foregroundReader.read(windows().map(handleOf));if(external?.handle)lastExternal=external.handle;clearTimeout(collapseJob);reveal();ui('selectTab','clipboard');}

async function createIsland(){
 island=new BrowserWindow(options({width:900,height:600,resizable:false,skipTaskbar:true,alwaysOnTop:true}));secure(island);position();island.setAlwaysOnTop(true,'screen-saver');island.setIgnoreMouseEvents(true,{forward:true});
 await route(island);island.showInactive();island.setAlwaysOnTop(true,'screen-saver');diagnostic('island-shown',{bounds:island.getBounds(),topmost:island.isAlwaysOnTop()});
 island.on('closed',()=>{island=null;});
 screen.on('display-metrics-changed',position);screen.on('display-added',position);screen.on('display-removed',position);
}
async function nativeDialog(method,options){
 nativeDialogDepth++;ui('nativeDialog',true);
 try{return await dialog[method](island,options);}finally{nativeDialogDepth--;ui('nativeDialog',nativeDialogDepth>0);}
}
const appDialogs={showOpenDialog:options=>nativeDialog('showOpenDialog',options),showSaveDialog:options=>nativeDialog('showSaveDialog',options)};
async function openSettings(){
 if(settingsWindow&&!settingsWindow.isDestroyed()){settingsWindow.show();settingsWindow.focus();return;}
 settingsWindow=new BrowserWindow(options({width:880,height:620,minWidth:740,minHeight:500,resizable:true,transparent:false,backgroundColor:'#101015',roundedCorners:true,skipTaskbar:false,title:'Yuta Settings'}));secure(settingsWindow);await route(settingsWindow,'#settings');settingsWindow.showInactive();settingsWindow.focus();settingsWindow.on('closed',()=>{settingsWindow=null;});
}
function trayImage(){const width=32,b=Buffer.alloc(width*width*4);for(let y=10;y<23;y++)for(let x=3;x<29;x++){if((y<13||y>19)&&(x<6||x>25))continue;const i=(y*width+x)*4;b[i]=212;b[i+1]=182;b[i+2]=6;b[i+3]=255;}return nativeImage.createFromBitmap(b,{width,height:width});}
function startTray(){tray=new Tray(trayImage());tray.setToolTip('Yuta');tray.on('click',()=>{visibility?.resume();reveal();});tray.on('right-click',()=>void showContextMenu());}
async function readCurrentSite(target){
 if(!bridge||siteBusy||!browserProcesses.includes(target?.process))return null;siteBusy=true;
 const key=String(target.handle)+'|'+target.path;
 try{const observation=await bridge.command('context.site',{handle:String(target.handle)});if(key===siteContext.key){siteContext.at=Date.now();if(observation?.known)siteContext.host=require('./visibility.cjs').siteHost(observation.host);}return observation?.known?require('./visibility.cjs').siteHost(observation.host):null;}catch{return null;}finally{siteBusy=false;}
}
async function showContextMenu(){
 const target=lastApp;const host=target&&browserProcesses.includes(target.process)?await readCurrentSite(target):null;
 const hide=()=>{forceRevealUntil=0;ui('forceCollapse');pollPointer();};
 const items=[{label:'Open Yuta',click:reveal},{label:'Settings',click:openSettings},{label:'Keep open',type:'checkbox',checked:store.data.settings.keepOpen,click:item=>{store.updateSettings({keepOpen:item.checked});broadcast();}},{type:'separator'}];
 if(host)items.push({label:'Never show on '+host.replaceAll('&','&&'),click:()=>{visibility.addSite(host);hide();}});
 if(target?.path)items.push({label:'Never show in '+path.basename(target.path,'.exe').replaceAll('&','&&'),click:()=>{visibility.addApp(target.path,path.basename(target.path,'.exe'));hide();}});
 items.push({label:'Turn off for 1 hour',click:()=>{visibility.snooze();hide();}});
 if(visibility.data.snoozedUntil>Date.now())items.push({label:'Resume now',click:()=>{visibility.resume();reveal();}});
 const rules=[...visibility.data.sites.map(site=>({label:'Show on '+site,click:()=>{visibility.removeSite(site);reveal();}})),...visibility.data.apps.map(a=>({label:'Show in '+a.name,click:()=>{visibility.removeApp(a.path);reveal();}}))];
 if(rules.length)items.push({label:'Hidden apps and websites',submenu:rules});items.push({type:'separator'},{label:'Quit Yuta',click:()=>app.quit()});Menu.buildFromTemplate(items).popup({window:island});
}
let mouseIgnored=true;
function reconcileMouse(ignore,force=false){if(force||mouseIgnored!==ignore){mouseIgnored=ignore;island.setIgnoreMouseEvents(ignore,{forward:true});}}
function pollPointer(force=false){
 if(!force&&Date.now()-lastPointerPoll<(store?.data.performanceProfile==='saver'?80:40))return;lastPointerPoll=Date.now();
 if(!island||island.isDestroyed()||nativeDialogDepth)return;
 const appWindow=foregroundReader.read(windows().map(handleOf));if(appWindow?.handle)lastExternal=appWindow.handle;lastApp=appWindow;const siteKey=appWindow?String(appWindow.handle)+'|'+appWindow.path:'';if(siteContext.key!==siteKey)siteContext={key:siteKey,host:null,at:0};if(visibility?.data.sites.length&&appWindow&&!appWindow.transient&&Date.now()-siteContext.at>1200)void readCurrentSite(appWindow);
 const point=screen.getCursorScreenPoint(),windowBounds=island.getBounds(),display=selectedDisplay(),settings=store.data.settings;
 const nextAvoiding=shouldAvoid(settings,appWindow,display,windowBounds.x+store.data.layout.anchor);if(nextAvoiding!==avoiding){avoiding=nextAvoiding;ui('avoidance',avoiding);}
 const flowActive=['listening','processing','complete','cancelled','error'].includes(store.data.flow?.phase);
 const region=pointerRegion({bounds,windowBounds,display,settings,layout:store.data.layout,avoiding,flowActive});
 const {current}=pointerPresence(region,point,{hidden,hideUntilHover:settings.hideUntilHover});
 if(current&&forceRevealUntil>Date.now())forceRevealUntil=Date.now()+500;
 if(current){peekUntil=Date.now()+(settings.hideUntilHover?5000:350);}
 const suppressed=visibility?.suppressed(appWindow?.path,siteContext.host)||shouldSuppress(settings,appWindow,display,flowActive);
 notificationSuppressed=!!suppressed;
 const notificationPeek=notificationPeeking(store.data.notification,store.data.notificationAccess);
 const agentPeek=!!agentEditorId||!!(agentNotices?.active&&agentNotices.active.expires>Date.now());
 const nextHidden=!flowActive&&Date.now()>forceRevealUntil&&(suppressed||settings.hideUntilHover&&!notificationPeek&&!agentPeek&&!current&&Date.now()>peekUntil);
 if(nextHidden!==hidden){hidden=nextHidden;ui('visibility',!hidden);reconcileMouse(hidden||!current);if(hidden)ui('forceCollapse');}
 if(hoverIntent.update({inside:current&&!hidden&&settings.hover&&region.hoverOpen,x:point.x,y:point.y,delay:Number(settings.hoverDelay)||450,region:region.key}))ui('expand','hover');
 overlays?.pointer(point,current&&!hidden);
 reconcileMouse(hidden||!current,current!==inside);
 if(current!==inside){inside=current;clearTimeout(collapseJob);if(!inside||hidden) collapseJob=setTimeout(()=>{if(!settings.keepOpen)ui('collapse','pointer');},settings.shape==='bar'?460:220);}
}

function clipboardThumbnail(image){const {width,height}=image.getSize(),factor=Math.min(1,240/Math.max(width,height));return image.resize({width:Math.max(1,Math.round(width*factor)),height:Math.max(1,Math.round(height*factor))}).toDataURL();}
async function pollClipboard(){
 if(Date.now()-lastClipboardPoll<(store?.data.performanceProfile==='saver'?1500:750))return;lastClipboardPoll=Date.now();
 if(verificationMode&&!process.argv.includes('--verify-clipboard')||!store.data.settings.clipboardCapture)return;
 try{await clipboardChanged(async()=>{
  const entry=await readPublicClipboard({sequence:getClipboardSequence,isPrivate:isPrivateClipboard,read:clipApi.read});if(!entry)return;
  const {image,text}=entry;let item,hash;delete store.data.errors.clipboard;
  if(!image.isEmpty()){
   const png=entry.png||image.toPNG();if(png.length>12_000_000)return;hash=crypto.createHash('sha256').update(png).digest('hex');if(hash===lastClipboard)return;
   const {width,height}=image.getSize();item={kind:'image',text:'',preview:imageAssets.add('clip:'+hash,clipboardThumbnail(image)),width,height};
   fs.mkdirSync(path.join(app.getPath('userData'),'clipboard'),{recursive:true});
   const protectedBytes=safeStorage.encryptString(png.toString('base64'));fs.writeFileSync(path.join(app.getPath('userData'),'clipboard',hash+'.bin'),protectedBytes);
  }else{if(!text||text.length>200_000)return;hash=crypto.createHash('sha256').update(text).digest('hex');if(hash===lastClipboard)return;item={kind:clipKind(text),text};}
  lastClipboard=hash;
  const existing=store.data.clipboard.find(x=>x.id===hash);store.data.clipboard=store.data.clipboard.filter(x=>x.id!==hash);store.data.clipboard.unshift({...item,id:hash,createdAt:Date.now(),pinned:existing?.pinned||false});
  store.data.clipboard=pruneClipboard(store.data.clipboard);saveClipboard();broadcast();
 });}catch(e){error('clipboard',e);}
}
function clipboardHistoryOptions(){return {directory:app.getPath('userData'),storage:safeStorage,assets:imageAssets,thumbnail:preview=>clipboardThumbnail(nativeImage.createFromDataURL(preview))};}
function saveClipboard(){saveClipboardHistory(clipboardHistoryOptions(),store.data.clipboard);}
function loadClipboard(){try{store.data.clipboard=loadClipboardHistory(clipboardHistoryOptions());}catch(e){error('clipboard',e);}}
function findClip(id){if(typeof id!=='string'||! /^[a-f0-9]{64}$/.test(id))throw new Error('Invalid clipboard item');const item=store.data.clipboard.find(x=>x.id===id);if(!item)throw new Error('Clipboard item no longer exists');return item;}
async function copyClip(item){if(item.kind==='image'){const file=path.join(app.getPath('userData'),'clipboard',item.id+'.bin');const image=nativeImage.createFromBuffer(Buffer.from(safeStorage.decryptString(fs.readFileSync(file)),'base64'));if(image.isEmpty())throw new Error('Image could not be restored');await clipApi.writeImage(image);}else await clipApi.writeText(item.text);lastClipboard=item.id;}
let legacyImportBusy=false;
async function importLegacyClipboard(){
 const pending=path.join(app.getPath('userData'),'legacy-import-pending.json');
 if(verificationMode||!packageFamily.startsWith('Yuta.Notch_')||legacyImportBusy||!fs.existsSync(pending))return;
 legacyImportBusy=true;
 try{
  if(!safeStorage.isEncryptionAvailable())throw new Error('Windows data protection is unavailable');
  const rows=await bridge.command('legacy.clipboard');if(!Array.isArray(rows))throw new Error('The old clipboard archive could not be read');
  const imported=[];for(const row of rows){const createdAt=Date.parse(row.copied);if(!Number.isFinite(createdAt))continue;let item,id;
   if(row.kind==='image'&&typeof row.image==='string'&&/^data:image\/(png|jpeg|webp);base64,/.test(row.image)){
    const image=nativeImage.createFromDataURL(row.image);if(image.isEmpty())continue;const png=image.toPNG();if(png.length>12e6)continue;id=crypto.createHash('sha256').update(png).digest('hex');const folder=path.join(app.getPath('userData'),'clipboard');fs.mkdirSync(folder,{recursive:true});fs.writeFileSync(path.join(folder,id+'.bin'),safeStorage.encryptString(png.toString('base64')));item={kind:'image',text:'',...image.getSize(),preview:imageAssets.add('clip:'+id,clipboardThumbnail(image))};
   }else if(typeof row.text==='string'&&row.text.length&&row.text.length<=200000){id=crypto.createHash('sha256').update(row.text).digest('hex');item={kind:clipKind(row.text),text:row.text};}else continue;
   imported.push({...item,id,createdAt,pinned:row.pinned===true});
  }
  const combined=new Map(imported.map(item=>[item.id,item]));for(const item of store.data.clipboard)combined.set(item.id,{...item,pinned:item.pinned||combined.get(item.id)?.pinned||false});store.data.clipboard=pruneClipboard([...combined.values()].sort((a,b)=>b.createdAt-a.createdAt));saveClipboard();
  const pocket=await bridge.command('legacy.pocket');if(!Array.isArray(pocket))throw new Error('The old file pocket could not be read');const shelfBefore=store.data.shelf.length;addShelfFiles(pocket.filter(file=>typeof file==='string'&&path.isAbsolute(file)&&fs.existsSync(file)&&fs.statSync(file).isFile()));
  const receipt={...JSON.parse(fs.readFileSync(pending,'utf8')),completedAt:new Date().toISOString(),clipboardImported:imported.length,clipboardRetained:store.data.clipboard.length,pocketImported:store.data.shelf.length-shelfBefore,sourceChanged:false};fs.writeFileSync(path.join(app.getPath('userData'),'legacy-import.json'),JSON.stringify(receipt));fs.unlinkSync(pending);delete store.data.errors.migration;broadcast();
 }catch(e){error('migration','Your old Yuta data is preserved. '+e.message);}finally{legacyImportBusy=false;}
}
function addShelfFiles(files){const added=prepareShelfFiles(store.data.shelf,files);store.data.shelf.push(...added);if(added.length){store.save();broadcast();}return{added:added.length};}
async function refreshWeather(){if(weatherBusy)return;weatherBusy=true;const {weatherCity,weatherUnits,weatherAuto}=store.data.settings;try{const result=await weatherService.forecast(weatherCity,weatherUnits,weatherAuto);if(weatherCity===store.data.settings.weatherCity&&weatherUnits===store.data.settings.weatherUnits&&weatherAuto===store.data.settings.weatherAuto){store.data.weather=result;delete store.data.errors.weather;broadcast();}}catch(e){error('weather',e);}finally{weatherBusy=false;if(weatherCity!==store.data.settings.weatherCity||weatherUnits!==store.data.settings.weatherUnits||weatherAuto!==store.data.settings.weatherAuto)void refreshWeather();}}

let artworkSource,artworkScaled;
const nativeSnapshots=new Map();
function configureNotificationListener(enabled,request=false){
 return bridge.command('notifications.configure',{enabled,request,duringDoNotDisturb:store.data.settings.notificationsDuringDnd===true});
}
function nativeEvent(event){
 if(event.type==='ready'||event.type==='disconnected'){nativeSnapshots.clear();audioMetadata='';}
 if(event.type==='brightness'&&!verificationMode)queueMicrotask(()=>void overlays?.recover().catch(e=>error('overlays',e)));
 if(event.type==='media'&&event.data===null&&store.data.media===null)return;
 if(['wifi','privacy','notificationAccess','mixer','brightness','bluetooth'].includes(event.type)){const signature=JSON.stringify(event.data);if(nativeSnapshots.get(event.type)===signature)return;nativeSnapshots.set(event.type,signature);}
 if(event.type==='stats'){
  // One bounded sample per native stats tick. Widgets reuse this stream
  // without maintaining a separate polling loop or saving network activity.
  const series=field=>[...(store.data.stats?.[field+'History']||[]),Math.max(0,Number(event.data[field])||0)].slice(-40);
  store.data.stats={...event.data,cpuHistory:series('cpu'),downHistory:series('down'),upHistory:series('up')};
  morphs?.observe('stats',store.data.stats);delete store.data.errors.stats;applyPerformance();broadcast();return;}
 if(event.type==='wifi'){store.data.wifi=event.data;store.data.capabilities.wifi=!!event.data;broadcast();return;}
 if(event.type==='notificationAccess'){store.data.notificationAccess=event.data;notificationInbox.access(store.data.settings.notificationPreviews,event.data);notifications.enable(store.data.settings.notificationPreviews&&event.data.enabled!==false&&event.data.status==='allowed');if(event.data.previewAllowed===false)notifications.tick('suppress');broadcast();return;}
 if(event.type==='usbAccessory'){if(typeof event.data?.name==='string')morphs?.push('usb',{title:event.data.name},4000);return;}
 if(event.type==='notificationInbox'){notificationInbox.sync(event.data);return;}
 if(event.type==='notification'){notifications.accept({...event.data,...sourceOf(event.data)});return;}
 if(event.type==='disconnected'){
   store.data.notificationAccess={...store.data.notificationAccess,status:'unavailable',previewAllowed:false};
   notificationInbox.access(store.data.settings.notificationPreviews,null);notifications.enable(false);
 }
 if(event.type==='privacy'){store.data.privacy=event.data;broadcast();return;}
 if(event.type==='memoryOptimization'){store.data.memoryOptimization=event.data;broadcast();return;}
 if(event.type==='levels'){if(store.data.audio)store.data.audio.levels=event.data;for(const w of windows())if(audioInterest.has(w.webContents.id))w.webContents.send('notch:levels',event.data,event.voice||0);return;}
 if(event.type==='disconnected'){for(const key of ['audio','media','brightness','bluetooth','mixer'])store.data.capabilities[key]=false;error('native','Windows services are reconnecting?');return;}
 if(event.type==='ready'){Object.assign(store.data.capabilities,{media:true,audio:true,audioOutput:true,bluetooth:true,brightness:true,mixer:true});delete store.data.errors.native;updateNativeMonitor();void importLegacyClipboard();void configureNotificationListener(!verificationMode&&!!store.data.settings.notificationPreviews).catch(e=>error('notifications',e));bridge?.setProfile(performanceProfile());void bridge?.command('runtime.meter',{enabled:audioInterest.size>0}).catch(()=>{});}
 else if(event.type==='error'){error(event.service,event.error);return;}
 else if(['media','audio','brightness','bluetooth','mixer'].includes(event.type)){
  if(event.type==='audio'){const metadata=JSON.stringify({...event.data,levels:undefined});if(metadata===audioMetadata){if(store.data.audio)store.data.audio.levels=event.data?.levels||[];return;}audioMetadata=metadata;}
  if(event.type==='media'&&event.data?.artwork){if(event.data.artwork!==artworkSource){artworkSource=event.data.artwork;const img=nativeImage.createFromDataURL(artworkSource);artworkScaled=img.isEmpty()?null:imageAssets.add('artwork',img.resize({width:640}).toDataURL());}event.data.artwork=artworkScaled;}
  if(store.data.settings.systemHud&&((event.type==='audio'&&store.data.audio&&(store.data.audio.volume!==event.data?.volume||store.data.audio.muted!==event.data?.muted))||(event.type==='brightness'&&store.data.brightness!=null&&event.data!==store.data.brightness))){store.data.hud={kind:event.type==='audio'?'volume':'brightness',value:event.type==='audio'?event.data?.volume:event.data,label:event.type==='audio'?event.data?.output:'Display brightness',muted:event.type==='audio'?!!event.data?.muted:false,expires:Date.now()+1800};}
  morphs?.observe(event.type,event.data);store.data[event.type]=event.data;delete store.data.errors[event.type];if(event.type==='media'&&!verificationMode)void mediaServices?.updateTrack(event.data);
 }broadcast();
}
const allowed=new Set([...mirrorCommands,'shortcuts.record','power.refresh','power.lid','power.awake.start','power.awake.stop','wifi.toggle','teleprompter.voice','darch.state','darch.refresh','darch.connect','darch.disconnect','darch.frame','darch.focus','darch.open','agents.dismiss','agents.respond','agents.changes','agents.diff','agents.open','agents.install','timer.adjust','widget.open','widget.navigate','widget.close','widget.pin','widget.dock','widget.resize','widget.state','edgeLight.toggle','cloak.toggle','cloak.dismiss','cloak.image','apps.folder','apps.website','notifications.copyCode','notifications.compose','notifications.openApp','notifications.continueDraft','notifications.enable','notifications.dismiss','notifications.read','notifications.readAll','bluetooth.refresh','apps.list','apps.assign','apps.open','apps.remove','apps.browse','weather.auto','task.select','morph.dismiss','downloads.open','downloads.reveal','stats.optimize','clipboard.action','clipboard.snippet','lyrics.refresh','lyrics.offset','ui.audioInterest','capture.cancel','capture.reveal','phone.start','phone.stop','phone.approve','phone.revoke','phone.cancel','phone.copyLink','phone.offer','shelf.copy','shelf.copyAll','shelf.save','shelf.clear','hud.adjust','window.anchor','flow.connect','flow.stop','flow.cancel','flow.settings','settings.update','media.playPause','media.next','media.previous','media.seek','media.open','audio.volume','audio.mute','audio.output','audio.sessionVolume','audio.sessionMute','brightness.set','bluetooth.toggle','bluetooth.settings','clipboard.copy','clipboard.paste','clipboard.remove','clipboard.pin','clipboard.clear','timer.toggle','timer.reset','timer.configure','task.add','task.toggle','task.remove','task.reorder','task.clearCompleted','weather.refresh','weather.location','shelf.add','shelf.drop','shelf.remove','shelf.open','shelf.drag','stopwatch.toggle','stopwatch.reset','teleprompter.save','utility.open','capture.screenshot','capture.record','capture.stop','window.settings','window.closeSettings','window.fullscreen','window.quit','window.collapse','window.expand','ui.syncVisibility','ui.notificationAvailability','ui.interactive','ui.bounds','ui.contextMenu']);
function trusted(event){return windows().some(w=>w.webContents===event.sender)&&event.senderFrame===event.sender.mainFrame;}
async function command(name,args={},event){
 if(!allowed.has(name))throw new Error('Unknown command');
 if(name==='shortcuts.record'){const owner=BrowserWindow.fromWebContents(event.sender);if(![island,settingsWindow,fullWindow].includes(owner)||!trusted(event))throw new Error('Unknown shortcut recording window');return shortcutRecorder.command(owner,args);}
 if(name.startsWith('power.')){if(!power)throw new Error('Power controls are unavailable');if(name==='power.refresh')return power.refresh();if(name==='power.lid')return power.setLid(args.enabled);if(name==='power.awake.start')return power.startAwake(args.minutes);return power.stopAwake();}
 if(name==='wifi.toggle')return bridge.command(name);
 if(name.startsWith('mirror.'))return mirrorRouter.command(name,args,BrowserWindow.fromWebContents(event.sender));
 if(name==='widget.open' && args.view==='mirror')return mirrorRouter.detach();
 if(name.startsWith('widget.'))return widgets.command(name,args,event.sender);
 if(name==='edgeLight.toggle')return overlays.lightToggle();if(name==='cloak.toggle')return overlays.toggleCloak();if(name==='cloak.dismiss')return overlays.hideCloak();if(name==='cloak.image')return overlays.cloaks.find(w=>w.webContents===event.sender)?.notchPrivacyImage||null;
 if(name==='notifications.enable'){
   if(typeof args.enabled!=='boolean')throw new Error('Choose whether to enable previews');
   const previous=store.data.settings.notificationPreviews;
   store.updateSettings({notificationPreviews:args.enabled});
   if(!args.enabled){notificationInbox.clear();notifications.enable(false);broadcast();}
   try {await configureNotificationListener(args.enabled,args.enabled);}
   catch(e){if(args.enabled){store.updateSettings({notificationPreviews:previous});notificationInbox.access(previous,store.data.notificationAccess);}throw e;}
   notificationInbox.access(args.enabled,store.data.notificationAccess);
   notifications.enable(args.enabled&&store.data.notificationAccess?.status==='allowed');broadcast();return;
 }
 if(['notifications.copyCode','notifications.compose','notifications.openApp','notifications.continueDraft'].includes(name)){
   if(BrowserWindow.fromWebContents(event.sender)!==island&&BrowserWindow.fromWebContents(event.sender)!==fullWindow)throw Error('Use the Yuta notification.');
   return runNoticeAction(name,args,{previews:notifications,inbox:notificationInbox,allowed:!!store.data.settings.notificationPreviews&&store.data.notificationAccess?.status==='allowed'&&store.data.notificationAccess?.previewAllowed===true&&!notificationSuppressed,
     writePrivate:text=>bridge.command('notifications.privateCopy',{text}),open:url=>shell.openExternal(url),hasWhatsApp:()=>!!app.getApplicationNameForProtocol('whatsapp://')});
 }
 if(name==='notifications.read'){if(typeof args.id!=='string')throw new Error('Choose a notification');notificationInbox.read(args.id);return;}
 if(name==='notifications.readAll'){notificationInbox.read();return;}
 if(name==='notifications.dismiss'){notifications.dismiss(args.id);return;}
 if(name==='ui.notificationAvailability'){
   if(event.sender===island?.webContents&&typeof args.available==='boolean'){
     notificationSurfaceAvailable=args.available;
     agentSurfaceAvailable=args.agentAvailable===true;
     agentEditorId=typeof args.agentEditor==='string'&&args.agentEditor.length<120&&(agentEditorId===args.agentEditor||store.data.agents?.requests.some(r=>r.id===args.agentEditor))?args.agentEditor:null;
   }
   return;
 }
 if(name==='apps.folder')return quickApps.folder(args.index);if(name==='apps.website')return quickApps.website(args.index,args.url);if(name==='apps.list')return quickApps.list(args.query);if(name==='apps.assign')return quickApps.assign(args.index,args.id);if(name==='apps.open')return quickApps.open(args.index);if(name==='apps.browse')return quickApps.browse(args.index);if(name==='apps.remove')return quickApps.remove(args.index);
 if(name.startsWith('lyrics.'))return mediaServices.command(name,args,store.data.media);
 if(name==='ui.audioInterest'){if(args.value===true)audioInterest.add(event.sender.id);else audioInterest.delete(event.sender.id);void bridge?.command('runtime.meter',{enabled:audioInterest.size>0}).catch(()=>{});return;}
 if(name==='ui.bounds'){if(!finiteRect(args))throw new Error('Invalid bounds');const windowSize=island?.getContentBounds()||{width:1800,height:1200};if(Math.abs(args.x)>windowSize.width+30||Math.abs(args.y)>windowSize.height+100||args.width>windowSize.width+30||args.height>windowSize.height+30)throw new Error('Invalid bounds');if(args.edgeRect&&(!finiteRect(args.edgeRect)||Math.abs(args.edgeRect.x)>windowSize.width+30||Math.abs(args.edgeRect.y)>windowSize.height+30||args.edgeRect.width>windowSize.width+30||args.edgeRect.height>windowSize.height+30))throw new Error('Invalid edge bounds');if(event.sender===island?.webContents){bounds=args;pollPointer(true);}return;}
 if(name==='teleprompter.voice'){if(typeof args.enabled!=='boolean')throw new Error('Invalid voice control');if(args.enabled)voiceInterest.add(event.sender.id);else voiceInterest.delete(event.sender.id);try{await bridge.command(name,{enabled:voiceInterest.size>0});}catch(e){voiceInterest.delete(event.sender.id);throw e;}return;}
 if(name==='ui.syncVisibility'){
  if(event.sender===island?.webContents){ui('avoidance',avoiding);ui('visibility',!hidden);}
  return;
 }
 if(name==='ui.interactive'){if(event.sender===island?.webContents)pollPointer(true);return;}
 if(name==='ui.contextMenu'){await showContextMenu();return;}
 if(name.startsWith('darch.'))return darch.command(name,args);
 if(name==='agents.dismiss'){agentNotices.dismiss(typeof args.id==='string'?args.id:undefined);return;}
 if(name==='agents.respond')return agents.respond(args);
 if(name==='agents.changes')return agents.workspace(args.id);
 if(name==='agents.diff')return agents.diff(args.id);
 if(name==='agents.open')return agents.open(args.id,args.kind);
 if(name==='agents.install')return agents.install(args.provider,args.enabled===true);
 if(name==='settings.update'){validSettings(args);if('displayId'in args)await overlays.displayChanged();if('hotkey'in args||'clipboardHotkey'in args){const shortcuts={hotkey:store.data.settings.hotkey,clipboardHotkey:store.data.settings.clipboardHotkey,...Object.fromEntries(Object.entries(args).filter(([key])=>key==='hotkey'||key==='clipboardHotkey'))};if(verificationMode){hotkey.validate(shortcuts);store.updateSettings(args);}else hotkey.set(shortcuts,()=>store.updateSettings(args));delete store.data.errors.hotkey;delete store.data.errors.clipboardHotkey;}else store.updateSettings(args);if('hideFromCapture' in args)mirrorRouter?.protect();if(['cloakEnabled','edgeLightWidth','edgeLightWarmth'].some(k=>k in args))overlays.configure();if(['hideFromCapture','teleHideFromCapture'].some(k=>k in args))widgets.configure();if('notificationPreviews'in args||'notificationsDuringDnd'in args){const enabled=!verificationMode&&store.data.settings.notificationPreviews;notificationInbox.access(enabled,store.data.notificationAccess);notifications.enable(enabled&&store.data.notificationAccess?.status==='allowed');await configureNotificationListener(enabled);}if(['hideFromCapture','teleHideFromCapture','activeTab'].some(k=>k in args))island.setContentProtection(!!store.data.settings.hideFromCapture||store.data.settings.activeTab==='teleprompter'&&!!store.data.settings.teleHideFromCapture||capture?.state.status==='recording');if('downloadTracking'in args){if(args.downloadTracking&&!verificationMode)downloads.start();else void downloads.stop();}if('agentObserve'in args||'gatedspaceEnabled'in args)agents.configure();if('performance'in args)applyPerformance();if('displayId'in args)updateNativeMonitor();if('flowEnabled'in args){if(args.flowEnabled)flow.start();else void flow.close();}if('startup'in args)app.setLoginItemSettings({openAtLogin:args.startup,path:packageFamily?path.join(process.env.WINDIR||'C:/Windows','explorer.exe'):process.execPath,args:packageFamily?['shell:AppsFolder\\'+packageFamily+'!Yuta']:app.isPackaged?[]:[app.getAppPath()]});if(['shape','scale','position','displayId','edgeOffset','sensory','barThickness','barLength'].some(k=>k in args))position();if('weatherCity'in args||'weatherUnits'in args||'weatherAuto'in args)void refreshWeather();broadcast();return;}
 if(name.startsWith('timer.')){store.timer(name,args);broadcast();return;}
 if(name.startsWith('task.')){store.task(name,args);broadcast();return;}
 if(name.startsWith('stopwatch.')){store.stopwatch(name);broadcast();return;}
 if(['media.playPause','media.next','media.previous','media.seek','audio.volume','audio.mute','audio.output','audio.sessionVolume','audio.sessionMute','brightness.set','bluetooth.toggle','bluetooth.refresh'].includes(name)){await bridge.command(name,args);return;}
 switch(name){
 case 'phone.start':await phone.start();break;
 case 'phone.stop':await phone.stop();break;
 case 'phone.approve':if(typeof args.allow!=='boolean')throw new Error('Choose Allow or Decline');phone.approve(args.id,args.allow);break;
 case 'phone.revoke':phone.revoke(args.id);break;
 case 'phone.cancel':phone.cancel(args.id);break;
 case 'phone.copyLink':if(!phone.state.urls.includes(args.url))throw new Error('Pairing link expired');await clipApi.writeText(args.url);lastClipboard=crypto.createHash('sha256').update(args.url).digest('hex');break;
 case 'phone.offer':{if(!Array.isArray(args.ids))throw new Error('Select files to send');const files=args.ids.map(id=>{const item=store.data.shelf.find(f=>f.id===id);if(!item)throw new Error('File no longer on the shelf');return item;});await phone.start();phone.offer(files);break;}
 case 'shelf.copy':case 'shelf.copyAll':{const items=name==='shelf.copyAll'?store.data.shelf:store.data.shelf.filter(f=>f.id===args.id);if(!items.length)throw new Error('No files selected');await bridge.command('files.copy',{paths:items.map(f=>f.path)});break;}
 case 'shelf.save':{const item=store.data.shelf.find(f=>f.id===args.id);if(!item||!fs.existsSync(item.path))throw new Error('File is no longer available');const result=await appDialogs.showSaveDialog({title:'Save a copy',defaultPath:path.join(app.getPath('downloads'),item.name)});if(!result.canceled&&result.filePath&&path.resolve(result.filePath)!==path.resolve(item.path))await fs.promises.copyFile(item.path,result.filePath);break;}
 case 'shelf.clear':store.data.shelf=[];store.save();broadcast();break;

 case 'window.anchor':if(!store.data.settings.lockPosition){store.updateSettings({edgeOffset:args.offset});position();}break;
 case 'hud.adjust':{const kind=args.brightness?'brightness':store.data.settings.wheelControl;if(!['brightness','volume'].includes(kind))break;if(!Number.isFinite(args.delta)||Math.abs(args.delta)>10)throw new Error('Invalid wheel step');const old=kind==='brightness'?store.data.brightness:store.data.audio?.volume;if(old==null)throw new Error('This control is unavailable');const value=Math.max(0,Math.min(100,old+args.delta));if(kind==='brightness')store.data.brightness=value;else store.data.audio.volume=value;await bridge.command(kind==='brightness'?'brightness.set':'audio.volume',kind==='brightness'?{value}:{volume:value});break;}
 case 'flow.connect':await flow.reconnect();break;
 case 'flow.stop':await flow.command('stop');break;
 case 'flow.cancel':await flow.command('cancel');break;
 case 'flow.settings':await flow.command('settings');break;
 case 'morph.dismiss':morphs.dismiss();break;
 case 'downloads.open':case 'downloads.reveal':{const item=downloads.find(args.id),file=fs.existsSync(item.path)?item.path:item.currentPath;if(!file||!fs.existsSync(file))throw new Error('The file was moved or removed');if(name==='downloads.reveal')shell.showItemInFolder(file);else{if(item.status!=='complete')throw new Error('This download is not complete');const result=await shell.openPath(file);if(result)throw new Error(result);}break;}
 case 'media.open':await bridge.command('media.open');break;
 case 'stats.optimize':await bridge.command('stats.optimize');break;
 case 'bluetooth.settings': await shell.openExternal('ms-settings:bluetooth');break;
 case 'clipboard.snippet':{if(typeof args.text!=='string'||!args.text.trim()||args.text.length>200000)throw new Error('Enter up to 200,000 characters');const text=args.text.trim(),id=crypto.createHash('sha256').update(text).digest('hex');store.data.clipboard=pruneClipboard([{id,kind:clipKind(text),text,createdAt:Date.now(),pinned:true},...store.data.clipboard.filter(x=>x.id!==id)]);saveClipboard();broadcast();break;}
 case 'clipboard.action':{const item=findClip(args.id);if(args.action==='open'){if(item.kind!=='link')throw new Error('This item is not a link');const u=new URL(item.text);if(!['http:','https:'].includes(u.protocol))throw new Error('Unsupported link');await shell.openExternal(u.href);break;}const text=args.action==='clean'&&item.kind==='link'?cleanLink(item.text):['hex','rgb','hsl'].includes(args.action)?colorFormats(item.text)?.[args.action]:null;if(!text)throw new Error('This action is unavailable for the item');await clipApi.writeText(text);lastClipboard=crypto.createHash('sha256').update(text).digest('hex');break;}
 case 'clipboard.copy':await copyClip(findClip(args.id));break;
 case 'clipboard.paste':{
  if(!lastExternal||!isWindow(lastExternal))throw new Error('Select a destination before pasting');
  await copyClip(findClip(args.id));ui('collapse');island.blur();if(!setForeground(lastExternal))throw new Error('Windows could not focus the destination. The item is on your clipboard.');await new Promise(r=>setTimeout(r,100));if(BigInt(getForeground())!==lastExternal)throw new Error('The destination lost focus. The item is on your clipboard.');await bridge.command('clipboard.paste');break;
 }
 case 'clipboard.remove':{const item=findClip(args.id);store.data.clipboard=store.data.clipboard.filter(x=>x.id!==item.id);saveClipboard();if(item.kind==='image')fs.rmSync(path.join(app.getPath('userData'),'clipboard',item.id+'.bin'),{force:true});broadcast();break;}
 case 'clipboard.pin':{const item=findClip(args.id);item.pinned=!item.pinned;saveClipboard();broadcast();break;}
 case 'clipboard.clear':{const removed=store.data.clipboard.filter(x=>!x.pinned);store.data.clipboard=store.data.clipboard.filter(x=>x.pinned);saveClipboard();for(const item of removed.filter(x=>x.kind==='image'))fs.rmSync(path.join(app.getPath('userData'),'clipboard',item.id+'.bin'),{force:true});broadcast();break;}
 case 'weather.auto':await weatherService.locate();store.updateSettings({weatherAuto:true});await refreshWeather();break;
 case 'weather.refresh':await refreshWeather();break;
 case 'weather.location':store.updateSettings({weatherCity:String(args.city||''),weatherAuto:false});await refreshWeather();break;
 case 'teleprompter.save':{if(typeof args.script!=='string'||args.script.length>200000||!Number.isFinite(args.wpm))throw new Error('Invalid script');store.data.teleprompter={script:args.script,wpm:Math.round(Math.max(30,Math.min(350,args.wpm)))};store.save();broadcast();break;}
 case 'shelf.add':{const selection=await appDialogs.showOpenDialog({title:'Add files to the shelf',properties:['openFile','multiSelections']});if(selection.canceled)break;addShelfFiles(selection.filePaths);break;}
 case 'shelf.drop':if(!Array.isArray(args.paths)||!args.paths.length)throw new Error('Only files on disk can be kept');return addShelfFiles(args.paths);
 case 'shelf.remove':store.data.shelf=store.data.shelf.filter(x=>x.id!==args.id);store.save();broadcast();break;
 case 'shelf.open':case 'shelf.drag':{const item=store.data.shelf.find(x=>x.id===args.id);if(!item||!fs.existsSync(item.path))throw new Error('File is no longer available');if(name==='shelf.open'){const message=await shell.openPath(item.path);if(message)throw new Error(message);}else event.sender.startDrag({file:item.path,icon:await app.getFileIcon(item.path,{size:'normal'})});break;}
 case 'utility.open':{const targets={wifiSettings:'ms-settings:network-wifi',calculator:'calc.exe',taskManager:'taskmgr.exe',audioSettings:'ms-settings:sound',bluetoothSettings:'ms-settings:bluetooth',displaySettings:'ms-settings:display',focusSettings:'ms-settings:quiethours',snippingTool:'ms-screenclip:'};const target=targets[args.target];if(!target)throw new Error('Unknown utility');if(target.endsWith('.exe'))require('node:child_process').spawn(target,[],{detached:true,windowsHide:true,stdio:'ignore'}).unref();else await shell.openExternal(target);break;}
 case 'capture.screenshot':{
  const display=selectedDisplay();const region=args.mode==='area'?await capture.selectArea():null;if(args.mode==='area'&&!region)break;
  island.hide();await new Promise(r=>setTimeout(r,200));try{
   const size={width:Math.round(display.size.width*display.scaleFactor),height:Math.round(display.size.height*display.scaleFactor)};
   const sources=await desktopCapturer.getSources({types:['screen'],thumbnailSize:size});const source=sources.find(x=>x.display_id===String(display.id));if(!source)throw new Error('Display capture unavailable');
   let picture=source.thumbnail;if(region){const actual=picture.getSize();picture=picture.crop({x:Math.round(region.x*actual.width/display.bounds.width),y:Math.round(region.y*actual.height/display.bounds.height),width:Math.round(region.width*actual.width/display.bounds.width),height:Math.round(region.height*actual.height/display.bounds.height)});}
   const folder=path.join(app.getPath('pictures'),'Notch Screenshots');fs.mkdirSync(folder,{recursive:true});const file=path.join(folder,new Date().toISOString().replace(/[:.]/g,'-')+'.png');fs.writeFileSync(file,picture.toPNG());await clipApi.writeImage(picture);return{file};
  }finally{island.showInactive();}
 }
 case 'capture.record':await capture.start(args);break;
 case 'capture.stop':await capture.stop();break;
 case 'capture.cancel':await capture.stop(true);break;
 case 'capture.reveal':if(capture.state.file&&fs.existsSync(capture.state.file))shell.showItemInFolder(capture.state.file);else throw new Error('No saved recording');break;
 case 'window.settings':await openSettings();break;
 case 'window.closeSettings':settingsWindow?.close();break;
 case 'window.fullscreen':if(fullWindow){fullWindow.close();break;}fullWindow=new BrowserWindow(options({fullscreen:true,resizable:true,skipTaskbar:false,backgroundColor:'#0a0a0c'}));secure(fullWindow);await route(fullWindow,'#fullscreen');fullWindow.show();fullWindow.on('closed',()=>{fullWindow=null;});break;
 case 'window.quit':diagnostic('quit-command',{sender:event.sender.id});app.quit();break;
 case 'window.collapse':ui('collapse');break;
 case 'window.expand':reveal();break;
 default:throw new Error('This feature is not available yet');
 }
}
app.whenReady().then(async()=>{
 protocol.handle('yuta-asset',request=>imageAssets.handle(request));
 protocol.handle('https',require('./app-origin.cjs').appOriginHandler(path.join(root,'dist'),request=>require('electron').net.fetch(request,{bypassCustomProtocolHandlers:true})));
 visibility=new (require('./visibility.cjs').Visibility)(app.getPath('userData'));store=new StateStore(app.getPath('userData'));if(!verificationMode&&packageFamily.startsWith('Yuta.Notch_'))require('./legacy.cjs').importLegacyPreferences(path.join(process.env.LOCALAPPDATA||app.getPath('appData'),'Perch'),app.getPath('userData'),store);visibility=new (require('./visibility.cjs').Visibility)(app.getPath('userData'));hotkey=new ShortcutManager(globalShortcut,{hotkey:reveal,clipboardHotkey:revealClipboard},{reserved:()=>[{value:store.data.flow?.hotkey||'Control+Space',name:'Flow'}]});if(!verificationMode)for(const key of ['hotkey','clipboardHotkey'])try{hotkey.set({[key]:store.data.settings[key]});}catch(e){error(key,e);}shortcutRecorder=new (require('./shortcut-recording.cjs').ShortcutRecording)(hotkey,{onError:(key,message)=>error(key,message),onEnd:(owner,id)=>ui('shortcutRecordingEnded',{id},owner)});fs.mkdirSync(app.getPath('userData'),{recursive:true});
 overlays=new ScreenOverlays({options,secure,route,display:selectedDisplay,native:(name,args)=>bridge.command(name,args),settings:()=>store.data.settings,brightness:()=>store.data.brightness,directory:app.getPath('userData'),onUpdate:data=>{store.data.overlays=data;broadcast();},onError:e=>error('overlays',e)});overlays.configure();
 widgets=new Widgets({diagnostic,directory:app.getPath('userData'),options,secure,route,settings:()=>store.data.settings,onDock:view=>{if(view==='mirror'){mirrorRouter.dock();return;}const tab={now:'home',checklist:'focus',lyrics:'media',network:'stats'}[view]||view;store.updateSettings({activeTab:tab});reveal();ui('selectTab',tab);broadcast();}});
 mirrorRouter=new MirrorRouter({directory:app.getPath('userData'),getIsland:()=>island,widgets,reveal,ui,
 smoothWifiVideo:()=>store.data.settings.smoothWifiVideo,restoredEndpoint:store.data.mirrorEndpoint,restoredIdentity:store.mirrorIdentity,rememberEndpoint:(address,identity)=>{
   store.data.mirrorEndpoint=address;
   store.mirrorIdentity=identity;
   try{store.save();}catch(e){error('storage',e);}
 },captureRestriction:source=>{
   if(store.data.settings.hideFromCapture)return 'Turn off Hide Notch in screen captures to mirror your phone.';
   if(source===island&&['starting','recording','stopping'].includes(store.data.recording?.status))return 'Finish the Yuta recording or open the phone widget to start mirroring.';
   return null;
 },publish:state=>{
   store.data.mirror=state;
   broadcast();
 }});

 const legacyDarch=path.join(process.env.LOCALAPPDATA||app.getPath('appData'),'Perch');
 // An in-place MSIX upgrade shares only the existing protected Darch token file.
 // Portable candidates and verification profiles never touch the installed account.
 const darchDirectory=!verificationMode&&packageFamily.startsWith('Yuta.Notch_')&&fs.existsSync(path.join(legacyDarch,'darch-credentials.bin'))?legacyDarch:app.getPath('userData');
 darch=new Darch({root,directory:darchDirectory,verification:verificationMode,onUpdate:data=>{store.data.darch=data;broadcast();}});darch.start();
 agentNotices=new AgentNotices(active=>{
   store.data.agentRequestPeek=active?.kind==='request'?{id:active.id,expires:active.expires}:null;
   store.data.agentCompletion=active?.kind==='complete'?{...active.session,expires:active.expires}:null;
   pollPointer(true);broadcast();
 });
 store.data.agentRequestPeek=null;
 agents=new Agents({directory:app.getPath('userData'),root,settings:()=>store.data.settings,shell,verification:verificationMode,onUpdate:data=>{agentNotices.requests(data.requests);store.data.agents=data;broadcast();},onNotice:session=>agentNotices.complete(session)});await agents.start();
 quickApps=new QuickApps({directory:app.getPath('userData'),app,shell,nativeImage,dialog:appDialogs,onUpdate:slots=>{store.data.quickApps=slots;broadcast();}});await quickApps.publish();
 notifications=new NotificationPreviews(data=>{store.data.notification=data;pollPointer(true);broadcast();});
 timers.push(setInterval(()=>{
   const blocked=notificationSuppressed||!!fullWindow||store.data.notificationAccess?.previewAllowed===false;
   agentNotices.tick(blocked?'suppress':agentSurfaceAvailable&&!agentEditorId?'show':'wait');
 },250));
 notificationInbox=new NotificationInbox({directory:app.getPath('userData'),protection:safeStorage,onUpdate:data=>{store.data.notificationInbox=data;broadcast();},onError:message=>error('notificationInbox',message)});
 store.data.notificationInbox={items:[],unread:0};
 weatherService=new WeatherService(app.getPath('userData'));
 morphs=new Morphs(()=>store.data.settings,morph=>{store.data.morph=morph;broadcast();});
 downloads=new Downloads({directory:app.getPath('downloads'),dataDirectory:app.getPath('userData'),onUpdate:data=>{store.data.downloads=data;broadcast();},onComplete:item=>morphs.push('downloadDone',{title:'Download complete',detail:item.name},4000)});store.data.downloads=downloads.state;
 mediaServices=new MediaServices({directory:app.getPath('userData'),onUpdate:lyrics=>{store.data.lyrics=lyrics;broadcast();}});store.data.lyrics=mediaServices.snapshot;
 store.data.capabilities={media:false,audio:false,audioOutput:false,brightness:false,bluetooth:false,clipboard:true,shelf:true,weather:true,stats:true,capture:true,recording:true,agents:true,mixer:false,phone:true};loadClipboard();
 const filesWorkspace=require('./files-workspace.cjs').registerFilesWorkspace({ipcMain,trusted,store,app,appDialogs,nativeImage,shell,native:(name,args)=>bridge.command(name,args)});
 require('./file-converter.cjs').registerFileConverter({ipcMain,trusted,store,app,appDialogs,workspace:filesWorkspace});
 ipcMain.handle('notch:getState',event=>{if(!trusted(event))throw new Error('Unknown window');return store.data;});
 ipcMain.handle('notch:command',async(event,name,args)=>{try{if(!trusted(event))throw new Error('Unknown window');if(typeof name!=='string'||JSON.stringify(args||{}).length>250000)throw new Error('Invalid request');return{ok:true,data:await command(name,args||{},event)};}catch(e){return{ok:false,error:e.message};}});
 capture=new CaptureService(require('electron'),path.join(app.getPath('videos'),'Notch Recordings'),data=>{store.data.recording=data;mirrorRouter?.protect();island?.setContentProtection(!!store.data.settings.hideFromCapture||store.data.settings.activeTab==='teleprompter'&&!!store.data.settings.teleHideFromCapture||['starting','recording','stopping'].includes(data.status));broadcast();},selectedDisplay);
 require('electron').powerMonitor.on('suspend',()=>{void Promise.resolve(mirrorRouter.host.stop()).catch(e=>error('mirror',e));try{power?.stopAwake();}catch(e){error('power',e);}void capture.stop();void overlays.lightOff().catch(e=>error('overlays',e));overlays.hideCloak();});
 for(const event of ['display-removed','display-metrics-changed'])screen.on(event,()=>{widgets?.displaysChanged();void overlays.displayChanged().catch(e=>error('overlays',e));updateNativeMonitor();});
 phone=new PhoneLink(path.join(app.getPath('downloads'),'Notch Phone'),data=>{store.data.phone=data;broadcast();},file=>addShelfFiles([file]));
 flow=new FlowBridge(root,data=>{store.data.flow=data;store.data.capabilities.flow=data.connected;for(const [key,message]of hotkey?.releaseReserved()||[])store.data.errors[key]=message;const active=['listening','processing','complete','cancelled','error'].includes(data.phase);updateFlowWindow(island,active);broadcast();});
 if(!verificationMode)try{power=new PowerControls({directory:app.getPath('userData'),native:createPowerNative(koffi),blocker:require('electron').powerSaveBlocker,onUpdate:data=>{store.data.power=data;broadcast();}});power.start();}catch(e){store.data.power={available:false,lid:null,awake:null,error:e.message};}
 await createIsland();startTray();if(store.data.settings.downloadTracking&&!verificationMode)downloads.start();if(store.data.settings.flowEnabled&&!verificationMode)flow.start();bridge=new NativeBridge(root,nativeEvent);bridge.start();applyPerformance();if(store.data.settings.weatherCity||store.data.settings.weatherAuto)void refreshWeather();
 timers.push(setInterval(()=>notifications.tick(notificationDisposition({access:store.data.notificationAccess,hardSuppressed:notificationSuppressed,fullWindow:!!fullWindow,flowActive:['listening','processing','complete','cancelled','error'].includes(store.data.flow?.phase),surfaceAvailable:notificationSurfaceAvailable})),250),setInterval(()=>{const pruned=pruneClipboard(store.data.clipboard);if(pruned.length!==store.data.clipboard.length){store.data.clipboard=pruned;saveClipboard();broadcast();}},60000),setInterval(pollPointer,40),setInterval(pollClipboard,750),setInterval(()=>{const ticking=store.data.timer.running||store.data.stopwatch.running;const completed=store.tick();if(completed){morphs.push('timerDone',{title:store.data.timer.mode==='focus'?'Focus complete':'Break complete',detail:store.data.timer.mode==='focus'?'Time for a short break':'Ready for your next session'},5000);new Notification({title:'Focus complete',body:'Your focus session has finished.'}).show();}if(ticking)broadcast();},1000),setInterval(()=>{if(store.data.settings.weatherCity||store.data.settings.weatherAuto)void refreshWeather();},900000));
});
let quittingReady=false,draining=false;
app.on('before-quit',async event=>{
 diagnostic('before-quit',{quittingReady,draining});
 if(!quittingReady){event.preventDefault();if(draining)return;draining=true;try{power?.close();}catch(e){diagnostic('power-close',{error:e.message});}await Promise.allSettled([mirrorRouter?.dispose(),agents?.close(),widgets?.close(),overlays?.close(),flow?.close(),phone?.stop(),capture?.close(),downloads?.stop()]);quittingReady=true;app.quit();return;}
 shuttingDown=true;shortcutRecorder?.dispose();hotkey?.close();darch?.close();mediaServices?.close();for(const timer of timers)clearInterval(timer);clearTimeout(collapseJob);bridge?.close();store?.save();tray?.destroy();
});
app.on('window-all-closed',()=>{if(shuttingDown)app.quit();});
