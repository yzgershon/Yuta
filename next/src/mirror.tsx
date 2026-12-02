import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {bridge,isPreview} from './bridge';
import type {AppState,Command,MirrorState} from './contract';
import {I,IconButton} from './components';
import {BAR,mirrorAspect,mirrorFit,mirrorWidgetSize,type MirrorFit,type Size} from './mirror-geometry';
import './mirror.css';

// Android phone mirror: setup, device choice and the live view. The live phone picture is never drawn here:
// the native scrcpy window is placed by the main process over the empty .mirror-native element, whose rect
// this view reports through mirror.viewport. Input goes straight to that native window.
type Run=(name:Command,args?:unknown)=>Promise<unknown>;
type Device=MirrorState['devices'][number];
type Phase=MirrorState['phase'];
type IconName=React.ComponentProps<typeof I>['name'];
type Rect={x:number;y:number;width:number;height:number};
type Screen='shown'|'moving'|'covered'|'hidden';
const idle:MirrorState={phase:'idle',devices:[],activeDevice:null,error:''};
const hiddenRect={x:0,y:0,width:0,height:0,visible:false};
const round=(value:number)=>Math.round(value*100)/100;
// While waiting for a phone to be plugged in or authorized, the view looks again every 3 s. The 60 s budget starts when the
// view opens or the user presses Refresh; state changes in between never extend it.
const POLL_MS=3000,LOOK_MS=60000;
// Anything drawn by the app over the screen area would sit under the native window, so the phone is hidden while one is open.
const occluders='[role="dialog"],[role="menu"],[role="alert"],[role="listbox"],.toast';

export function deviceLabel(device:Device|null|undefined){
 if(!device)return 'Android phone';
 const name=String(device.name||'').replace(/[_\s]+/g,' ').trim();
 if(device.transport==='wifi'&&(!name||name===device.id))return 'Android phone';
 if(!name||name===device.id)return device.id.length>6?`Android phone ··${device.id.slice(-4)}`:'Android phone';
 return name.length>40?name.slice(0,39)+'…':name;
}
const statusText:Record<string,string>={device:'Ready',unauthorized:'Tap Allow on your phone',offline:'Offline. Reconnect the cable','no permissions':'Windows blocked USB access',recovery:'In recovery mode',bootloader:'In bootloader mode',sideload:'In sideload mode',rescue:'In rescue mode'};
export function deviceStatus(status:string,transport?:'wifi'|'usb'){
 if(transport==='wifi')return status==='device'?'Ready · Wi-Fi':status==='offline'?'Offline. Check Wireless debugging':status==='unauthorized'?'Pair this phone over Wi-Fi':statusText[status]||'Unavailable';
 return statusText[status]||status.replace(/[^a-z ]/gi,' ').trim()||'Unavailable';
}
function errorTitle(message:string){
 const m=message.toLowerCase();
 if(m.includes('disconnected'))return 'Phone disconnected';
 if(m.includes('authorize'))return 'Allow USB debugging';
 if(m.includes('timed out'))return 'Phone did not respond';
 if(m.includes('was closed'))return 'Mirroring ended';
 if(m.includes('tools'))return 'Phone tools need attention';
 return 'Mirroring stopped';
}

