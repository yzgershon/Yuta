import {TabRail} from './tab-rail';
import {darchClock} from './darch-clock';
import {MirrorSurface} from './mirror-surface';
import {mirrorNotchSize} from './mirror-geometry';
import {ToolsMenu,widgetForPanel} from './tools-menu';
import {connectAudioStream} from './live-audio';
import {CompactSpectrum} from './spectrum';
import {CompactMedia} from './compact';
import {Rim} from './rim';
import {SensoryHalo} from './sensory';
import {DarchPanel,DarchHost} from './darch';
import {AgentBadge,AgentPreview,AgentCompletion,type AgentRequest} from './agents';
import {AgentAnswer} from './agent-answer';
import {MorphSurface,ClosedIndicator,PrivacyDots} from './activity';
import React,{useEffect,useLayoutEffect,useRef,useState,useCallback} from 'react';
import {AnimatePresence,motion,usePresence,useReducedMotion,type Transition} from 'framer-motion';
import type {AppState,Command,Tab} from './contract';
import {refinedFrame} from './notch-motion';
import {incomingCaller} from './incoming-call';
import {bridge,emptyState,isPreview,act} from './bridge';
import {I,IconButton,ClockTime,BatteryRing} from './components';
import {WeatherGlyph,displayTemperature} from './weather-format';
import {Panel} from './panels';
import {ListeningRoom} from './media/ListeningRoom';
import {Settings,tabNames} from './settings';
import {BackgroundEffect} from './effects';
import {FlowSurface} from './flow';
import {DetachedWidget} from './widgets';
import {EdgeLight,PrivacyCloak} from './screen-overlays';
import {NotificationSurface} from './notifications';
import {SystemHud,BarSurface} from './shell';
const dimensions:Record<Tab,[number,number]>={notifications:[640,336],darch:[760,366],home:[640,330],media:[620,290],controls:[620,240],bluetooth:[620,260],clipboard:[640,360],focus:[620,340],weather:[620,300],teleprompter:[620,300],capture:[620,250],stats:[620,294],shelf:[640,340],mixer:[640,360],agents:[680,420],stopwatch:[620,250]};
function Clock({state,now}:{state:AppState;now:Date}){const s=state.settings;const time=now.toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit',hour12:s.clockFormat==='12'}).split(' ');return <div className="closed-clock" style={{fontSize:s.clockSize==='small'?13:s.clockSize==='large'?16:14.5,fontWeight:s.clockWeight}}>{s.clockDate!=='off'&&<span className="closed-date">{s.clockDate==='day'?now.toLocaleDateString([],{weekday:'short'}):s.clockDate==='both'?now.toLocaleDateString([],{weekday:'short',day:'numeric'}):now.toLocaleDateString([],{month:'short',day:'numeric'})}</span>}<b>{time[0]}</b>{time[1]&&<small>{time[1]}</small>}</div>;}
// Keep the outgoing panel painted during the first part of the shrink. It
// immediately leaves the focus order, hit testing and accessibility tree.
// Overlays, private surfaces and reduced-motion layouts skip this hold.
function PanelLayer({width,height,animate,children}:React.PropsWithChildren<{width:number;height:number;animate:boolean}>){
 const [present,remove]=usePresence();
 const panel=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
  if(panel.current)panel.current.inert=!present;
  if(present)return;
  // transitionend can be suppressed if the compositor is suspended mid-fade.
  const fallback=setTimeout(()=>remove?.(),155);
  return ()=>clearTimeout(fallback);
 },[present,remove]);
 return <div ref={panel} className={'expanded-content panel-layer'+(animate?' panel-fade':'')}
  style={{width,height}} aria-hidden={present?undefined:true}
  onTransitionEnd={e=>{if(!present&&e.target===e.currentTarget&&e.propertyName==='opacity')remove?.();}}>
  {children}
 </div>;
}

