'use strict';
const {randomUUID}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {MEDIA_SETTINGS,isMediaSetting,validMediaSetting}=require('./media-services.cjs');
const TABS=['home','darch','media','controls','mixer','bluetooth','shelf','clipboard','focus','weather','teleprompter','capture','stopwatch','stats','agents','notifications'];
const defaults={smoothWifiVideo:true,smartAvoidance:true,hotkey:'Alt+Space',clipboardHotkey:'Alt+Shift+V',hoverDelay:450,companion:'yuta',companionEnabled:true,sensory:true,gatedspaceEnabled:true,darchHiddenSections:['games','sat','admin'],themeClosed:false,agentObserve:true,agentApprovals:'all',edgeLightWidth:28,edgeLightWarmth:50,cloakEnabled:false,notificationPreviews:false,notificationsDuringDnd:false,weatherAuto:false,closedIndicator:'auto',downloadTracking:true,shelfCount:true,privacyDots:true,smartMorph:true,morphMusic:true,morphFocus:true,morphPower:true,morphDownloads:true,morphActivation:'auto',morphAnimation:'subtle',morphSpeed:'normal',taskSort:'manual',hiddenStats:[],...MEDIA_SETTINGS.defaults,hideFromCapture:false,teleHideFromCapture:false,flowEnabled:true,position:'top',displayId:'primary',edgeOffset:.5,notchThickness:32,notchLength:0,barThickness:64,barLength:100,hideUntilHover:false,hideMaximized:false,hideFullscreen:true,lockPosition:false,activeTab:'home',wheelControl:'volume',systemHud:true,shape:'notch',scale:1,corner:'squared',material:'dark-glass',accent:'#a69bdf',restingColor:'#000000',expandedColor:'#000000',cardTone:'dark',clockFormat:'12',clockDate:'off',clockSize:'default',clockWeight:600,hover:true,keepOpen:false,lastTab:true,startup:false,pillGap:12,performance:'balanced',tabOrder:TABS,hiddenTabs:['controls','mixer','bluetooth','shelf','clipboard','focus','weather','teleprompter','capture','stopwatch','stats','agents'],theme:'none',edgeGlow:'off',weatherCity:'',weatherUnits:'c',clipboardCapture:true,musicVisualizer:true,batteryPercent:false};
const enumSettings={companion:['yuta','panda','rika'],agentApprovals:['all','claude','none'],closedIndicator:['auto','battery','cpu','memory','task','none'],taskSort:['manual','unfinished','alpha','newest','oldest'],morphActivation:['auto','manual'],morphAnimation:['off','subtle','full'],morphSpeed:['fast','normal','slow'],position:['top','top-left','top-right','left','right'],activeTab:TABS,wheelControl:['volume','brightness','off'],shape:['notch','pill','bar'],corner:['squared','rounded'],material:['dark-glass','glass','solid'],cardTone:['light','dark','darker'],clockFormat:['12','24'],clockDate:['day','date','both','off'],clockSize:['small','default','large'],performance:['auto','saver','balanced','best'],edgeGlow:['off','subtle','strong'],weatherUnits:['c','f']};
const numberSettings={hoverDelay:[200,1200],edgeLightWidth:[8,80],edgeLightWarmth:[0,100],edgeOffset:[0,1],notchThickness:[28,72],notchLength:[0,360],barThickness:[48,260],barLength:[35,100],scale:[.7,1.3],clockWeight:[400,700],pillGap:[0,80]};
const boolSettings=['smoothWifiVideo','smartAvoidance','companionEnabled','sensory','gatedspaceEnabled','themeClosed','agentObserve','cloakEnabled','notificationPreviews','notificationsDuringDnd','weatherAuto','downloadTracking','shelfCount','privacyDots','smartMorph','morphMusic','morphFocus','morphPower','morphDownloads','hideFromCapture','teleHideFromCapture','hideUntilHover','hideMaximized','hideFullscreen','lockPosition','systemHud','flowEnabled','hover','keepOpen','lastTab','startup','clipboardCapture','musicVisualizer','batteryPercent'];
const colorSettings=['accent','restingColor','expandedColor'];
function validSettings(changes){
  if(!changes||typeof changes!=='object'||Array.isArray(changes))throw new Error('Invalid settings');
  const out={};
  for(const [key,value] of Object.entries(changes)){
    if(isMediaSetting(key)){out[key]=validMediaSetting(key,value);}
    else if(enumSettings[key]){if(!enumSettings[key].includes(value))throw new Error(`Invalid ${key}`);out[key]=value;}
    else if(numberSettings[key]){if(!Number.isFinite(value))throw new Error(`Invalid ${key}`);out[key]=Math.max(numberSettings[key][0],Math.min(numberSettings[key][1],value));}
    else if(boolSettings.includes(key)){if(typeof value!=='boolean')throw new Error(`Invalid ${key}`);out[key]=value;}
    else if(colorSettings.includes(key)){if(typeof value!=='string'||!/^#[\da-f]{6}$/i.test(value))throw new Error(`Invalid ${key}`);out[key]=value;}
    else if(key==='darchHiddenSections'){if(!Array.isArray(value)||value.some(v=>!require('./darch.cjs').sections.includes(v)))throw new Error('Unknown Darch section');out[key]=[...new Set(value)];}
    else if(key==='hotkey'||key==='clipboardHotkey'){if(!(key==='clipboardHotkey'&&value==='')&&!require('./hotkey.cjs').validHotkey(value))throw new Error('Choose a valid shortcut; Ctrl + Space is reserved for Flow.');out[key]=value;}
    else if(key==='hiddenStats'){if(!Array.isArray(value)||value.some(v=>!['cpu','memory','network','storage','battery','uptime'].includes(v)))throw new Error('Unknown stats tile');out[key]=[...new Set(value)];}
    else if(key==='tabOrder'||key==='hiddenTabs'){if(!Array.isArray(value)||value.some(v=>!TABS.includes(v)))throw new Error('Unknown tab');out[key]=[...new Set(value)];if(key==='tabOrder')out[key].push(...TABS.filter(t=>!out[key].includes(t)));}
    else if(key==='displayId'){if(typeof value!=='string'||value.length>80||!/^[a-z0-9-]+$/i.test(value))throw new Error('Invalid display');out[key]=value;}
    else if(key==='weatherCity'){if(typeof value!=='string'||value.length>100)throw new Error('Invalid city');out[key]=value.trim();}
    else if(key==='theme'){if(typeof value!=='string'||!['none','visualizer','ambient','waves','synthwave','fireflies','holographic','topographic','aurora','night-sky','midnight-liquid','liquid-titanium','supernova-horizon','cyber-matrix-3d','celestial-orrery','prism-core'].includes(value))throw new Error('Invalid theme');out[key]=value;}
    else throw new Error(`Unknown setting: ${key}`);
  }
  return out;
}
function remaining(timer,now=Date.now()){return timer.running&&timer.deadline?Math.max(0,Math.ceil((timer.deadline-now)/1000)):timer.remaining;}
function restore(saved,data){
 if(!saved||typeof saved!=='object'||Array.isArray(saved))throw new Error('Invalid saved state');
 const settings={...data.settings,...validSettings(saved.settings||{})};
 const next={settings};
 if(require('./mirror-wireless.cjs').isWirelessAddress(saved.mirrorEndpoint))next.mirrorEndpoint=saved.mirrorEndpoint;
 if(saved.timer){const t=saved.timer;if(!['focus','break'].includes(t.mode)||typeof t.running!=='boolean'||!Number.isFinite(t.remaining)||t.remaining<0||t.remaining>10800||!['focusMinutes','breakMinutes'].every(k=>Number.isFinite(t[k])&&t[k]>=1&&t[k]<=180)||!(t.deadline===null||Number.isFinite(t.deadline))||!Array.isArray(t.tasks)||t.tasks.length>500||t.tasks.some(x=>typeof x.id!=='string'||typeof x.text!=='string'||x.text.length>1000||typeof x.done!=='boolean'||!Number.isFinite(x.createdAt)))throw new Error('Invalid saved timer');next.timer=t;}
 if(saved.shelf){if(!Array.isArray(saved.shelf)||saved.shelf.length>500||saved.shelf.some(x=>typeof x.id!=='string'||typeof x.path!=='string'||!path.isAbsolute(x.path)||typeof x.name!=='string'||typeof x.kind!=='string'||!Number.isFinite(x.size)))throw new Error('Invalid saved shelf');next.shelf=saved.shelf;}
 if(saved.stopwatch){const s=saved.stopwatch;if(typeof s.running!=='boolean'||!Number.isFinite(s.elapsed)||s.elapsed<0||!(s.startedAt===null||Number.isFinite(s.startedAt)))throw new Error('Invalid saved stopwatch');next.stopwatch=s;}
 if(saved.teleprompter){const p=saved.teleprompter;if(typeof p.script!=='string'||p.script.length>200000||!Number.isFinite(p.wpm)||p.wpm<30||p.wpm>350)throw new Error('Invalid saved script');next.teleprompter=p;}
 Object.assign(data,next);
}
const {pruneClipboard}=require('./clipboard-history.cjs');
class StateStore{
 constructor(directory){
  this.file=path.join(directory,'state.json');
  this.data={settings:{...defaults,tabOrder:[...TABS]},media:null,stats:null,mixer:[],audio:null,brightness:null,bluetooth:null,clipboard:[],timer:{mode:'focus',focusMinutes:25,breakMinutes:5,remaining:1500,running:false,deadline:null,tasks:[]},weather:null,shelf:[],stopwatch:{running:false,elapsed:0,startedAt:null},teleprompter:{script:'Hi everyone, and thanks for joining.\n\nToday I want to show you what we have been working on.\n\nTake a breath, speak naturally, and keep your eyes near the camera.',wpm:150},capabilities:{},errors:{}};
  try{const saved=JSON.parse(fs.readFileSync(this.file,'utf8'));restore(saved,this.data);this.mirrorIdentity=require('./mirror-discovery.cjs').normalizeIdentity(saved.mirrorIdentity);this.data.timer.remaining=remaining(this.data.timer);if(!this.data.timer.remaining){this.data.timer.running=false;this.data.timer.deadline=null;} }catch(e){if(e.code!=='ENOENT')this.data.errors.storage='Saved settings could not be loaded';}
 }
 save(){fs.mkdirSync(path.dirname(this.file),{recursive:true});const {settings,timer,shelf,stopwatch,teleprompter,mirrorEndpoint}=this.data;const temp=this.file+'.tmp';fs.writeFileSync(temp,JSON.stringify({settings,timer,shelf,stopwatch,teleprompter,mirrorEndpoint,mirrorIdentity:this.mirrorIdentity||undefined}));fs.renameSync(temp,this.file);}
 updateSettings(changes){const validated=validSettings(changes),settings=this.data.settings,previous={...settings};Object.assign(settings,validated);try{this.save();}catch(error){for(const key of Object.keys(validated))if(Object.hasOwn(previous,key))settings[key]=previous[key];else delete settings[key];throw error;}}
 tick(now=Date.now()){const t=this.data.timer;t.remaining=remaining(t,now);if(t.running&&t.remaining===0){t.running=false;t.deadline=null;this.save();return true;}return false;}
 timer(command,args={},now=Date.now()){
  const t=this.data.timer;t.remaining=remaining(t,now);
  if(command==='timer.toggle'){
   t.running=!t.running;
   if(t.running&&t.remaining===0)t.remaining=t[`${t.mode}Minutes`]*60;
   t.deadline=t.running?now+t.remaining*1000:null;
  }
  else if(command==='timer.reset'){t.running=false;t.deadline=null;t.remaining=t[`${t.mode}Minutes`]*60;}
  else if(command==='timer.adjust'){if(!Number.isFinite(args.minutes)||Math.abs(args.minutes)>30)throw new Error('Adjust by up to 30 minutes');const delta=Math.round(args.minutes)*60;t.remaining=Math.max(1,Math.min(10800,t.remaining+delta));t[`${t.mode}Minutes`]=Math.max(1,Math.min(180,t[`${t.mode}Minutes`]+Math.round(args.minutes)));if(t.running)t.deadline=now+t.remaining*1000;}
  else if(command==='timer.configure'){
   if(t.running)throw new Error('Pause the timer before changing its duration');
   if(args.mode){if(!['focus','break'].includes(args.mode))throw new Error('Unknown timer mode');t.mode=args.mode;}
   for(const k of ['focusMinutes','breakMinutes'])if(args[k]!==undefined){if(!Number.isFinite(args[k]))throw new Error('Invalid duration');t[k]=Math.round(Math.max(1,Math.min(180,args[k])));}
   t.remaining=t[`${t.mode}Minutes`]*60;
  }
  this.save();
 }
 task(command,args={}){
  const tasks=this.data.timer.tasks;
  if(command==='task.select'){if(args.id!==null&&!tasks.some(t=>t.id===args.id&&!t.done))throw new Error('Choose an unfinished task');this.data.timer.activeTaskId=args.id;}
  else if(command==='task.add'){const text=String(args.text||'').trim().slice(0,1000);if(!text)throw new Error('Enter a task');if(tasks.length>=500)throw new Error('Task limit reached');tasks.push({id:randomUUID(),text,done:false,createdAt:Date.now()});}
  else if(command==='task.clearCompleted')this.data.timer.tasks=tasks.filter(t=>!t.done);
  else if(command==='task.reorder'){if(!Array.isArray(args.ids)||args.ids.length!==tasks.length||new Set(args.ids).size!==tasks.length||args.ids.some(id=>!tasks.some(t=>t.id===id)))throw new Error('Invalid task order');this.data.timer.tasks=args.ids.map(id=>tasks.find(t=>t.id===id));}
  else {const i=tasks.findIndex(t=>t.id===args.id);if(i<0)throw new Error('Task no longer exists');if(command==='task.toggle')tasks[i].done=!tasks[i].done;else if(command==='task.remove')tasks.splice(i,1);else throw new Error('Unsupported task action');}
  if(this.data.timer.activeTaskId&&!this.data.timer.tasks.some(t=>t.id===this.data.timer.activeTaskId&&!t.done))this.data.timer.activeTaskId=null;
  this.save();
 }
 stopwatch(command,now=Date.now()){const s=this.data.stopwatch;if(command==='stopwatch.reset'){s.elapsed=0;s.startedAt=null;s.running=false;}else if(s.running){s.elapsed+=now-s.startedAt;s.startedAt=null;s.running=false;}else{s.startedAt=now;s.running=true;}this.save();}
}
module.exports={StateStore,defaults,validSettings,remaining,pruneClipboard};