// Reports the element's viewport rect to the native host. No permanent loop: it samples animation frames only for
// a short while after a resize, an ancestor style/class change (island motion, scale, bar position), a window resize
// or an overlay opening, then stays idle. In the notch the phone is hidden while the island moves and placed once the
// rect has held still for two frames; in the detached widget it follows every resize step.
function useNativeViewport(ref:React.RefObject<HTMLElement>,detached:boolean,onScreen:(value:Screen)=>void){
 const report=useRef(onScreen);report.current=onScreen;
 useLayoutEffect(()=>{
  const element=ref.current;if(!element)return;
  let raf=0,deadline=0,previous:Rect|null=null,stable=0,sent='',confirmed=false,disposed=false,shown:Screen|null=null;
  const tell=(value:Screen)=>{if(value!==shown){shown=value;report.current(value);}};
  const send=(rect:Rect|null,force=false)=>{
   const key=rect?`${rect.x}|${rect.y}|${rect.width}|${rect.height}`:'hidden';
   if(key===sent&&!force)return;sent=key;
   void bridge.command('mirror.viewport',rect?{...rect,visible:true}:hiddenRect).catch(()=>{});
  };
  const covered=(r:DOMRect)=>{
   for(const node of Array.from(document.querySelectorAll<HTMLElement>(occluders))){
    if(element.contains(node)||node.contains(element))continue;
    const o=node.getBoundingClientRect();
    if(o.width>0&&o.height>0&&o.left<r.right&&o.right>r.left&&o.top<r.bottom&&o.bottom>r.top)return true;
   }
   return false;
  };
  const measure=()=>{
   raf=0;if(disposed)return;
   const r=element.getBoundingClientRect(),rect={x:round(r.left),y:round(r.top),width:round(r.width),height:round(r.height)};
   // A spring can settle on either side of a fractional CSS pixel. Keep an
   // already aligned native screen visible during that subpixel movement.
   if(previous&&Math.max(Math.abs(rect.x-previous.x),Math.abs(rect.y-previous.y),
    Math.abs(rect.width-previous.width),Math.abs(rect.height-previous.height))<.25)stable++;
   else{previous=rect;stable=0;}
   const clip=element.closest('.island-clip')?.getBoundingClientRect();
   const inside=element.isConnected&&r.width>=40&&r.height>=40&&r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&(!clip||r.left>=clip.left-1&&r.top>=clip.top-1&&r.right<=clip.right+1&&r.bottom<=clip.bottom+1);
   const still=detached||stable>=2;
   if(document.visibilityState!=='visible'||!inside){send(null);tell('hidden');}
   else if(covered(r)){send(null);tell('covered');}
   else if(still){
    // The first settled placement is sent twice so it also lands after the surface's mirror.present.
    send(rect,!confirmed&&stable>=2);if(stable>=2)confirmed=true;tell('shown');
   }else{send(null);tell('moving');}
   if(stable<2){
    if(performance.now()<deadline)raf=requestAnimationFrame(measure);
    else if(inside&&!covered(r)&&document.visibilityState==='visible'){send(rect);tell('shown');}
   }
  };
  const wake=()=>{deadline=performance.now()+1500;if(!raf)raf=requestAnimationFrame(measure);};
  const resize=new ResizeObserver(wake),moves=new MutationObserver(wake);
  const touchesOverlay=(nodes:NodeList)=>Array.from(nodes).some(n=>n instanceof Element&&!element.contains(n)&&(n.matches(occluders)||!!n.querySelector(occluders)));
  const overlays=new MutationObserver(records=>{if(records.some(m=>touchesOverlay(m.addedNodes)||touchesOverlay(m.removedNodes)))wake();});
  resize.observe(element);
  for(let node:Element|null=element.parentElement;node&&node!==document.documentElement;node=node.parentElement)moves.observe(node,{attributes:true,attributeFilter:['style','class']});
  overlays.observe(document.body,{childList:true,subtree:true});
  window.addEventListener('resize',wake);document.addEventListener('visibilitychange',wake);
  measure();wake();
  return()=>{
   disposed=true;cancelAnimationFrame(raf);resize.disconnect();moves.disconnect();overlays.disconnect();
   window.removeEventListener('resize',wake);document.removeEventListener('visibilitychange',wake);
   void bridge.command('mirror.viewport',hiddenRect).catch(()=>{});
  };
 },[detached]);
}

function NativeScreen({label,starting,detached,frame}:{label:string;starting:boolean;detached:boolean;frame:Size}){
 const host=useRef<HTMLDivElement>(null);const [screen,setScreen]=useState<Screen>('moving');
 useNativeViewport(host,detached,setScreen);
 const note=starting?'Waiting for the phone screen':screen==='covered'?'Paused while a menu is open':screen==='hidden'?'Phone screen hidden':'';
 // The frame is sized to the video's exact aspect ratio (mirror-geometry.ts), so the native window fills it.
 return <div className="mirror-screen" data-screen={screen} style={{width:frame.width,height:frame.height}}>
  <div ref={host} className="mirror-native" role="region" aria-label={starting?`Starting ${label}`:`${label} screen. Use your mouse and keyboard here to control the phone. Right-click goes back, middle-click goes home.`}>
   {note&&<span className="mirror-screen-note">{starting&&<i className="mirror-spinner" aria-hidden="true"/>}{note}</span>}
  </div>
 </div>;
}

