import {mediaDefaults} from './media/prefs';
import type {AppState,Command,NotchBridge,Tab} from './contract';
export const isPreview=!window.notch;
const tabs:Tab[]=['home','darch','media','controls','mixer','bluetooth','shelf','clipboard','focus','weather','teleprompter','capture','stopwatch','stats','agents','notifications'];
export function emptyState():AppState{return{
 settings:{smoothWifiVideo:true,smartAvoidance:true,hotkey:'Alt+Space',clipboardHotkey:'Alt+Shift+V',hoverDelay:450,companion:'yuta',companionEnabled:true,sensory:true,gatedspaceEnabled:true,darchHiddenSections:['games','sat','admin'],...mediaDefaults,flowEnabled:true,position:'top',displayId:'primary',edgeOffset:.5,notchThickness:32,notchLength:0,barThickness:64,barLength:100,hideUntilHover:false,hideMaximized:false,hideFullscreen:true,lockPosition:false,activeTab:'home',wheelControl:'volume',systemHud:true,shape:'notch',scale:1,corner:'squared',material:'dark-glass',accent:'#a69bdf',restingColor:'#000000',expandedColor:'#000000',cardTone:'dark',clockFormat:'12',clockDate:'off',clockSize:'default',clockWeight:600,hover:true,keepOpen:false,lastTab:true,startup:false,pillGap:12,performance:'balanced',tabOrder:tabs,hiddenTabs:['controls','mixer','bluetooth','shelf','clipboard','focus','weather','teleprompter','capture','stopwatch','stats','agents'],theme:'none',edgeGlow:'off',weatherCity:'',weatherUnits:'c',clipboardCapture:true,musicVisualizer:true,batteryPercent:false},
 lyrics:null,media:null,stats:null,mixer:[],audio:null,brightness:null,bluetooth:null,clipboard:[],timer:{mode:'focus',focusMinutes:25,breakMinutes:5,remaining:1500,running:false,deadline:null,tasks:[]},weather:null,shelf:[],stopwatch:{running:false,elapsed:0,startedAt:null},teleprompter:{script:'Hi everyone, and thanks for joining.\n\nToday I want to show you what we have been working on.\n\nTake a breath, speak naturally, and keep your eyes near the camera.',wpm:150},capabilities:{},errors:{}
};}
let sample=emptyState();const listeners=new Set<(s:AppState)=>void>();const uiListeners=new Set<(e:{type:string;value?:unknown})=>void>();
try{const saved=JSON.parse(localStorage.getItem('notch-preview-state')||'null');if(saved){sample.settings={...sample.settings,...saved.settings,tabOrder:[...new Set([...(Array.isArray(saved.settings?.tabOrder)?saved.settings.tabOrder:[]),...tabs])].filter(tab=>tabs.includes(tab))};sample.timer=saved.timer||sample.timer;sample.teleprompter=saved.teleprompter||sample.teleprompter;}}catch{}
const send=()=>{localStorage.setItem('notch-preview-state',JSON.stringify({settings:sample.settings,timer:sample.timer,teleprompter:sample.teleprompter}));for(const fn of listeners)fn(structuredClone(sample));};
const preview:NotchBridge={async getState(){return structuredClone(sample);},subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);},onUi(fn){uiListeners.add(fn);return()=>uiListeners.delete(fn);},async command(name,args:unknown={}){
 const a=args as Record<string,unknown>;const t=sample.timer;
 if(name==='mirror.open'||name==='mirror.quickOpen'){
  sample.mirror={phase:'error',devices:[],activeDevice:null,error:'Open Mirror phone in the Windows app to connect an Android phone. This browser is a layout preview.'};send();
  for(const fn of uiListeners)fn({type:'openMirror'});return{ok:true};
 }
 if(name==='mirror.viewport'||name==='mirror.present'||name==='shortcuts.record')return{ok:true};
 if(name==='mirror.scan'){sample.mirror={phase:'error',devices:[],activeDevice:null,error:'Open Phone mirror in the Windows app to connect an Android phone.'};send();return{ok:true};}
 if(name.startsWith('ui.'))return{ok:true};
 if(name.startsWith('window.')){const type=name.split('.')[1];for(const fn of uiListeners)fn({type});return{ok:true};}
 if(name==='settings.update')sample.settings={...sample.settings,...a};
 else if(name==='timer.toggle'){t.running=!t.running;t.deadline=t.running?Date.now()+t.remaining*1000:null;}
 else if(name==='timer.reset'){t.running=false;t.deadline=null;t.remaining=t.mode==='focus'?t.focusMinutes*60:t.breakMinutes*60;}
 else if(name==='timer.configure'){Object.assign(t,a);t.remaining=t.mode==='focus'?t.focusMinutes*60:t.breakMinutes*60;}
 else if(name==='task.select')t.activeTaskId=a.id as string|null;
 else if(name==='task.reorder'&&Array.isArray(a.ids))t.tasks=(a.ids as string[]).map(id=>t.tasks.find(t=>t.id===id)!).filter(Boolean);
 else if(name==='task.add'){const text=String(a.text||'').trim();if(text)t.tasks.push({id:crypto.randomUUID(),text,done:false,createdAt:Date.now()});}
 else if(name==='task.toggle'){const task=t.tasks.find(x=>x.id===a.id);if(task)task.done=!task.done;}
 else if(name==='task.remove')t.tasks=t.tasks.filter(x=>x.id!==a.id);
 else if(name==='task.clearCompleted')t.tasks=t.tasks.filter(x=>!x.done);
 else if(name==='teleprompter.save')sample.teleprompter={script:String(a.script),wpm:Number(a.wpm)};
 else if(name==='stopwatch.toggle'){const s=sample.stopwatch;if(s.running){s.elapsed+=Date.now()-(s.startedAt||0);s.startedAt=null;}else s.startedAt=Date.now();s.running=!s.running;}
 else if(name==='stopwatch.reset')sample.stopwatch={running:false,elapsed:0,startedAt:null};
 else return{ok:false,error:'This action needs the Windows app. This browser is a layout preview.'};
 send();return{ok:true};
}};
if(isPreview)setInterval(()=>{if(sample.timer.running&&sample.timer.deadline){sample.timer.remaining=Math.max(0,Math.ceil((sample.timer.deadline-Date.now())/1000));if(!sample.timer.remaining)sample.timer.running=false;send();}},250);
export const bridge=window.notch||preview;
export async function act(name:Command,args?:unknown){const r=await bridge.command(name,args);if(!r.ok)throw new Error(r.error||'The action failed');return r;}