export function App({refined=true}:{refined?:boolean}={}){
 const [state,setState]=useState<AppState>(emptyState);const [tab,setTab]=useState<Tab>('home');const [open,setOpen]=useState(isPreview);const [manualSlim,setSlim]=useState(false);const [avoiding,setAvoiding]=useState(false);const slim=manualSlim||avoiding&&!open;const [notice,setNotice]=useState('');const [now,setNow]=useState(new Date());const [idle,setIdle]=useState(false);const [previewSettings,setPreviewSettings]=useState(false);const [previewFullscreen,setPreviewFullscreen]=useState(false);const [viewportWidth,setViewportWidth]=useState(window.innerWidth);const [viewportHeight,setViewportHeight]=useState(window.innerHeight);const [visible,setVisible]=useState(true);
 const [mirrorOpen,setMirrorOpen]=useState(false);
 const [wirelessSetup,setWirelessSetup]=useState(false);
 const darchSeconds=darchClock(state.darch,now.getTime());
 const timerSeconds=darchSeconds??(state.timer.running?state.timer.remaining:null);
 const compactVoice=!!state.privacy?.microphone,compactMedia=timerSeconds===null&&(compactVoice||!!state.media?.playing);
 const flowActive=!!state.flow&&['listening','processing','complete','cancelled','error'].includes(state.flow.phase);
 const [answering,setAnswering]=useState<AgentRequest|null>(null);
 const [answerHeight,setAnswerHeight]=useState(186);
 const [agentSelection,setAgentSelection]=useState<{sessionId:string;requestId?:string}>();
 const agentRequest=state.agents?.requests.find(r=>r.expires>now.getTime()&&(state.agentRequestPeek===undefined||state.agentRequestPeek?.id===r.id));
 const currentAnswer=answering&&state.agents?.requests.find(r=>r.id===answering.id&&r.expires>now.getTime());
 const agentDone=state.agentCompletion&&state.agentCompletion.expires>now.getTime()?state.agentCompletion:null;
 const [requestPreviewUntil,setRequestPreviewUntil]=useState(0);
 useEffect(()=>{setRequestPreviewUntil(agentRequest?Date.now()+5000:0);},[agentRequest?.id]);
 const requestExpires=state.agentRequestPeek?.expires??requestPreviewUntil;
 const requestPeeking=!!agentRequest&&requestExpires>now.getTime();
 const hudActive=!!state.hud&&state.hud.expires>now.getTime()&&!open&&!flowActive;
 const agentActive=visible&&state.notificationAccess?.previewAllowed!==false&&!open&&!flowActive&&!hudActive&&!!(answering||requestPeeking||agentDone);
 const notificationActive=!open&&!flowActive&&!agentActive&&!hudActive&&!!state.notification&&state.notification.expires>now.getTime();
 const morphActive=!notificationActive&&!open&&!flowActive&&!agentActive&&!hudActive&&!!state.morph&&state.morph.expires>now.getTime();
 const displayOpen=open&&!flowActive&&!agentActive&&!hudActive&&!notificationActive&&!morphActive&&!agentActive;
 const flattened=slim&&!displayOpen&&!flowActive&&!agentActive&&!hudActive&&!notificationActive&&!morphActive;
 const nativeDialog=useRef(false);const darchDialog=useRef(false);const [darchMounted,setDarchMounted]=useState(false);useEffect(()=>{if(tab==='darch')setDarchMounted(true);},[tab]);
 const hoverTimer=useRef<ReturnType<typeof setTimeout>>();const hoverPoint=useRef({x:0,y:0});
 const wheelHudAt=useRef(0);
 const islandRef=useRef<HTMLDivElement>(null);const closeTimer=useRef<ReturnType<typeof setTimeout>>();const idleTimer=useRef<ReturnType<typeof setTimeout>>();const reduced=useReducedMotion();const route=location.hash;const settingsRoute=route==='#settings'||previewSettings;const fullscreen=route==='#fullscreen'||previewFullscreen;
 const run=useCallback(async(name:Command,args?:unknown)=>{try{return await act(name,args);}catch(e){
   // Wireless setup keeps recoverable errors beside the address and pairing fields.
   if(name!=='mirror.pair'&&name!=='mirror.connect')setNotice((e as Error).message);
   throw e;
 }},[]);
 // Only the primary surface grants preview time. Waiting for an open menu or a
 // higher-priority transient must not consume the notification offscreen.
 const notificationSurfaceAvailable=!open&&!flowActive&&!agentActive&&!hudActive&&!settingsRoute&&!fullscreen;
 const agentSurfaceAvailable=!open&&!flowActive&&!hudActive&&!settingsRoute&&!fullscreen;
 useEffect(()=>{if(!isPreview&&!location.hash)void bridge.command('ui.notificationAvailability',{available:notificationSurfaceAvailable,agentAvailable:agentSurfaceAvailable,agentEditor:answering?.id});},[notificationSurfaceAvailable,agentSurfaceAvailable,answering?.id]);
 // Button handlers may intentionally discard promises. Display their errors here without console noise.
 useEffect(()=>{const reject=(event:PromiseRejectionEvent)=>{event.preventDefault();setNotice(event.reason?.message||'The action could not be completed');};window.addEventListener('unhandledrejection',reject);return()=>window.removeEventListener('unhandledrejection',reject);},[]);
 const mirrorInUse=mirrorOpen&&(wirelessSetup||state.mirror?.phase==='starting'||state.mirror?.phase==='live'||['discovering','connecting','choosing'].includes(state.mirror?.wireless?.phase||''));
 useEffect(()=>{if(mirrorInUse)clearTimeout(closeTimer.current);},[mirrorInUse]);
 const collapse=useCallback(()=>{if(nativeDialog.current||darchDialog.current&&tab==='darch'&&!mirrorOpen||state.settings.keepOpen||['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName||''))return;setOpen(false);},[state.settings.keepOpen,tab,mirrorOpen]);
 useEffect(()=>{void bridge.getState().then(initial=>{setState(initial);if(initial.settings.lastTab&&initial.settings.tabOrder.includes(initial.settings.activeTab)&&!initial.settings.hiddenTabs.includes(initial.settings.activeTab))setTab(initial.settings.activeTab);});return bridge.subscribe(setState);},[]);
 useEffect(()=>bridge.onUi(e=>{if(e.type==='expand'&&!flowActive&&!(e.value==='hover'&&(agentActive||hudActive||notificationActive||morphActive))){if(!state.settings.lastTab){setMirrorOpen(false);setTab('home');}clearTimeout(closeTimer.current);setAnswering(null);setOpen(true);setSlim(false);setIdle(false);}if(e.type==='openMirror'){clearTimeout(closeTimer.current);setMirrorOpen(true);setOpen(true);setSlim(false);}if(e.type==='mirrorDetached'){setMirrorOpen(false);setOpen(false);}if(e.type==='nativeDialog')nativeDialog.current=e.value===true;if(e.type==='selectTab'&&typeof e.value==='string'){clearTimeout(closeTimer.current);setMirrorOpen(false);setTab(e.value as Tab);setOpen(true);setSlim(false);setIdle(false);}if(e.type==='avoidance')setAvoiding(e.value===true);if(e.type==='visibility')setVisible(e.value!==false);if(e.type==='forceCollapse'){setAnswering(null);setOpen(false);}if(e.type==='collapse'&&!flowActive&&!(e.value==='pointer'&&mirrorInUse))collapse();if(e.type==='settings')setPreviewSettings(true);if(e.type==='closeSettings')setPreviewSettings(false);if(e.type==='fullscreen')setPreviewFullscreen(v=>!v);}),[collapse,mirrorInUse,state.settings.lastTab,flowActive,agentActive,hudActive,notificationActive,morphActive]);
 // Edge avoidance and visibility are native state. Their first change may
 // precede this document's listener, including after a renderer reload.
 useEffect(()=>{if(!isPreview&&!location.hash)void bridge.command('ui.syncVisibility');},[]);
 useEffect(()=>{const i=setInterval(()=>setNow(new Date()),1000);return()=>clearInterval(i);},[]);
 useEffect(()=>{const resize=()=>{setViewportWidth(window.innerWidth);setViewportHeight(window.innerHeight);};window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize);},[]);
 useEffect(()=>{if(!notice)return;const i=setTimeout(()=>setNotice(''),4500);return()=>clearTimeout(i);},[notice]);
 useEffect(()=>{clearTimeout(idleTimer.current);setIdle(false);if(!open&&!state.media?.playing&&!state.timer.running)idleTimer.current=setTimeout(()=>setIdle(true),15000);return()=>clearTimeout(idleTimer.current);},[open,state.media?.playing,state.timer.running]);
 const tabs=state.settings.tabOrder.filter(t=>t!=='shelf'&&!state.settings.hiddenTabs.includes(t));
 useEffect(()=>{if(tab!=='shelf'&&!state.settings.tabOrder.includes(tab))setTab('home');},[state.settings.tabOrder.join(','),tab]);
 const previousHidden=useRef(state.settings.hiddenTabs);
 useEffect(()=>{
  if(state.settings.hiddenTabs.includes(tab)&&!previousHidden.current.includes(tab))setTab('home');
  previousHidden.current=state.settings.hiddenTabs;
 },[state.settings.hiddenTabs,tab]);
 const widget=widgetForPanel(mirrorOpen?'mirror':tab);
 const select=(t:Tab)=>{setMirrorOpen(false);setTab(t);setOpen(true);setSlim(false);void run('settings.update',{activeTab:t});};
 const audioWanted=!['#privacy','#edge-light'].includes(route)&&!settingsRoute&&visible&&(!slim||displayOpen||morphActive)&&!flowActive&&(['#widget/now','#widget/media','#widget/lyrics','#widget/teleprompter'].includes(route)||fullscreen||!open&&!!state.media?.playing&&(state.settings.musicVisualizer||state.settings.sensory!==false)||!!state.privacy?.microphone||open&&!mirrorOpen&&(['media','teleprompter'].includes(tab)||tab==='home'&&!!state.media?.playing&&(state.settings.musicVisualizer||state.settings.sensory!==false))||(displayOpen||state.settings.themeClosed===true)&&state.settings.theme!=='none'&&!!state.media?.playing);
 useEffect(()=>{void bridge.command('ui.audioInterest',{value:audioWanted});if(!audioWanted)return;const unsubscribe=connectAudioStream();return()=>{unsubscribe?.();void bridge.command('ui.audioInterest',{value:false});};},[audioWanted]);
 const s=state.settings;const side=['left','right'].includes(s.position);const bar=s.shape==='bar';
 const sideHeights:Partial<Record<Tab,number>>={notifications:520,home:560,media:560,focus:600,agents:620,clipboard:560,weather:392,shelf:620,teleprompter:460,capture:470,stats:518};
 const mirrorSize=mirrorOpen?mirrorNotchSize(state.mirror,{
  side,
  setupOpen:wirelessSetup,
  maxHeight:Math.min(side?520:408,viewportHeight/s.scale-16)
 }):null;
 const weatherWidth=tab==='weather'&&!side&&displayOpen?Math.max(280,Math.min(dimensions.weather[0],(viewportWidth-(isPreview?36:28))/s.scale)):undefined;
 const width=mirrorSize?.width??weatherWidth??(side?400:dimensions[tab][0]);
 const scale=Math.min(s.scale,(viewportWidth-(isPreview?36:28))/(side&&bar&&displayOpen?width+Math.max(120,s.barThickness):width));
 const height=Math.min(mirrorSize?.height??(side?(sideHeights[tab]||480):weatherWidth&&weatherWidth<540?386:dimensions[tab][1]),viewportHeight/scale-16);
 const material=state.performanceProfile==='saver'?'#08080a':s.material==='solid'?s.expandedColor:s.material==='glass'?(mirrorOpen&&displayOpen?'#171820':'rgba(22,23,31,.947)'):'rgba(9,9,11,.985)';
 // Keep user-triggered movement brief in Saver. A settled tween does no idle work.
 let shellTransition: Transition = {type:'spring', stiffness:300, damping:28, mass:.75, restDelta:.001};
 const easeOut: [number, number, number, number] = [.22, 1, .36, 1];
 if (reduced || (morphActive && s.morphAnimation === 'off')) {
   shellTransition = {duration:0};
 } else if (morphActive) {
   const duration = s.morphSpeed === 'fast' ? .18 : s.morphSpeed === 'slow' ? .42 : .28;
   shellTransition = {type:'tween', duration, ease:easeOut};
 } else if ((state.performanceProfile || s.performance) === 'saver') {
   shellTransition = {type:'tween', duration:displayOpen ? .32 : .24, ease:easeOut};
 } else if (flattened) {
   shellTransition = {type:'tween', duration:.2, ease:easeOut};
 }
 const radius=flattened?14:s.shape==='pill'?(displayOpen||flowActive||hudActive||notificationActive||morphActive||agentActive?28:100):s.corner==='rounded'?(displayOpen||flowActive||hudActive||notificationActive||morphActive||agentActive?38:20):(displayOpen||flowActive||hudActive||notificationActive||morphActive||agentActive?18:8);
 const baseWidth=compactMedia?Math.max(280,s.notchLength||0):Math.max(s.notchLength||0,timerSeconds!==null?200:s.clockFormat==='12'?195:170)+(s.clockDate==='both'?44:s.clockDate==='date'?16:0)+(s.clockSize==='large'?8:0)+(s.closedIndicator==='task'?110:s.closedIndicator==='cpu'||s.closedIndicator==='memory'?25:0)+(s.shelfCount!==false&&state.shelf.length?32:0)+(state.downloads?.items.some(d=>d.status==='active')?28:0)+(s.batteryPercent?64:0)+(state.recording?.status==='recording'?62:0)+(state.media?.playing&&s.musicVisualizer?30:0);
 const foldedWidth=refined&&!side&&!bar?Math.min(baseWidth,138):baseWidth;
 const canShrink=idle&&!s.notchLength&&s.notchThickness===40;
 const barW=side?Math.max(120,s.barThickness):Math.min(viewportWidth/scale,Math.max(420,viewportWidth/scale*s.barLength/100));
 const barH=side?Math.min(viewportHeight/scale,Math.max(240,viewportHeight/scale*s.barLength/100)):Math.min(120,s.barThickness);
 const morphWidth=side?(state.morph?.kind==='music'?160:150):state.morph?.kind==='music'?374:state.morph?.kind==='power'?300:state.morph?.kind==='downloadDone'?400:state.morph?.kind==='batteryCritical'?340:320;
 const morphHeight=side?(state.morph?.kind==='music'?250:170):state.morph?.kind==='music'?126:state.morph?.kind==='power'?52:60;
 const baselineW=agentActive?(side?350:requestPeeking?420:580):notificationActive?(side?180:420):morphActive?morphWidth:flowActive?356:hudActive?(side?180:300):slim?(side?8:foldedWidth):bar?(side?barW+(displayOpen?width:0):Math.max(barW,displayOpen?width:0)):displayOpen?width:side?(s.shape==='pill'?44:42):baseWidth;
 const baselineH=agentActive?(side?150:requestPeeking?76:110):notificationActive?(side?150:72):morphActive?morphHeight:flowActive?132:hudActive?(side?100:54):slim?(side?120:4):bar?(side?Math.max(barH,displayOpen?height:0):barH+(displayOpen?height:0)):displayOpen?height:side?(canShrink?130:Math.max(180,s.notchLength)):s.shape==='pill'?(compactMedia?Math.max(40,s.notchThickness+4):canShrink?36:s.notchThickness+4):(compactMedia?Math.max(36,s.notchThickness):canShrink?28:s.notchThickness);
 const caller=notificationActive&&state.notification?incomingCaller(state.notification):null;
 const surface=agentActive?(answering?'agent-answer':requestPeeking?'request':'done'):notificationActive?(caller?'ring':'notification'):morphActive?state.morph!.kind:flowActive?'flow-'+state.flow!.phase:hudActive?'hud':flattened?'flat':displayOpen?'open':compactVoice?'voice':compactMedia?'track':'rest';
 const baseFrame={width:baselineW,height:baselineH,transition:shellTransition};
 const shaped=refined&&!side&&!bar?refinedFrame(baseFrame,surface):baseFrame;
 const compactSized=(surface==='track'||surface==='voice')&&refined&&!side&&!bar;
 const composingNotice=notificationActive&&!!state.notification?.composing;
 const briefNotification=notificationActive&&!caller&&!composingNotice&&(!state.notification?.body||!!state.notification?.code);
 const actualW=notificationActive&&!caller?Math.min(composingNotice?458:side?285:briefNotification?374:shaped.width,viewportWidth/scale-20):agentActive&&answering?Math.min(side?350:414,viewportWidth/scale-20):compactSized?Math.max(shaped.width,s.notchLength||0):shaped.width;
 const actualH=composingNotice?Math.min(state.notification?.chooseChat?244:209,viewportHeight/scale-16):notificationActive&&!caller?(briefNotification?72:side?138:bar?102:shaped.height):agentActive&&answering?Math.min(answerHeight,284,viewportHeight/scale-16):compactSized?Math.max(shaped.height,s.notchThickness):shaped.height;
 const customTiming=reduced||morphActive&&(s.morphAnimation==='off'||s.morphSpeed!=='normal')||(state.performanceProfile||s.performance)==='saver';
 const transition=customTiming?shellTransition:shaped.transition;
 const scene=surface==='power'?(state.morph?.charging?'charging':'battery'):surface==='batteryCritical'?'low':surface==='device'?(state.morph?.connected?'bt-on':'bt-off'):surface;
 useLayoutEffect(()=>{
  const data=document.documentElement.dataset;
  data.design=refined?'refined':'original';
  data.dock=side?'side':s.shape;
  data.scene=scene;data.sensory=String(s.sensory!==false);
  data.motionOff=String(!!reduced||!!morphActive&&s.morphAnimation==='off');
 },[refined,side,s.shape,scene,s.sensory,reduced,morphActive,s.morphAnimation]);
 const expires=notificationActive?state.notification?.expires:morphActive?state.morph?.expires:hudActive?state.hud?.expires:agentActive&&!answering?(requestPeeking?requestExpires:agentDone?.expires):undefined;
 // End a short notice on its own deadline, even between clock ticks. This
 // also returns the pointer target to the thin strip as the preview closes.
 useEffect(()=>{
  if(!expires)return;
  const delay=expires-Date.now();
  if(delay>2147483000)return;
  const timer=setTimeout(()=>setNow(new Date()),Math.max(0,delay)+8);
  return()=>clearTimeout(timer);
 },[expires]);
 useEffect(()=>{
  if(!refined||reduced||!expires||location.hash||morphActive&&s.morphAnimation==='off')return;
  const element=islandRef.current;if(!element)return;
  const timer=setTimeout(()=>element.dataset.leaving='true',Math.max(0,expires-Date.now()-140));
  return ()=>{clearTimeout(timer);delete element.dataset.leaving;};
 },[refined,reduced,surface,expires,morphActive,s.morphAnimation]);
 const clampedAnchor=side?Math.max(actualH*scale/2,Math.min(viewportHeight-actualH*scale/2,state.layout?.anchor??viewportHeight/2)):Math.max(actualW*scale/2,Math.min(viewportWidth-actualW*scale/2,state.layout?.anchor??viewportWidth/2));
 const gap=!flattened&&s.shape==='pill'?s.pillGap:0;
 const positionStyle:React.CSSProperties=side?{top:clampedAnchor,left:s.position==='left'?gap:'auto',right:s.position==='right'?gap:'auto',transform:`translateY(-50%) scale(${scale})`,transformOrigin:s.position==='left'?'left center':'right center'}:{top:gap,left:clampedAnchor,transform:`translateX(-50%) scale(${scale})`,transformOrigin:'top center'};
 // CSS zoom lets Chromium rasterize the embedded document and its scrolling
 // layers at the final density. A transform scales their already-painted pixels.
 const darchVisible=displayOpen&&!mirrorOpen&&tab==='darch';
 if(darchVisible){
  positionStyle.zoom=scale;
  if(side){
   positionStyle.top=clampedAnchor/scale;
   positionStyle[s.position==='left'?'left':'right']=gap/scale;
   positionStyle.transform='translateY(-50%)';
  }else{
   positionStyle.left=clampedAnchor/scale;
   positionStyle.top=gap/scale;
   positionStyle.transform='translateX(-50%)';
  }
 }
 const corners=s.shape==='pill'?{borderTopLeftRadius:radius,borderTopRightRadius:radius,borderBottomLeftRadius:radius,borderBottomRightRadius:radius}:side?{borderTopLeftRadius:s.position==='left'?0:radius,borderBottomLeftRadius:s.position==='left'?0:radius,borderTopRightRadius:s.position==='right'?0:radius,borderBottomRightRadius:s.position==='right'?0:radius}:{borderTopLeftRadius:0,borderTopRightRadius:0,borderBottomLeftRadius:radius,borderBottomRightRadius:radius};

 const mode=displayOpen?'expanded':flattened?'flattened':flowActive||agentActive||hudActive||notificationActive||morphActive?'preview':'closed';
 // Keep a presence boundary across close only when there is an actual fade.
 // A synchronous remove from a child's layout effect can run before the
 // boundary registers its exit, leaving a stale header until the next tick.
 const fadePanel=refined&&!side&&!bar&&!reduced&&!mirrorOpen&&!['darch','capture','notifications','agents','clipboard','teleprompter'].includes(tab);
 const stripWidth=(side?8:foldedWidth)*scale,stripHeight=(side?120:4)*scale;
 const axis=side?viewportHeight:viewportWidth,span=side?stripHeight:stripWidth;
 const stripStart=Math.max(0,Math.min(axis-span,(state.layout?.anchor??axis/2)-span/2));
 const stripX=side?(s.position==='left'?0:viewportWidth-stripWidth):stripStart;
 const stripY=side?stripStart:0;
 // A closing panel is decorative outside its final compact target. Report the
 // same clipped hit area to Windows immediately, before the size tween finishes.
 const compactBounds=(r:DOMRect)=>{
  if(mode!=='closed'||side||bar)return r;
  const w=Math.min(r.width,actualW*scale),h=Math.min(r.height,actualH*scale);
  return {x:r.x+(r.width-w)/2,y:r.y,width:w,height:h};
 };
 const acceptsPointer=(e:{clientX:number;clientY:number})=>{
  if(flattened)return e.clientX>=stripX&&e.clientX<stripX+stripWidth&&e.clientY>=stripY&&e.clientY<stripY+stripHeight;
  if(mode!=='closed'||side||bar||!islandRef.current)return true;
  const hit=compactBounds(islandRef.current.getBoundingClientRect()),ear=s.shape==='notch'?(refined?23:14)*scale:0;
  return e.clientX>=hit.x-ear&&e.clientX<hit.x+hit.width+ear&&e.clientY>=hit.y&&e.clientY<hit.y+hit.height;
 };

 useLayoutEffect(()=>{
  const element=islandRef.current;
  if(settingsRoute||fullscreen||!element)return;
  let previous='';
  const report=()=>{
   const r=compactBounds(element.getBoundingClientRect());
   const key=[mode,r.x,r.y,r.width,r.height,stripX,stripY,stripWidth,stripHeight].join(',');
   if(key===previous)return;
   previous=key;
   const shoulder=s.shape==='notch'&&!side&&!flattened?(refined?23:14)*scale:0;
   void bridge.command('ui.bounds',{
    x:r.x-shoulder,y:r.y,width:r.width+2*shoulder,height:r.height,mode,
    edgeRect:{x:stripX,y:stripY,width:stripWidth,height:stripHeight},
    hoverOpen:mode==='closed'||mode==='flattened'
   });
  };
  const observer=new ResizeObserver(report);
  observer.observe(element);
  report();
  const interval=setInterval(report,500);
  return()=>{observer.disconnect();clearInterval(interval);};
 },[mode,scale,side,s.shape,refined,flattened,stripX,stripY,stripWidth,stripHeight,settingsRoute,fullscreen,actualW,actualH]);
 const style={'--track-inner':`${Math.max(0,actualW-30)}px`,'--bar-width':`${barW}px`,'--bar-height':`${barH}px`,'--accent':s.accent,'--material':displayOpen?material:flowActive||hudActive||notificationActive||morphActive||agentActive?'#0c0d12':s.restingColor,'--card-bg':s.cardTone==='light'?'rgba(255,255,255,.055)':s.cardTone==='darker'?'rgba(0,0,0,.62)':'rgba(0,0,0,.38)','--card-hover':s.cardTone==='light'?'rgba(255,255,255,.09)':'rgba(255,255,255,.08)','--card-ring':s.cardTone==='light'?'transparent':'rgba(255,255,255,.06)'} as React.CSSProperties;
 function openAgents(target?:{sessionId:string;requestId?:string}){
   setAgentSelection(target);setAnswering(null);setRequestPreviewUntil(0);
   if(target)void run('agents.dismiss',{id:target.requestId??target.sessionId});
   select('agents');
 }
 const rimVisible=refined&&s.sensory!==false&&!side&&s.shape==='notch'&&visible&&!flattened&&
  (displayOpen?(!mirrorOpen&&['home','media'].includes(tab)&&!!state.media?.playing):scene!=='rest');
 const settingsButton=()=>{if(isPreview)setPreviewSettings(true);else void run('window.settings');};
 if(route.startsWith('#widget/'))return <div style={style}><DetachedWidget initialView={route.slice(8)} state={state} run={run}/>{notice&&<div className="toast" role="status">{notice}</div>}</div>;
 if(route==='#edge-light')return <EdgeLight state={state}/>;
 if(route==='#privacy')return <PrivacyCloak run={run}/>;
 if(settingsRoute)return <div className="settings-page" style={style}><Settings state={state} run={run} close={()=>{if(isPreview)setPreviewSettings(false);else void run('window.closeSettings');}}/>{notice&&<div className="toast">{notice}</div>}</div>;
 if(fullscreen)return <><ListeningRoom state={state} run={run} fullscreen/>{notice&&<div className="toast">{notice}</div>}</>;
 return <div className={`stage ${isPreview?'preview':''}`} style={style}>
 {isPreview&&<div className="preview-tools"><span>LAYOUT PREVIEW · Windows features run in the desktop app</span><button onClick={()=>setOpen(!open)}>{open?'Collapse':'Expand'}</button><button onClick={settingsButton}>Settings</button></div>}
 {rimVisible&&<Rim state={state} scene={scene} active={displayOpen} island={islandRef} scale={scale} reduced={!!reduced||morphActive&&s.morphAnimation==='off'} expires={expires}/>}
 <div className={`island-position shape-${s.shape} ${side?'side-layout':''} ${bar?'bar-composition':''} edge-${s.position}`} style={positionStyle}>
 <motion.div ref={islandRef} className={`island ${darchVisible?'darch-visible':''} ${displayOpen||flowActive||hudActive||notificationActive||morphActive||agentActive?'is-open':'is-closed'} ${flattened?'slim':''} ${s.shape==='notch'&&!side?'shoulders':''} glow-${s.edgeGlow} theme-${s.theme} performance-${state.performanceProfile||s.performance}`} initial={false} animate={{width:actualW,height:actualH,...corners,opacity:visible||flowActive?1:0,x:!visible&&!flowActive&&side?(s.position==='left'?-70:70):0,y:!visible&&!flowActive&&!side?-70:0}} transition={reduced?{duration:0}:transition} style={{pointerEvents:visible||flowActive?'auto':'none'}}
 onDragEnterCapture={e=>{if((open&&tab==='shelf'&&!mirrorOpen)||!acceptsPointer(e)||flowActive||!Array.from(e.dataTransfer.types).includes('Files'))return;e.preventDefault();clearTimeout(closeTimer.current);clearTimeout(hoverTimer.current);setMirrorOpen(false);setTab('home');setOpen(true);setSlim(false);setIdle(false);}}
 onDragOver={e=>{if(acceptsPointer(e)&&!flowActive&&Array.from(e.dataTransfer.types).includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy';clearTimeout(closeTimer.current);}}}
 onWheel={e=>{if(!acceptsPointer(e)||displayOpen||flowActive||agentActive||notificationActive||morphActive||s.wheelControl==='off'||Date.now()-wheelHudAt.current<60)return;e.preventDefault();wheelHudAt.current=Date.now();void run('hud.adjust',{delta:e.deltaY>0?-2:2,brightness:e.shiftKey});}}

 onMouseEnter={e=>{if(!acceptsPointer(e))return;clearTimeout(closeTimer.current);setIdle(false);void bridge.command('ui.interactive',{value:true});hoverPoint.current={x:e.clientX,y:e.clientY};if(isPreview&&s.hover&&(mode==='closed'||mode==='flattened')&&visible)hoverTimer.current=setTimeout(()=>{setOpen(true);setSlim(false);},Number(s.hoverDelay)||450);}}
 onMouseMove={e=>{if(!isPreview||open||!s.hover)return;if(!acceptsPointer(e)||!visible||mode==='preview'){clearTimeout(hoverTimer.current);return;}if(Math.hypot(e.clientX-hoverPoint.current.x,e.clientY-hoverPoint.current.y)>6){hoverPoint.current={x:e.clientX,y:e.clientY};clearTimeout(hoverTimer.current);hoverTimer.current=setTimeout(()=>{setOpen(true);setSlim(false);},Number(s.hoverDelay)||450);}}}
 onMouseLeave={()=>{clearTimeout(hoverTimer.current);if(!flowActive&&!mirrorInUse)closeTimer.current=setTimeout(collapse,bar?460:220);void bridge.command('ui.interactive',{value:false});}}
 onContextMenu={e=>{if(!acceptsPointer(e))return;e.preventDefault();void bridge.command('ui.contextMenu');}}
 onDoubleClick={e=>{if(!acceptsPointer(e))return;if((e.target as HTMLElement).closest('button:not(.closed-body),input,textarea'))return;setSlim(!slim);setOpen(false);}}
 >
 {darchVisible&&s.edgeGlow!=='off'&&<div className="darch-shell-glow" aria-hidden="true"/>}
 <SensoryHalo state={state} kind={rimVisible||!visible||flattened?'none':flowActive?(state.flow?.phase==='error'?'error':state.flow?.phase==='complete'?'complete':'voice'):agentActive&&requestPeeking?'attention':agentActive&&agentDone?'complete':hudActive?'system':notificationActive?'attention':morphActive?(state.morph?.kind==='power'?'power':'complete'):!open&&state.media?.playing?'media':'none'}/>
 <div className="island-clip">
 {visible&&!slim&&(displayOpen||s.themeClosed===true)&&<BackgroundEffect state={state} width={actualW} height={actualH}/>}
 {bar&&!flowActive&&!hudActive&&!notificationActive&&!morphActive&&!agentActive&&!slim&&<BarSurface state={state} select={select} run={run} clock={<Clock state={state} now={now}/>}/>}
 {agentActive&&answering?<AgentAnswer key={answering.id} onHeight={setAnswerHeight} request={currentAnswer||answering} stale={!currentAnswer} sessionTitle={state.agents?.sessions.find(s=>s.id===answering.sessionId)?.title} run={run} close={()=>{void run('agents.dismiss',{id:answering.id});setAnswering(null);setRequestPreviewUntil(0);}}/>:agentActive&&requestPeeking&&agentRequest?<AgentPreview request={agentRequest} sessionTitle={state.agents?.sessions.find(s=>s.id===agentRequest.sessionId)?.title} open={()=>{if(agentRequest.kind==='question'){setAnswerHeight(186);setAnswering(agentRequest);void run('agents.dismiss',{id:agentRequest.id});}else openAgents({sessionId:agentRequest.sessionId,requestId:agentRequest.id});}}/>:agentActive&&agentDone?<AgentCompletion session={agentDone} run={run} open={()=>openAgents({sessionId:agentDone.id})}/>:flowActive&&state.flow?<FlowSurface flow={state.flow} run={run}/>:hudActive&&state.hud?<SystemHud hud={state.hud}/>:notificationActive&&state.notification?<NotificationSurface key={state.notification.id} caller={caller} notification={state.notification} run={run}/>:morphActive&&state.morph?<MorphSurface key={state.morph.id} morph={state.morph} state={state} run={run} select={select}/>:displayOpen||bar&&!slim?null:<button className="closed-body" aria-label="Open Notch" onClick={e=>{if(e.detail&&!acceptsPointer(e))return;setOpen(true);setSlim(false);if(compactMedia&&!compactVoice)setTab('media');else if(!s.lastTab)setTab('home');}}>{!slim&&(compactMedia?<CompactMedia state={state} microphone={compactVoice}/>:<><span className="closed-indicator"><ClosedIndicator state={state}/></span><PrivacyDots state={state}/>{state.settings.shelfCount!==false&&state.shelf.length>0&&<span className="closed-usage"><I name="shelf" size={12}/>{state.shelf.length}</span>}{state.downloads?.enabled&&state.downloads.items.some(d=>d.status==='active')&&<I name="download" size={13}/>}{state.recording?.status==='recording'&&<span className="closed-recording"><i/><ClockTime seconds={(now.getTime()-state.recording.startedAt)/1000}/></span>}{s.batteryPercent&&state.stats?.battery!=null&&<small>{Math.round(state.stats.battery)}%</small>}{timerSeconds!==null?<strong className="closed-timer" title={darchSeconds!==null?'Darch Focus':'Focus timer'}><ClockTime seconds={timerSeconds}/></strong>:<Clock state={state} now={now}/>} {(state.media?.playing&&s.musicVisualizer||state.privacy?.microphone)&&<CompactSpectrum voice={!!state.privacy?.microphone} levels={state.audio?.levels}/>}</>)}</button>}
 {(displayOpen||fadePanel&&visible&&mode!=='preview')&&<AnimatePresence initial={false}>
  {displayOpen&&<PanelLayer key="panel" width={width} height={height} animate={fadePanel}>
   <header className={`notch-header ${width<480?'header-narrow':''}`}>
 <div className="header-status">
  <IconButton name="settings" label="Settings" onClick={settingsButton}/>
  <IconButton name="pin" label={s.keepOpen?'Unpin':'Keep open'} active={s.keepOpen} onClick={()=>void run('settings.update',{keepOpen:!s.keepOpen})}/>
  {state.stats?.battery!=null&&<span className="battery-short">{s.batteryPercent&&`${Math.round(state.stats.battery)}%`}<BatteryRing percent={state.stats.battery} charging={state.stats.charging}/></span>}
  {state.weather&&<button className="weather-short" title="Weather" onClick={()=>select('weather')}><WeatherGlyph code={state.weather.code} isDay={state.weather.isDay} size={13}/>{displayTemperature(state.weather.temperature,state.weather.units,s.weatherUnits)}°</button>}
  {!mirrorOpen&&<IconButton name="widget" label={widget.label} onClick={()=>void run('widget.open',{view:widget.view})}/>}
  <ToolsMenu state={state} run={run}/>
  <AgentBadge state={state} open={()=>openAgents()}/>
  <IconButton name="shelf" label="Files" active={!mirrorOpen&&tab==='shelf'} onClick={()=>select('shelf')}/>
  <IconButton name="phone" label="Mirror phone" active={mirrorOpen} onClick={()=>void run('mirror.quickOpen')}/>
  <PrivacyDots state={state}/>
 </div>
 { (mirrorOpen||!tabs.includes(tab))&&<IconButton className="context-back" name="left" label="Back to Home" onClick={()=>select('home')}/> }
 <TabRail tabs={tabs} unread={state.notificationInbox?.unread??0} active={mirrorOpen?null:tab} select={select} reorder={(from,to)=>{
  const order=s.tabOrder.filter(k=>k!==from);
  order.splice(order.indexOf(to),0,from);
  void run('settings.update',{tabOrder:order});
 }}/>
 </header><main className="panel-body" role="tabpanel" aria-label={mirrorOpen?'Phone mirror':tabNames[tab]} key={mirrorOpen?'mirror':tab}>{mirrorOpen?<MirrorSurface state={state} run={run} onWirelessSetupChange={setWirelessSetup}/>:<Panel state={state} run={run} select={select} tab={tab} initialAgent={agentSelection}/>}</main>
  </PanelLayer>}
 </AnimatePresence>}
 {darchMounted&&<DarchHost active={displayOpen&&!mirrorOpen&&tab==='darch'} layoutKey={`${s.position}|${s.shape}|${width}|${height}|${scale}|${tabs.length}|${barW}|${barH}`}><DarchPanel state={state} run={run} active={displayOpen&&!mirrorOpen&&tab==='darch'} onDialog={value=>{darchDialog.current=value;}}/></DarchHost>}
 </div></motion.div></div>{notice&&<div className="toast" role="status">{notice}</div>}
 </div>;
}