// The panel's layout size (unaffected by the island's scale transform) and, in the toolbar-below layout, the toolbar's
// real height. Resize-driven only: no animation frames.
type PanelBox=Size&{bar:number};
function usePanelBox(panel:React.RefObject<HTMLElement>,rail:React.RefObject<HTMLElement>,live:boolean){
 const [box,setBox]=useState<PanelBox|null>(null);
 useLayoutEffect(()=>{
  const element=panel.current;if(!element)return;
  const read=()=>{
   const bar=rail.current?.parentElement?.classList.contains('is-below')?Math.max(BAR,Math.ceil(rail.current.offsetHeight)):null;
   setBox(b=>{const next={width:element.clientWidth,height:element.clientHeight,bar:bar??b?.bar??BAR};return b&&b.width===next.width&&b.height===next.height&&b.bar===next.bar?b:next;});
  };
  read();const observer=new ResizeObserver(read);observer.observe(element);if(live&&rail.current)observer.observe(rail.current);
  return()=>observer.disconnect();
 },[live]);
 return box;
}

// Detached widget: wrap the window around the video once it is known (only shrinking a clearly oversized window), and
// again after every rotation keeping the video's long side, like scrcpy's own window. Manual resizes are left alone.
function useWidgetRefit(detached:boolean,video:Size|null,aspect:number,box:PanelBox|null,run:Run){
 const fitted=useRef<{key:string;aspect:number}|null>(null);
 const key=video?`${video.width}x${video.height}`:'';
 useEffect(()=>{
  if(!detached||!key){fitted.current=null;return;}
  if(!box||box.width<40||box.height<40)return;
  const previous=fitted.current;if(previous?.key===key)return;
  fitted.current={key,aspect};
  const panel={width:box.width,height:box.height},window={width:innerWidth,height:innerHeight};
  const before=previous&&Math.abs(previous.aspect-aspect)/aspect>.03?mirrorFit(panel,previous.aspect,box.bar).video:null;
  if(previous&&!before)return;
  const target=mirrorWidgetSize(aspect,window,panel,before?Math.max(before.width,before.height):null,box.bar);
  const shrinkOnly=!before&&target.width<=window.width+2&&target.height<=window.height+2&&target.width*target.height<window.width*window.height*.85;
  if((before&&(Math.abs(target.width-window.width)>2||Math.abs(target.height-window.height)>2))||shrinkOnly)void Promise.resolve().then(()=>run('widget.resize',{...target,automatic:true})).catch(()=>{});
 },[detached,key,box?.width,box?.height]);
}

// Pairing and connection use different ports. Normalize only copied typography here;
// the native command remains responsible for permitted network destinations.
function normalizeAddress(value:string){
 return value.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,'').replace(/[\u2236\ua789]/g,':').replace(/\s*([.:\[\]])\s*/g,'$1').trim();
}
function addressProblem(value:string,mode:'pair'|'connect'){
 const match=value.trim().match(/^(\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:]+(?:%[0-9a-z_.-]+)?\]):(\d{1,5})$/i);
 if(!match||!match[1].startsWith('[')&&match[1].split('.').some(n=>Number(n)>255)||Number(match[2])<1||Number(match[2])>65535)return `Enter the IP address and port from ${mode==='pair'?'the pairing popup':'the main Wireless debugging screen'}, such as 192.168.1.24:37125.`;
 return '';
}
const wirelessError=(error:unknown)=>String(error instanceof Error?error.message:error).replace(/\b\d{6}\b/g,'[code hidden]');
function wirelessHint(error:string,mode:'pair'|'connect'){
 const source=mode==='pair'?'pairing popup':'main Wireless debugging screen';
 if(/timed? ?out|timeout|unreachable|refused|network|connection tools/i.test(error))return `Keep the phone and PC on the same network with Wireless debugging on. Check the address and port on the ${source}.`;
 if(/address|port|\bIP\b|local|private|shared/i.test(error))return `Use the address on the ${source}, including the port after a colon.`;
 if(mode==='pair'&&/code|pairing failed|authentication/i.test(error))return 'Keep the pairing popup open and enter its current address and a fresh code.';
 if(mode==='connect'&&/pair|authoriz|authenticat/i.test(error))return 'If this computer is not paired, choose New phone. Otherwise use the current connection port.';
 return mode==='pair'?'Keep the pairing popup open, check its details, and try again.':'Keep Wireless debugging on, check the main screen’s port, and try again.';
}

