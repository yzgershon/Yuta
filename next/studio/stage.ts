import type {AppState,NotchBridge,FlowState} from '../src/contract';
import {scenes} from './scenes';
import './stage.css';

let state:AppState;
type UiEvent = {type:string;value?:unknown};
const updates = new Set<(s:AppState)=>void>();
const events = new Set<(e:UiEvent)=>void>();
const audio = new Set<(levels:number[],voice?:number)=>void>();
const ui = (type:string,value?:unknown)=>events.forEach(fn=>fn({type,value}));
const publish = (patch:Partial<AppState>)=>{state={...state,...patch};updates.forEach(fn=>fn(state));};
const after:(()=>void)[]=[];
let tick=0, generation=0, phase=0, playing=false;
let lastScene='music', source='', glow=true, theme='none', scale=1;
let refined=true;
let shell:typeof import('./preview-shell');
let resetState:()=>AppState;
const notify=(type:string,extra:Record<string,unknown>={})=>parent.postMessage({studio:'yuta-stage',type,...extra},'*');
function clearTimers(){delete document.documentElement.dataset.leaving;after.splice(0).forEach(fn=>fn());clearInterval(tick);generation++;playing=false;}
function later(ms:number,fn:()=>void){const id=setTimeout(fn,ms);after.push(()=>clearTimeout(id));}
function settle(ms:number,action:()=>void){
  later(ms-140,()=>{
    if(refined&&document.querySelector('.island.is-open,.compact-media,.closed-recording,.privacy-dots i,.idea-notch,.screen-edge-light'))
      document.documentElement.dataset.leaving='true';
  });
  later(ms,()=>{delete document.documentElement.dataset.leaving;action();});
}
function reset(){state=resetState();updates.forEach(fn=>fn(state));}
function end(){clearTimers();ui('forceCollapse');ui('avoidance',false);reset();overlay('');notify('ended');}
function art(){
  const c=document.createElement('canvas');c.width=c.height=160;const ctx=c.getContext('2d')!;
  const sky=ctx.createLinearGradient(10,0,120,160);sky.addColorStop(0,'#a2d1df');sky.addColorStop(.52,'#6e88b6');sky.addColorStop(.75,'#a9a0be');sky.addColorStop(1,'#564671');ctx.fillStyle=sky;ctx.fillRect(0,0,160,160);
  ctx.fillStyle='#f0cda7';ctx.beginPath();ctx.arc(109,46,18,0,Math.PI*2);ctx.fill();
  for(let row=0;row<4;row++){ctx.fillStyle=['#777b9b','#59647d','#364358','#1a2637'][row];ctx.beginPath();ctx.moveTo(0,160);
    for(let x=0;x<=161;x++){const y=60+row*19+Math.sin(x/39+row)*14+Math.sin(x/11+row*.6)*5;ctx.lineTo(x,y);}ctx.lineTo(161,160);ctx.fill();}
  return c.toDataURL();
}
const artwork=art();
const sampleTrack={title:'Blue Hour',artist:'North Window',source:'Music',album:'Field Notes',playing:true,position:43,duration:188,artwork,updatedAt:0,canSeek:true};
function voice(t:number){const words=Math.max(0,Math.sin(t*5.5)+.22*Math.sin(t*11));return words*(.19+.65*Math.sin(t*3.1)**2);}
// The same deterministic audio fixture drives both designs. Distinct beat
// envelopes leave visible space between transients across the frequency bands.
function bandLevels(t:number){
  const beat=t*2.04;
  const kick=Math.exp(-(beat%1)*8.8);
  const snare=Math.exp(-((beat+1)%2)*10.5);
  const hat=Math.exp(-((beat*2+.12)%1)*7);
  const phrase=(Math.floor(beat)%8===7)?.48:1;
  return Array.from({length:24},(_,i)=>{
    const x=i/23;
    const band=(center:number,width:number)=>Math.exp(-((x-center)**2)/(2*width**2));
    const note=.52+.2*Math.sin(t*3.3);
    const detail=Math.sin(t*(5.7+i*.29)+i*2.31)**2;
    return Math.min(.87,phrase*(.025+kick*.80*band(.13,.115)+snare*.8*band(.48,.15)+hat*.55*band(.88,.10)+detail*.32*band(note,.21)));
  });
}
function startMeter(mic=false){
  const start=performance.now();
  tick=window.setInterval(()=>{const t=(performance.now()-start)/1000;
    audio.forEach(fn=>fn(bandLevels(t),mic?voice(t)*.45:0));},42);
}
function overlay(type:string){
  let layer=document.getElementById('studio-overlay');
  if(!layer){layer=document.createElement('div');layer.id='studio-overlay';document.body.append(layer);}
  layer.replaceChildren();
  document.documentElement.dataset.concept=String(type==='ring'||type==='usb');
  layer.className='';
  if(!type)return;
  if(type==='edge'){void Promise.all([import('react'),import('react-dom/client'),import('../src/screen-overlays')]).then(([React,ReactDOM,{EdgeLight}])=>{
    if(!playing||lastScene!=='edge')return;const host=document.createElement('div');layer!.append(host);
    const root=ReactDOM.createRoot(host);root.render(React.createElement(EdgeLight,{state}));after.push(()=>root.unmount());});return;}
  layer.className='concept-layer';
  const panel=document.createElement('div');panel.className='idea-notch '+type;
  const symbol=document.createElement('span');symbol.className='idea-symbol';symbol.textContent=type==='ring'?'↗':'⇄';
  const copy=document.createElement('div');const line=document.createElement('small');line.textContent=type==='ring'?source+' · Incoming call':'USB accessory connected';
  const title=document.createElement('strong');title.textContent=type==='ring'?'Maya Chen':'Portable SSD';
  const pulse=document.createElement('i');pulse.className='idea-pulse';copy.append(line,title);panel.append(symbol,copy,pulse);layer.append(panel);
}
function flow(p:FlowState['phase'],text='',level=0,elapsed=0):FlowState{
  return {phase:p,text,level,elapsed,connected:true,ready:true,captureId:1,owner:'hotkey',hotkey:'Ctrl+Space',hosted:true,error:p==='error'?'Transcription is unavailable. Try again.':''};
}
function play(id:string,app:string){
  const scene=scenes.find(item=>item.id===id);if(!scene)return;clearTimers();overlay('');lastScene=id;source=app||scene.sources?.[0]||'';playing=true;phase=0;document.documentElement.dataset.scene=id;
  ui('forceCollapse');ui('avoidance',false);ui('visibility',true);reset();
  const at=Date.now();const expires=at+60000;const serial=generation;
  const morph=(kind:NonNullable<AppState['morph']>['kind'],data:Partial<NonNullable<AppState['morph']>>)=>publish({morph:{id:serial,kind,expires,...data}});
  const talk=(part:FlowState['phase'])=>{phase++;publish({flow:flow(part,part==='complete'?'Send the updated notes after the meeting.':'')});};
  const start=()=>{switch(id){
    case 'music':publish({media:{...sampleTrack,updatedAt:at}});morph('music',{title:sampleTrack.title,detail:sampleTrack.artist,artwork});startMeter();settle(2000,()=>publish({morph:null}));break;
    case 'call':publish({privacy:{camera:false,microphone:true}});startMeter(true);break;
    case 'ring':if(refined)publish({notification:{id:'call-sample',app:source,title:'Incoming call from Maya Chen',body:'',createdAt:at,expires,icon:null}});else overlay(id);break;
    case 'usb':if(refined)morph('usb',{title:'Portable SSD'});else overlay(id);break;
    case 'edge':overlay('edge');break;
    case 'message':case 'toast':publish({notification:{id:'sample',app:id==='toast'?'Calendar':source,title:id==='toast'?'Design review':'Maya Chen',body:id==='toast'?'Starts in 10 minutes':'I just sent over the new sketches.',createdAt:at,expires:Date.now()+5000,icon:null}});settle(5000,()=>publish({notification:null}));break;
    case 'bt-on':case 'bt-off':morph('device',{title:'Studio headphones',detail:id==='bt-on'?'Connected':'Disconnected',connected:id==='bt-on',battery:id==='bt-on'?76:null});settle(4500,()=>publish({morph:null}));break;
    case 'charging':case 'battery':case 'low':morph(id==='low'?'batteryCritical':'power',{title:id==='charging'?'Charging':id==='low'?'Battery low':'On battery',value:id==='low'?10:72,charging:id==='charging'});settle(id==='low'?6000:3500,()=>publish({morph:null}));break;
    case 'flow':case 'error':case 'cancel':{const begin=performance.now();const words='Send the updated notes after the meeting.'.split(' ');
      publish({flow:flow('listening')});tick=window.setInterval(()=>{if(phase)return;const t=(performance.now()-begin)/1000;
        publish({flow:flow('listening',words.slice(0,Math.max(0,Math.floor(t*1.5))).join(' '),voice(t),Math.floor(t))});},70);
      if(id==='cancel')later(2300,()=>talk('cancelled'));else{later(id==='flow'?4850:2000,()=>talk('processing'));later(id==='flow'?6200:2900,()=>talk(id==='error'?'error':'complete'));}break;}
    case 'volume':case 'mute':case 'brightness':{const change=(value:number)=>publish({hud:{kind:id==='brightness'?'brightness':'volume',label:id==='brightness'?'Display brightness':'Studio headphones',value,muted:id==='mute',expires:Date.now()+1800}});change(id==='mute'?0:28);if(id!=='mute'){[43,57,72].forEach((v,i)=>later(420+i*330,()=>change(v)));}break;}
    case 'shell':ui('expand');later(2850,()=>ui('forceCollapse'));later(4250,()=>ui('avoidance',true));later(5550,()=>ui('avoidance',false));break;
    case 'privacy':publish({privacy:{camera:true,microphone:false}});break;
    case 'timer':publish({timer:{...state.timer,running:true,remaining:2}});later(1000,()=>publish({timer:{...state.timer,remaining:1}}));later(2000,()=>{publish({timer:{...state.timer,running:false,remaining:0}});morph('timerDone',{title:'Focus complete',detail:'Time for a short break'});});break;
    case 'download':publish({downloads:{enabled:true,error:null,items:[{id:'demo',name:'Studio notes.pdf',source:'Browser',status:'active',path:'',received:30,total:100,startedAt:at,modifiedAt:at}]}});later(1600,()=>{publish({downloads:undefined});morph('downloadDone',{title:'Download complete',detail:'Studio notes.pdf'});});break;
    case 'record':publish({recording:{status:'recording',startedAt:at,bytes:0,file:'',error:''}});break;
    case 'request':publish({agentRequestPeek:{id:'sample'+serial,expires},agents:{observing:true,error:'',sessions:[],providers:{},requests:[{id:'sample'+serial,sessionId:'a',provider:'claude',kind:'question',tool:'',detail:'',expires,alwaysLabel:null,questions:[{id:'0',header:'Motion',question:'Which easing should the notch use?',multiSelect:false,options:[{label:'Soft spring',description:''},{label:'Ease out',description:''}]}]}]}});break;
    case 'done':publish({agentCompletion:{id:'a',provider:'codex',sessionId:'a',cwd:'',title:'Clipboard update',model:'',status:'complete',step:'',summary:'Pinned items now survive the weekly cleanup.',updatedAt:at,connection:'gatedspace',steps:[],tokens:null,limits:null,expires:Date.now()+5000}});break;
    case 'pocket':{ui('expand');const dt=new DataTransfer();dt.items.add(new File(['sample'],'Studio notes.txt',{type:'text/plain'}));
      const drag=(type:string)=>document.querySelector('.yh')?.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt}));later(1000,()=>drag('dragenter'));later(2350,()=>drag('drop'));break;}
  }};
  later(320,start);settle(scene.seconds*1000,end);
  notify('started',{id,seconds:scene.seconds});
}
async function boot(){
  const bridge:NotchBridge={getState:async()=>state,subscribe(fn){updates.add(fn);return()=>updates.delete(fn);},onUi(fn){events.add(fn);return()=>events.delete(fn);},subscribeLevels(fn){audio.add(fn);return()=>audio.delete(fn);},
    async addDroppedFiles(){publish({shelf:[{id:'sample',name:'Studio notes.txt',path:'',size:6,kind:'file'}]});return{ok:true};},
    async command(name,args){
      if(name==='agents.dismiss'&&lastScene==='request'&&state.agentRequestPeek){
        after.splice(0).forEach(cancel=>cancel());delete document.documentElement.dataset.leaving;
        publish({agentRequestPeek:null});return {ok:true};
      }
      if(name==='agents.respond'){
        const answer=args as {id:string;choice:string;answersById?:Record<string,string>};
        const request=state.agents?.requests.find(q=>q.id===answer?.id);
        if(!request||request.expires<=Date.now()||answer.choice!=='answer'||!answer.answersById?.['0']?.trim())return {ok:false,error:'This sample question is no longer pending.'};
        publish({agents:{...state.agents!,requests:[]},agentRequestPeek:null});return {ok:true};
      }
      if(['notifications.dismiss','morph.dismiss','agents.dismiss','flow.cancel','window.collapse'].includes(name))end();
      if(name==='flow.stop'){phase++;publish({flow:flow('processing')});later(650,()=>publish({flow:flow('complete','Send the updated notes after the meeting.')}));}
      if(name==='media.playPause'&&state.media){publish({media:{...state.media,playing:!state.media.playing}});}
      return {ok:true};
    }};
  window.notch=bridge;
  const {emptyState}=await import('../src/bridge');
  resetState=()=>{const data=emptyState();data.settings={...data.settings,sensory:glow,theme,scale,themeClosed:theme!=='none',hover:false,performance:'balanced'};return data;};
  state=resetState();
  shell=await import('./preview-shell');
  shell.renderShell(refined);
  window.addEventListener('message',event=>{if(event.source!==parent||event.data?.studio!=='yuta-control')return;
    const msg=event.data;if((msg.type==='play'||msg.type==='fit')&&Number.isFinite(msg.scale))scale=Math.max(.25,Math.min(1,msg.scale));
    if(msg.type==='fit')publish({settings:{...state.settings,scale}});
    if(msg.type==='play'){
      refined=msg.design!=='original';shell.renderShell(refined);
      play(msg.id,msg.source);
    }
    if(msg.type==='stop')end();
    if(msg.type==='settings'){glow=msg.glow!==false;document.documentElement.dataset.sensory=String(glow);theme=typeof msg.theme==='string'?msg.theme:'none';publish({settings:{...state.settings,sensory:glow,theme,themeClosed:theme!=='none'}});}
  });
  notify('ready');
}
void boot();
