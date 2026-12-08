import {ConnectionNotice} from './connection-notice';
import {CompactSpectrum} from './spectrum';
import {StatusBattery,shortTrack} from './compact';
import React from 'react';
import type {AppState,Command} from './contract';
import {BatteryRing,ClockTime,Empty,I,IconButton,bytes} from './components';
import './activity.css';
import {ScanLine} from 'lucide-react';
import {inputKind,type ConversionInput} from './file-conversion';
export interface DownloadItem {id:string;path:string;currentPath?:string;name:string;source:string;status:'active'|'paused'|'stalled'|'complete'|'cancelled'|'interrupted';received:number;total:number;startedAt:number;modifiedAt:number;}
export interface Morph {kind:'music'|'timerDone'|'downloadDone'|'power'|'batteryCritical'|'device'|'usb';id:number;expires:number;title?:string;detail?:string;artwork?:string;value?:number;charging?:boolean;battery?:number|null;connected?:boolean;deviceId?:string;}
type Run=(name:Command,args?:unknown)=>Promise<unknown>;
export function MorphSurface({morph,state,run,select}:{morph:Morph;state:AppState;run:Run;select:(tab:'media'|'focus')=>void}){
 if(morph.kind==='usb')return <ConnectionNotice label="USB connected" title={morph.title||'USB accessory'} dismiss={()=>void run('morph.dismiss')}/>;
 const music=morph.kind==='music',power=['power','batteryCritical'].includes(morph.kind),color=morph.kind==='batteryCritical'?'#ff453a':power?morph.charging?'#34c759':'#ff9f0a':morph.kind==='timerDone'?'#ffd60a':morph.kind==='downloadDone'?'#30d158':state.settings.accent;
 return <div className={`morph-surface morph-${morph.kind}`} style={{'--morph-color':color} as React.CSSProperties}>
  {music?<button className="morph-art" aria-label="Open now playing" onClick={()=>{void run('morph.dismiss');select('media');}}>{morph.artwork?<img src={morph.artwork} alt=""/>:<I name="media" size={25}/>}</button>:!power&&<span className="morph-symbol"><I name={morph.kind==='timerDone'?'focus':morph.kind==='downloadDone'?'download':'bluetooth'} size={24}/></span>}
  <div className="morph-copy">{morph.kind==='device'?<><span>{morph.detail}</span><strong>{morph.title}</strong></>:<><strong>{music?shortTrack(morph.title||'Now playing'):morph.title}</strong>{!power&&<span>{morph.detail}</span>}</>}</div>
  {power&&<StatusBattery value={morph.value??0} charging={!!morph.charging}/>}
  {morph.kind==='device'&&morph.connected&&morph.battery!=null&&<StatusBattery compact value={morph.battery}/>}
  {music?<>{state.settings.musicVisualizer&&<CompactSpectrum levels={state.audio?.levels} playing={state.media?.playing}/>}<IconButton name={state.media?.playing?'pause':'play'} label={state.media?.playing?'Pause':'Play'} onClick={()=>void run('media.playPause')}/></>:morph.kind==='timerDone'?<IconButton name="play" label="Start break" onClick={()=>void run('timer.configure',{mode:'break'}).then(()=>run('timer.toggle')).then(()=>run('morph.dismiss'))}/>:null}
  <IconButton name="close" label="Dismiss notice" onClick={()=>void run('morph.dismiss')}/>
 </div>;
}
export function RecentDownloads({state,run,onConvert,onConvertDrag}:{state:AppState;run:Run;onConvert?:(item:ConversionInput,el:HTMLElement)=>void;onConvertDrag?:(e:React.DragEvent,item:ConversionInput)=>void}){
 const data=state.downloads;
 if(!data?.enabled)return <Empty icon="download" title="Download tracking is off" detail="Enable Downloads in Settings to see recent files."/>;
 return <section className="files-downloads" aria-label="Recent downloads"><div className="scroll">{data.items.length?data.items.map(d=><article key={d.id} draggable={!!onConvertDrag&&d.status==='complete'&&!!inputKind(d.name)} onDragStart={e=>onConvertDrag?.(e,{id:'download:'+d.id,name:d.name})}><I name={d.status==='complete'?'check':d.status==='active'?'download':'file'} size={18}/><div><strong title={d.name}>{d.name}</strong><small>{d.source} · {d.status==='stalled'?'Waiting for data':d.status==='active'?`${bytes(d.received)}${d.total?' / '+bytes(d.total):''}`:d.status}</small>{d.status==='active'&&<div className={`download-meter ${d.total?'':'indeterminate'}`}><i style={{width:d.total?`${Math.min(100,d.received/d.total*100)}%`:'28%'}}/></div>}</div>{d.status==='complete'&&inputKind(d.name)&&onConvert&&<button className="icon-button" aria-label={'Convert '+d.name} title={'Convert '+d.name} onClick={e=>onConvert({id:'download:'+d.id,name:d.name},e.currentTarget)}><ScanLine size={14}/></button>}{d.status==='complete'&&<IconButton name="arrow" label={`Open ${d.name}`} onClick={()=>void run('downloads.open',{id:d.id})}/>}<IconButton name="shelf" label={`Show ${d.name} in folder`} onClick={()=>void run('downloads.reveal',{id:d.id})}/></article>):<Empty icon="download" title="No recent downloads" detail="Browser downloads appear here automatically."/>}</div>{data.error&&<p className="activity-error">{data.error}</p>}</section>;
}
export function ClosedIndicator({state}:{state:AppState}){const s=state.settings,choice=String(s.closedIndicator||'auto');const activeTask=state.timer.tasks.find(t=>t.id===state.timer.activeTaskId&&!t.done);if(choice==='none')return null;if(choice==='task')return <span className="closed-task" title={activeTask?.text}><I name="list" size={14}/><span>{activeTask?.text||'No task'}</span></span>;if(choice==='cpu'||choice==='memory'){const value=state.stats?(choice==='cpu'?state.stats.cpu:state.stats.memoryUsed/state.stats.memoryTotal*100):null;return <span className="closed-usage"><I name={choice} size={13}/>{value===null?'—':Math.round(value)+'%'}</span>;}return state.timer.running&&choice==='auto'?<I name="focus" size={16}/>:state.stats?.battery!=null?<BatteryRing percent={state.stats.battery} charging={state.stats.charging}/>:null;}
export function PrivacyDots({state}:{state:AppState}){return state.settings.privacyDots!==false&&state.privacy&&(state.privacy.camera||state.privacy.microphone)?<span className="privacy-dots">{state.privacy.camera&&<i className="camera" title="Camera in use" aria-label="Camera in use"/>}{state.privacy.microphone&&<i className="microphone" title="Microphone in use" aria-label="Microphone in use"/>}</span>:null;}