function WirelessSetup({wireless,lastAddress,run,onClose,onBusy,onConnected}:{wireless:MirrorState['wireless'];lastAddress?:string;run:Run;onClose:()=>void;onBusy:(busy:boolean)=>void;onConnected:()=>void}){
 const [mode,setMode]=useState<'pair'|'connect'>(wireless?.phase==='paired'||lastAddress?'connect':'pair');
 const [pairAddress,setPairAddress]=useState(''),[connectAddress,setConnectAddress]=useState(lastAddress||''),[code,setCode]=useState('');
 const [pending,setPending]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [dismissedError,setDismissedError]=useState('');
 const epoch=useRef(0),pendingRef=useRef(''),mounted=useRef(true);
 const nativeBusy=wireless?.phase==='pairing'||wireless?.phase==='connecting';
 const busy=!!pending||nativeBusy;
 useEffect(()=>{onBusy(busy);return()=>onBusy(false);},[busy,onBusy]);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;epoch.current++;if(pendingRef.current)void bridge.command('mirror.cancel').catch(()=>{});};},[]);
 const clearError=()=>{setError('');setDismissedError(wireless?.error||'');};
 const select=(value:'pair'|'connect')=>{setMode(value);setCode('');clearError();setMessage('');};
 const cancel=async()=>{
  setCode('');epoch.current++;pendingRef.current='cancel';setPending('cancel');clearError();
  try{await run('mirror.cancel');if(mounted.current){setMessage('Stopped waiting. Pairing may already have completed on your phone. Use Already paired to connect, or remove this computer in Wireless debugging to forget it.');}}
  catch(e){if(mounted.current)setError(wirelessError(e));}
  finally{pendingRef.current='';if(mounted.current)setPending('');}
 };
 const submit=async(event:React.FormEvent)=>{
  event.preventDefault();if(busy)return;
  const address=normalizeAddress(mode==='pair'?pairAddress:connectAddress),problem=addressProblem(address,mode);
  if(problem){setError(problem);return;}
  if(mode==='pair'&&!/^\d{6}$/.test(code)){setError('Enter the six-digit code from the pairing popup.');return;}
  const request=++epoch.current,action=mode==='pair'?'mirror.pair':'mirror.connect';
  const args=mode==='pair'?{address,code}:{address};
  if(mode==='pair')setPairAddress(address);else setConnectAddress(address);
  setCode('');setError('');setDismissedError('');setMessage('');pendingRef.current=action;setPending(action);
  try{
   await run(action,args);
   if(!mounted.current||request!==epoch.current)return;
   if(action==='mirror.pair'){setMode('connect');setConnectAddress('');setPairAddress('');setMessage('Paired. Close the pairing popup on your phone, then enter the connection address below.');}
   else{pendingRef.current='';onConnected();}
  }catch(e){if(mounted.current&&request===epoch.current)setError(wirelessError(e));}
  finally{if(request===epoch.current){pendingRef.current='';if(mounted.current)setPending('');}}
 };
 const alert=error||wireless?.error!==dismissedError&&wireless?.error&&wirelessError(wireless.error)||'';
 return <div className="mirror-wireless" data-step={mode}>
  <div className="mirror-wireless-overview">
  <div className="mirror-heading"><span className="mirror-glyph" aria-hidden="true"><I name="network" size={17}/></span><div><strong>Mirror over Wi-Fi</strong><small>Pair once. Connect when you need it.</small></div></div>
  <div className="mirror-wireless-switch" role="group" aria-label="Wi-Fi setup method">
   <button type="button" aria-pressed={mode==='pair'} disabled={busy} onClick={()=>select('pair')}>New phone</button>
   <button type="button" aria-pressed={mode==='connect'} disabled={busy} onClick={()=>select('connect')}>Already paired</button>
  </div>
  <p className="mirror-wireless-intro">Android 11 or later · Phone and PC on the same Wi-Fi.</p>
  <details className="mirror-wireless-help"><summary>Find Wireless debugging on Samsung</summary><p>Settings → Developer options → Wireless debugging. Turn it on.</p><p>No Developer options? Settings → About phone → Software information → tap Build number seven times. Then return to Settings.</p></details>
  {message&&<p className="mirror-wireless-message" role="status">{message}</p>}
  </div>
  <form onSubmit={submit} autoComplete="off" className="mirror-wireless-form" aria-label={mode==='pair'?'Pair a phone over Wi-Fi':'Connect a paired phone'}>
   <p className="mirror-wireless-guide">{mode==='pair'?<>On your phone, tap <b>Pair device with pairing code</b>. Keep that popup open.</>:<>Use <b>IP address &amp; port</b> on the main Wireless debugging screen. This is a different port from the pairing popup.</>}</p>
   <label htmlFor="mirror-wireless-address">{mode==='pair'?'Pairing address':'Connection address'}</label>
   <input id="mirror-wireless-address" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="192.168.1.24:37125" value={mode==='pair'?pairAddress:connectAddress} onChange={e=>{clearError();mode==='pair'?setPairAddress(e.target.value):setConnectAddress(e.target.value);}} disabled={busy}/>
   {mode==='pair'&&<><label htmlFor="mirror-pair-code">Six-digit pairing code</label><input id="mirror-pair-code" type="password" inputMode="numeric" autoComplete="off" maxLength={6} pattern="[0-9]{6}" value={code} onChange={e=>{clearError();setCode(e.target.value.replace(/\D/g,''));}} disabled={busy} placeholder="••••••" aria-describedby="mirror-code-hint"/><small id="mirror-code-hint">Used once for pairing. Cleared when you submit.</small></>}
   {alert&&<div className="mirror-error" role="alert"><p>{alert}</p><p>{wirelessHint(alert,mode)}</p></div>}
   <div className="mirror-actions mirror-wireless-submit">
    <button type="submit" className="mirror-primary" disabled={busy} aria-busy={busy}>{busy&&<i className="mirror-spinner" aria-hidden="true"/>}{pending==='cancel'?'Stopping…':busy?(mode==='pair'?'Pairing…':'Connecting…'):mode==='pair'?'Pair phone':'Connect phone'}</button>
    {busy?<button type="button" className="small-button" disabled={pending==='cancel'} onClick={()=>void cancel()}>Cancel</button>:<button type="button" className="small-button" onClick={()=>{setCode('');onClose();}}>Back to phones</button>}
   </div>
  </form>
 </div>;
}

