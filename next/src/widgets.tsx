import {MirrorSurface} from './mirror-surface';
import React,{useEffect,useState,useRef} from 'react';
import type {AppState,Command,Tab} from './contract';
import {bridge} from './bridge';
import {BatteryRing,bytes,Empty,I,IconButton} from './components';
import {MediaCard,Panel} from './panels';
import {ListeningRoom} from './media/ListeningRoom';
import {FocusWorkspace} from './focus';
import {mirrorSetupWidgetSize} from './mirror-geometry';
import './widgets.css';
type Run=(name:Command,args?:unknown)=>Promise<unknown>;
const views=[['now','Now'],['media','Music'],['focus','Focus'],['checklist','Tasks'],['lyrics','Lyrics'],['stats','System'],['network','Network'],['agents','Work'],['teleprompter','Teleprompter']] as const;
const validView=(value:string)=>value==='mirror'||views.some(([key])=>key===value)?value:'now';

export function DetachedWidget({initialView,state,run}:{initialView:string;state:AppState;run:Run}){
 const [view,setView]=useState(()=>validView(initialView)),[pinned,setPinned]=useState(true);
 const [mirrorSetupOpen,setMirrorSetupOpen]=useState(false);
 useEffect(()=>setView(validView(initialView)),[initialView]);
 useEffect(()=>bridge.onUi(event=>{if(event.type==='widgetView'&&typeof event.value==='string')setView(validView(event.value));}),[]);
 useEffect(()=>{let live=true;void bridge.command('widget.state').then(result=>{const data=result.data as {pinned?:boolean}|undefined;if(live&&typeof data?.pinned==='boolean')setPinned(data.pinned);}).catch(()=>{});return()=>{live=false;};},[view]);
 const resize=useRef<{x:number;y:number;w:number;h:number;last:number}|null>(null);
 const mirror=state.mirror,mirrorLive=mirror?.phase==='starting'||mirror?.phase==='live';
 const mirrorRows=mirror?.devices.map(device=>device.status).join('|');
 useEffect(()=>{
  if(view!=='mirror'||!mirror)return;
  const target=mirrorSetupWidgetSize(mirror,{width:innerWidth,setupOpen:mirrorSetupOpen});
  // The main process remembers the last live dimensions separately and rejects
  // every automatic resize once the user has manually chosen this widget's size.
  let current=true;
  void Promise.resolve().then(()=>current?run('widget.resize',{...target,automatic:true,mirrorState:mirrorLive?'live':'setup'}):undefined).catch(()=>{});
  return()=>{current=false;};
 },[view,mirror?.phase,mirrorRows,mirror?.error,mirror?.wireless?.phase,mirror?.wireless?.error,mirror?.wireless?.choices?.length,mirrorSetupOpen]);
 const stats=state.stats;
 const navigate=(tab:Tab)=>void run('widget.navigate',{view:tab==='home'?'now':tab});
 let content:React.ReactNode;
 if(view==='mirror')content=<MirrorSurface state={state} run={run} detached onWirelessSetupChange={setMirrorSetupOpen}/>;
 else if(view==='media'||view==='lyrics')content=<ListeningRoom state={state} run={run} view={view==='lyrics'?'lyrics':'player'}/>;
 else if(view==='focus'||view==='checklist')content=<>
  <FocusWorkspace state={state} run={run} view={view==='focus'?'timer':'tasks'}/>
  {view==='focus'&&<div className="widget-time-adjust"><button onClick={()=>void run('timer.adjust',{minutes:-5})}>−5 min</button><button onClick={()=>void run('timer.adjust',{minutes:5})}>+5 min</button></div>}
 </>;
 else if(view==='now')content=<>
  <MediaCard state={state} run={run}/>
  <div className="widget-metrics">{stats?<>
   <button onClick={()=>navigate('stats')}><I name="cpu"/><strong>{Math.round(stats.cpu)}%</strong><span>CPU</span></button>
   <button onClick={()=>navigate('stats')}><I name="memory"/><strong>{stats.memoryTotal>0?Math.round(stats.memoryUsed/stats.memoryTotal*100)+'%':'—'}</strong><span>Memory</span></button>
   <button onClick={()=>void run('widget.navigate',{view:'network'})}><I name="network"/><strong>{bytes(stats.down)}/s</strong><span>Download</span></button>
  </>:<Empty icon="stats" title="Waiting for Windows"/>}</div>
  <div className="widget-now-footer">
   {stats?.battery!=null&&<span className="widget-battery" title={`${stats.battery}%${stats.charging?' · charging':''}`}><BatteryRing percent={stats.battery} charging={stats.charging}/>{state.settings.batteryPercent&&<span className="widget-battery-percent">{stats.battery}%</span>}</span>}
   <button className="small-button" onClick={()=>void run('edgeLight.toggle')}><I name="brightness"/>{state.overlays?.edgeLight?'Light off':'Screen light'}</button>
  </div>
 </>;
 else if(view==='network')content=<section className="network-widget-content" aria-label="Network activity">
  <div><I name="down" size={19}/><span>Download</span><strong>{stats?bytes(stats.down):'—'}<small>/s</small></strong><TrafficTrace samples={stats?.downHistory}/></div>
  <div><I name="up" size={19}/><span>Upload</span><strong>{stats?bytes(stats.up):'—'}<small>/s</small></strong><TrafficTrace samples={stats?.upHistory}/></div>
 </section>;
 else content=<Panel state={state} run={run} select={navigate} tab={view as Tab}/>;

 return <div className={`detached-widget widget-${view}`} data-widget-view={view}>
  <header className="widget-header">
   {view==='mirror'?<strong>Phone mirror</strong>:<select className="widget-select" aria-label="Widget view" value={view} onChange={event=>void run('widget.navigate',{view:event.target.value})}>{views.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>}
   <IconButton name="pin" label={pinned?'Unpin widget':'Keep widget on top'} active={pinned} onClick={()=>void run('widget.pin').then(result=>setPinned(!!(result as {data:boolean}).data))}/>
   <IconButton name="home" label="Return to notch" onClick={()=>void run('widget.dock')}/>
   <IconButton name="close" label="Close widget" onClick={()=>void run('widget.close')}/>
  </header>
  <main className="widget-content" key={view}>{content}</main>
  <button className="widget-resize" aria-label="Resize widget" title="Drag to resize · arrow keys adjust size"
   onPointerDown={event=>{event.currentTarget.setPointerCapture(event.pointerId);resize.current={x:event.screenX,y:event.screenY,w:innerWidth,h:innerHeight,last:0};}}
   onPointerMove={event=>{const start=resize.current;if(!start||performance.now()-start.last<32)return;start.last=performance.now();void run('widget.resize',{width:start.w+event.screenX-start.x,height:start.h+event.screenY-start.y});}}
   onPointerUp={event=>{const start=resize.current;resize.current=null;if(start)void run('widget.resize',{width:start.w+event.screenX-start.x,height:start.h+event.screenY-start.y});}}
   onLostPointerCapture={()=>{resize.current=null;}}
   onKeyDown={event=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;event.preventDefault();void run('widget.resize',{width:innerWidth+(event.key==='ArrowRight'?20:event.key==='ArrowLeft'?-20:0),height:innerHeight+(event.key==='ArrowDown'?20:event.key==='ArrowUp'?-20:0)});}}>
   <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 10 7-7M7 10l3-3"/></svg>
  </button>
 </div>;
}

// Draw only measured samples. The unobserved part of the time axis remains
// empty when a widget is opened just after Yuta starts.
function TrafficTrace({samples}:{samples?:number[]}){
 if(!samples?.length)return null;
 const top=Math.max(1024,...samples);
 const path=samples.map((v,index)=>{
   const x=156-4*(samples.length-1-index);
   const y=27-24*Math.sqrt(Math.max(0,v)/top);
   return (index?'L':'M')+x+' '+y.toFixed(2);
 }).join(' ');
 return <svg className="network-graph" viewBox="0 0 156 30" preserveAspectRatio="none" aria-hidden>
   <path d={path+' V30H'+(160-samples.length*4)+'Z'} fill="currentColor" opacity=".12"/>
   <path d={path} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
 </svg>;
}