export function MirrorPanel({state,run,detached=false,onWirelessSetupChange}:{state:AppState;run:Run;detached?:boolean;onWirelessSetupChange?:(open:boolean)=>void}){
 const m:MirrorState=state.mirror||idle;
 const quickActive=['discovering','connecting','choosing'].includes(m.wireless?.phase||'');
 const [busy,setBusy]=useState('');const [failure,setFailure]=useState('');const [target,setTarget]=useState<string|null>(null);const [ended,setEnded]=useState(false);
 const [wirelessOpen,setWirelessOpen]=useState(false),[wirelessBusy,setWirelessBusy]=useState(false);
 useEffect(()=>{onWirelessSetupChange?.(wirelessOpen);return()=>onWirelessSetupChange?.(false);},[wirelessOpen,onWirelessSetupChange]);
 const busyRef=useRef('');busyRef.current=busy||(wirelessOpen||quickActive?'wireless':'');
 // A refresh briefly publishes 'checking'. Keep showing the settled list while it runs, so the panel does not flash.
 const settled=useRef<MirrorState>(m);if(m.phase!=='checking')settled.current=m;
 const refreshing=m.phase==='checking'&&['ready','missing'].includes(settled.current.phase);
 const phase:Phase=refreshing?settled.current.phase:m.phase;
 const call=(name:Command,args?:unknown)=>{
  setBusy(name);setFailure('');
  return Promise.resolve().then(()=>run(name,args)).catch(e=>{setFailure(e instanceof Error?e.message:String(e));}).finally(()=>setBusy(b=>b===name?'':b));
 };
 const lookUntil=useRef(0);const [looking,setLooking]=useState(false);
 const keepLooking=()=>{lookUntil.current=Date.now()+LOOK_MS;setLooking(true);};
 // Opening the view checks for tools and phones once, after the real native state has arrived (the first render of a new
 // window uses an empty placeholder state). Nothing scans while mirroring, starting or installing.
 const scanned=useRef(false);
 useEffect(()=>{if(scanned.current||!state.mirror&&!isPreview)return;scanned.current=true;if(!quickActive&&['idle','ready','missing'].includes(m.phase)){keepLooking();void call('mirror.scan');}},[!!state.mirror]);
 const ready=m.devices.filter(d=>d.status==='device');
 const waiting=phase==='ready'&&ready.length===0&&!quickActive;
 useEffect(()=>{
  if(!waiting||!looking)return;
  if(Date.now()>=lookUntil.current){setLooking(false);return;}
  const timer=setInterval(()=>{
   if(Date.now()>=lookUntil.current){clearInterval(timer);setLooking(false);return;}
   if(document.visibilityState!=='visible'||busyRef.current)return;
   void Promise.resolve().then(()=>run('mirror.scan')).catch(()=>{});
  },POLL_MS);
  return()=>clearInterval(timer);
 },[waiting,looking]);
 // A rejected action's message belongs to the state it was raised in; drop it once the phase moves on.
 useEffect(()=>{setFailure('');},[m.phase]);
 useEffect(()=>{if(m.phase==='starting'||m.phase==='live')setEnded(false);if(m.phase==='live'&&m.activeDevice)setTarget(m.activeDevice);},[m.phase,m.activeDevice]);
 const start=(device:Device)=>{setTarget(device.id);setEnded(false);void call('mirror.start',{id:device.id});};
 const stop=()=>{setEnded(true);void call('mirror.stop');};
 const scan=()=>{keepLooking();void call('mirror.scan');};
 const chosen=m.devices.find(d=>d.id===(m.activeDevice||target));
 const label=deviceLabel(chosen);
 const detach=!detached&&<IconButton name="widget" label="Open phone widget" onClick={()=>void call('widget.open',{view:'mirror'})}/>;
 // Live framing: the frame takes the video's exact aspect ratio and the controls sit beside it (upright phone in a wide
 // space) or under it (landscape video, tall space), whichever shows the larger picture (mirror-geometry.ts).
 const live=phase==='live'||phase==='starting';
 const panelRef=useRef<HTMLElement>(null),railRef=useRef<HTMLDivElement>(null);
 const box=usePanelBox(panelRef,railRef,live);
 const aspect=mirrorAspect(m),video=live&&m.video?m.video:null;
 const fit:MirrorFit|null=live&&box?mirrorFit(box,aspect,box.bar):null;
 useWidgetRefit(detached,video,aspect,box,run);
 // Errors are shown once. Phase 'error' carries its message as the detail; other phases show the published error (e.g. a
 // failed tools setup under 'missing', a live-session warning) and a rejected action's message when it differs.
 const errorDetail=phase==='error'?m.error||failure||'Something went wrong.':'';
 const quickFailure=!wirelessOpen&&m.wireless?.phase==='error';
 const alerts=Array.from(new Set([phase==='error'?'':m.error,failure,quickFailure?m.wireless?.error:''])).filter(text=>!!text&&text!==errorDetail);

 let tone:'idle'|'busy'|'live'|'attention'|'error'='idle',glyph:'phone'|'download'|'network'|'lock'='phone',title='Phone mirror',detail='',actions:React.ReactNode=null,stage:React.ReactNode=null;
 const devices=<ul className="mirror-devices" aria-label="Android phones">{m.devices.map(d=>{const usable=d.status==='device';return <li key={d.id}>
  <button className={`mirror-device ${usable?'':'is-waiting'}`} disabled={!usable||!!busy} aria-describedby={`mirror-status-${d.id}`} onClick={()=>start(d)}>
   <span className="mirror-device-icon"><I name="phone" size={21}/></span>
   <span className="mirror-device-copy"><b>{deviceLabel(d)}</b><small id={`mirror-status-${d.id}`}><i className={`status-${usable?'ready':'waiting'}`}/>{deviceStatus(d.status,d.transport)}</small></span>
   {usable&&<span className="mirror-device-go">{ended&&target===d.id?'Mirror again':'Mirror'}<I name="right" size={13}/></span>}
  </button></li>;})}</ul>;
 const refresh=<button type="button" className="icon-button mirror-refresh" aria-label="Refresh" title="Refresh phones" onClick={scan} disabled={!!busy} aria-busy={refreshing||busy==='mirror.scan'}>{refreshing||busy==='mirror.scan'?<i className="mirror-spinner" aria-hidden="true"/>:<I name="reset" size={15}/>}</button>;
 const usbHelp=<details className="mirror-usb-help"><summary>Connect with a USB cable</summary><p>Connect your phone, turn on USB debugging in Developer options, then tap Allow on the phone.</p></details>;

 if(phase==='live'||phase==='starting'){
  const starting=phase==='starting';tone=starting?'busy':'live';title=label;detail=starting?'Starting… Unlock your phone if it asks.':chosen?.transport==='wifi'?'Live over Wi-Fi':'Live over USB';
  actions=<>{detach}<button className="mirror-stop" onClick={stop}><span aria-hidden="true"/>{starting?'Cancel':'Stop'}</button></>;
  stage=fit&&<NativeScreen label={label} starting={starting} detached={detached} frame={fit.frame}/>;
 }else if(phase==='missing'){
  tone='attention';glyph='download';title='Phone tools needed';detail='Mirroring uses scrcpy and the Android platform tools. Yuta sets them up once, in its own folder.';
  actions=<button className="mirror-primary" onClick={()=>void call('mirror.install')} disabled={!!busy}><I name="download" size={13}/>Set up phone tools</button>;
  stage=null;
 }else if(phase==='installing'){
  const progress=typeof m.tools?.progress==='number'?Math.max(0,Math.min(1,m.tools.progress)):null;
  tone='busy';glyph='download';title='Setting up phone tools';detail=m.tools?.status?`${m.tools.status[0].toUpperCase()}${m.tools.status.slice(1)}…`:'Downloading and verifying. This happens once.';
  stage=<div className="mirror-progress" role="progressbar" aria-label="Phone tools setup" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress===null?undefined:Math.round(progress*100)}><i className={progress===null?'is-indeterminate':''} style={progress===null?undefined:{width:`${progress*100}%`}}/></div>;
 }else if(quickActive&&!wirelessOpen){
  glyph='network';
  if(m.wireless?.phase==='choosing'){
   const count=m.wireless.choices?.length||0;
   title=count===1?'Is this your phone?':'Choose your phone';detail=count===1?'Select it to connect over Wi-Fi.':'More than one phone is available over Wi-Fi.';
   stage=<ul className="mirror-devices" aria-label="Available Wi-Fi phones">{(m.wireless.choices||[]).map((phone,index)=>{
    const name=phone.name?.replace(/[_\s]+/g,' ').trim().slice(0,60)||`Android phone ${index+1}`;
    return <li key={phone.address}><button className="mirror-device" disabled={!!busy} onClick={()=>void call('mirror.quickSelect',{address:phone.address})} aria-label={`Mirror ${name}`}>
     <span className="mirror-device-icon"><I name="phone" size={21}/></span><span className="mirror-device-copy"><b>{name}</b><small>Wi-Fi</small></span><span className="mirror-device-go">Mirror<I name="right" size={13}/></span>
    </button></li>;
   })}</ul>;
  }else{
   tone='busy';title=m.wireless?.phase==='connecting'?'Connecting to your phone':'Finding your phone';detail='Keep your phone on the same Wi-Fi with Wireless debugging on.';
  }
  actions=<button className="small-button" disabled={busy==='mirror.cancel'} onClick={()=>void call('mirror.cancel')}>{busy==='mirror.cancel'?'Stopping…':'Cancel'}</button>;
 }else if(phase==='checking'||phase==='idle'&&!alerts.length&&!m.devices.length){
  tone='busy';title='Looking for your phone';
 }else if(phase==='error'){
  tone='error';glyph='network';title=errorTitle(errorDetail);detail=errorDetail;
  const again=chosen&&chosen.status==='device'?chosen:null;
  actions=<>{quickFailure?<button className="mirror-primary" onClick={()=>void call('mirror.quickOpen')} disabled={!!busy}><I name="reset" size={12}/>Try again</button>:again?<button className="mirror-primary" onClick={()=>start(again)} disabled={!!busy}><I name="reset" size={12}/>Try again</button>:null}{refresh}</>;
  stage=m.devices.length?devices:null;
 }else{
  // ready, or idle after Stop: the device choice.
  if(!m.devices.length&&quickFailure){
   tone='attention';glyph='network';title='Phone unavailable';
   stage=usbHelp;
  }else if(!m.devices.length&&phase==='idle'&&alerts.length){
   tone='error';glyph='network';title='Could not check for phones';
  }else if(!m.devices.length){
   tone='attention';title='No phone found';detail=looking?'Pair over Wi-Fi or plug in your phone. Yuta keeps looking for a minute.':'Pair over Wi-Fi or plug in your phone and press Refresh.';
   stage=usbHelp;
  }else if(!ready.length){
   tone='attention';glyph='lock';title=m.devices.some(d=>d.status==='unauthorized')?'Allow this computer':'Phone not ready';
   detail=m.devices.some(d=>d.transport==='wifi')?'For Wi-Fi, keep Wireless debugging on or connect again using its current address. For USB, unlock your phone and allow debugging.':m.devices.some(d=>d.status==='unauthorized')?(looking?'Unlock your phone and tap Allow on the USB debugging prompt.':'Unlock your phone, tap Allow on the USB debugging prompt, then press Refresh.'):(looking?'Reconnect the cable. Yuta keeps looking for about a minute.':'Reconnect the cable, then press Refresh.');
   stage=devices;
  }else{
   title=detached?'Devices':'Phone mirror';stage=devices;
  }
  actions=<>{quickFailure&&<button className="mirror-primary" disabled={!!busy} onClick={()=>void call('mirror.quickOpen')}><I name="reset" size={12}/>Try again</button>}{refresh}</>;
 }
 const canWireless=!live&&!['missing','installing'].includes(phase)&&(!quickActive||wirelessOpen);
 if(wirelessOpen&&canWireless){
  tone=wirelessBusy?'busy':'idle';glyph='network';title='Mirror over Wi-Fi';detail='Pair once. Connect when you need it.';actions=null;
  stage=<WirelessSetup wireless={m.wireless} lastAddress={m.lastWirelessAddress} run={run} onClose={()=>setWirelessOpen(false)} onBusy={setWirelessBusy} onConnected={()=>{setWirelessOpen(false);keepLooking();}}/>;
 }
 if(!live&&!(wirelessOpen&&canWireless)){
  return <section ref={panelRef} className={`mirror-panel mirror-catalogue ${detached?'is-detached':''}`} aria-label="Phone mirror" data-phase={phase}>
   <div className="mirror-catalogue-header">
    <div className="mirror-heading" role="status" aria-live="polite">
     {tone==='busy'&&<i className="mirror-spinner" aria-hidden="true"/>}
     <div><strong>{title}</strong>{ended&&<span className="mirror-sr-only">Mirroring ended</span>}</div>
    </div>
    <div className="mirror-actions">
     {canWireless&&<button type="button" className="mirror-setup-link" title="Set up Wi-Fi" aria-label="Set up Wi-Fi" onClick={()=>setWirelessOpen(true)} disabled={!!busy}><I name="wifi" size={14}/><span>Set up Wi-Fi</span></button>}
     {actions}{detach}
    </div>
   </div>
   {(detail||alerts.length>0||stage)&&<div className="mirror-catalogue-body">
    {detail&&<p className={tone==='error'?'mirror-error':'mirror-detail'}>{detail}</p>}
    {alerts.length>0&&<div className="mirror-error" role="alert">{alerts.map(text=><p key={text}>{text}</p>)}</div>}
    {stage}
   </div>}
  </section>;
 }
 return <section ref={panelRef} className={`mirror-panel ${detached?'is-detached':''} ${wirelessOpen&&canWireless?'is-wireless':''}`} aria-label="Phone mirror" data-phase={phase} data-video={video?`${video.width}x${video.height}`:undefined}>
  <div key={wirelessOpen&&canWireless?'wireless':'mirror'} className={`mirror-layout ${live?`is-screen is-${fit?.mode||'below'}`:'is-setup'}`}>
   {!(wirelessOpen&&canWireless)&&<div ref={railRef} className="mirror-rail" style={fit?.mode==='beside'?{width:fit.rail,height:fit.frame.height}:undefined}>
    <div className="mirror-heading" role="status" aria-live="polite">
     <span className={`mirror-glyph tone-${tone}`} aria-hidden="true"><I name={glyph} size={17}/>{tone==='live'&&<i/>}</span>
     <div><strong title={title}>{title}</strong>{detail&&<small>{detail}</small>}</div>
    </div>
    {alerts.length>0&&<div className="mirror-error" role="alert">{alerts.map(text=><p key={text}>{text}</p>)}</div>}
    {actions&&<div className="mirror-actions">{actions}</div>}
    {phase==='live'&&<p className="mirror-hint">Right-click: Back · Middle-click: Home</p>}
   </div>}
   {stage&&<div className="mirror-stage" key={live?'screen':wirelessOpen?'wireless':phase}>{stage}</div>}
  </div>
 </section>;
}
