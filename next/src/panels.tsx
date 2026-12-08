import {NotificationInbox} from './notification-inbox';
import {RecentDownloads} from './activity';
import {YutaHome} from './yuta-home';
import {AgentPanel} from './agents';
import {WeatherWorkspace} from './weather';
import {FocusWorkspace} from './focus';
import {ClipboardWorkspace} from './clipboard';
import {ListeningRoom} from './media/ListeningRoom';
import './capture.css';
import {PhoneLinkPanel} from './phone';
import {liveVoice} from './live-audio';
import {VoiceGate} from './voice-gate';
import React,{useState,useEffect,useRef,useLayoutEffect} from 'react';
import type {AppState,Command,Tab} from './contract';
import {I,IconButton,Empty,Segments,ClockTime,Seek,bytes,WeatherIcon,weatherLabel} from './components';
type Run=(name:Command,args?:unknown)=>Promise<unknown>;
export type PanelProps={state:AppState;run:Run;select:(tab:Tab)=>void};
export function Mixer({state,run}:PanelProps){return <section className="mixer-panel"><div className="panel-title"><strong>Volume mixer</strong><button className="text-button subdued" onClick={()=>void run('utility.open',{target:'audioSettings'})}>Sound settings <I name="arrow" size={12}/></button></div><label className="output-selector card"><I name="audio"/><select aria-label="Audio output" value={state.audio?.devices.find(d=>d.active)?.id||''} disabled={!state.audio} onChange={e=>void run('audio.output',{id:e.target.value})}>{state.audio?.devices.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label><ControlSlider name="volume" label="Master volume" value={state.audio?.volume??null} change={volume=>run('audio.volume',{volume})}/><div className="mixer-list scroll">{state.mixer.length?state.mixer.map(s=><div className="mixer-session" key={s.id}><IconButton name={s.muted?'mute':'volume'} label={`${s.muted?'Unmute':'Mute'} ${s.name}`} onClick={()=>void run('audio.sessionMute',{id:s.id})}/><ControlSlider name="volume" label={s.name} value={s.volume} change={volume=>run('audio.sessionVolume',{id:s.id,volume})}/><i className={s.active?'session-active':''}/></div>):<Empty icon="mixer" title="No app audio sessions" detail="Apps appear here when they open an audio stream."/>}</div></section>;}
export function MediaCard({state,run,full=false}:{state:AppState;run:Run;full?:boolean}){
 const m=state.media;const [now,setNow]=useState(Date.now());useEffect(()=>{if(!m?.playing)return;const t=setInterval(()=>setNow(Date.now()),250);return()=>clearInterval(t);},[m?.playing]);
 const position=m?Math.min(m.duration,m.position+(m.playing?Math.max(0,now-m.updatedAt)/1000:0)):0;
 return <div className={`media-card card ${full?'full-media':''}`}>
  {m?.artwork&&<div className="album-wash" style={{backgroundImage:`url(${m.artwork})`}}/>}
  <div className="track"><div className="artwork">{m?.artwork?<img src={m.artwork} alt="Album cover"/>:<I name="musicNotes" size={full?40:22}/>}</div><div className="track-text"><strong title={m?.title}>{m?.title||'Not playing'}</strong><span title={m?.artist}>{m?.artist||(full?'Choose something you love':'Play something to see it here')}</span></div></div>
  <Seek position={position} duration={m?.duration||0} onSeek={position=>void run('media.seek',{position})} disabled={!m?.canSeek}/>
  <div className="transport"><IconButton name="previous" label="Previous track" disabled={!m} onClick={()=>void run('media.previous')}/><IconButton name={m?.playing?'pause':'play'} label={m?.playing?'Pause':'Play'} className="play-button" disabled={!m} onClick={()=>void run('media.playPause')}/><IconButton name="next" label="Next track" disabled={!m} onClick={()=>void run('media.next')}/></div>
 </div>;
}
export function Home(props:PanelProps){return <YutaHome {...props}/>;}

export function Media({state,run}:PanelProps){return <ListeningRoom state={state} run={run}/>;}

export function Controls({state,run}:PanelProps){
 return <div className="controls">
  <div className="control-tiles">
   <button className={`card ${state.audio?.muted?'is-on':''}`} disabled={!state.audio} aria-pressed={state.audio?.muted??false} onClick={()=>void run('audio.mute')}>
    <span className="control-disc"><I name={state.audio?.muted?'mute':'volume'} size={16}/></span><span className="control-tile-copy"><strong>Mute</strong><small>{state.audio?(state.audio.muted?'On':'Off'):'Unavailable'}</small></span>
   </button>
   <button className="card" onClick={()=>void run('utility.open',{target:'displaySettings'})}><span className="control-disc"><I name="night" size={16}/></span><span className="control-tile-copy"><strong>Night light</strong><small>Windows settings</small></span></button>
   <button className="card" onClick={()=>void run('utility.open',{target:'focusSettings'})}><span className="control-disc"><I name="focusMode" size={16}/></span><span className="control-tile-copy"><strong>Focus</strong><small>Windows settings</small></span></button>
  </div>
  <ControlSlider filled name="brightness" label="Brightness" value={state.brightness} change={value=>run('brightness.set',{value})}/>
  <ControlSlider filled name="volume" label="Volume" value={state.audio?.volume??null} change={volume=>run('audio.volume',{volume})}/>
 </div>;
}
export function ControlSlider({name,label,value,change,filled=false}:{name:'brightness'|'volume';label:string;value:number|null;change:(n:number)=>Promise<unknown>;filled?:boolean}){
 const [local,setLocal]=useState<number|null>(null);const revision=useRef(0);
 useEffect(()=>setLocal(null),[value]);
 const percentage=Math.max(0,Math.min(100,local??value??0));
 const commit=async(next:number)=>{
  const request=++revision.current;
  try{await change(next);}catch(error){
   // Keep a newer drag intact if an older request fails after it has started.
   if(revision.current===request)setLocal(null);
   throw error;
  }
 };
 const cancel=()=>{revision.current++;setLocal(null);};
 const slider=<input type="range" aria-label={label} min="0" max="100" value={percentage} disabled={value===null}
  onChange={e=>{revision.current++;setLocal(+e.target.value);}}
  onPointerUp={e=>void commit(+e.currentTarget.value)} onPointerCancel={cancel}
  onKeyUp={e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key))void commit(+e.currentTarget.value);}}
  style={{'--fill':`${percentage}%`} as React.CSSProperties}/>;
 if(filled)return <label className={`control-fill card ${value===null?'unavailable':''}`} style={{'--fill':`${percentage}%`} as React.CSSProperties}>
  <i className="control-fill-level" aria-hidden="true"/>
  <span className="control-fill-copy"><I name={name==="volume"?(percentage===0?"mute":percentage<50?"volumeLow":"volume"):name} size={16}/><span>{label}</span><b style={{opacity:percentage>=86?.9:.7}}>{value===null?'?':`${Math.round(percentage)}%`}</b></span>
  {slider}
 </label>;
 return <label className="control-slider card"><I name={name} size={18}/><span>{label}</span>{slider}<b>{value===null?'?':`${Math.round(percentage)}%`}</b></label>;
}
export function BluetoothPanel({state,run}:PanelProps){
 const b=state.bluetooth;
 return <section className="bluetooth-panel">
  <div className="bluetooth-heading card"><span className="bluetooth-disc"><I name="bluetooth" size={15}/></span><div className="bluetooth-heading-copy"><strong>Bluetooth <em>{b?(b.enabled?'On':'Off'):'Unavailable'}</em></strong><small>{b?(b.enabled?'Paired devices':'Bluetooth is turned off'):'Windows Bluetooth is unavailable'}</small></div><IconButton name="reset" label="Refresh Bluetooth devices" onClick={()=>void run('bluetooth.refresh')}/><IconButton name="settings" label="Bluetooth settings" onClick={()=>void run('bluetooth.settings')}/><button role="switch" className={`toggle bluetooth-toggle ${b?.enabled?'on':''}`} aria-checked={b?.enabled??false} aria-label="Bluetooth power" disabled={!b} onClick={()=>void run('bluetooth.toggle')}><span/></button></div>
  <div className="bluetooth-devices"><div className="device-list-heading"><strong>Saved devices</strong><span>{b?`${b.devices.length} paired`:"Unavailable"}</span></div>
  <div className="device-list scroll">{b?.devices.length?b.devices.map(d=><div className="device-card card" key={d.id}><div className={`device-mark ${d.connected?"connected":""}`}><I name="audio" size={14}/></div><div><strong>{d.name}</strong><span>{d.connected?'Connected':'Paired'}{d.battery!==null?` · ${d.battery}%`:''}</span></div><button className="text-button device-manage" onClick={()=>void run('bluetooth.settings')}>Manage <I name="arrow" size={11}/></button></div>):<Empty icon="bluetooth" title={!b?'Bluetooth unavailable':b.enabled?'No paired devices':'Bluetooth is off'} detail="Pair a device in Windows settings"/>}</div></div>
 </section>;
}
export function ClipboardPanel({state,run}:PanelProps){return <ClipboardWorkspace state={state} run={run}/>;}

export function Focus({state,run}:PanelProps){return <FocusWorkspace state={state} run={run}/>;}

export function Weather({state,run}:PanelProps){return <WeatherWorkspace state={state} run={run}/>;}

export function Stats({state,run}:PanelProps){
 const s=state.stats;const hidden=Array.isArray(state.settings.hiddenStats)?state.settings.hiddenStats:[];
 const rows=[
  {icon:'cpu',title:'CPU',value:s?`${Math.round(s.cpu)}%`:'—',sub:'',percent:s?.cpu,color:'#5ac8fa'},
  {icon:'memory',title:'Memory',value:s?bytes(s.memoryUsed):'—',sub:s?`of ${bytes(s.memoryTotal)}`:'',percent:s&&s.memoryTotal>0?s.memoryUsed/s.memoryTotal*100:0,color:'#bf5af2'},
  {icon:'network',title:'Network',value:s?`↓ ${bytes(s.down)}/s`:'—',sub:s?`↑ ${bytes(s.up)}/s`:'',color:'#30d158'},
  {icon:'storage',title:'Storage',value:s?`${bytes(s.storageFree)} free`:'—',sub:s?`of ${bytes(s.storageTotal)}`:'',percent:s&&s.storageTotal>0?100-s.storageFree/s.storageTotal*100:0,color:'#ff9f0a'},
  {icon:'battery',title:'Battery',value:s?.battery!=null?`${s.battery}%`:'—',sub:s?.battery==null?'Unavailable':s.charging?'Charging':'On battery',percent:s?.battery??0,color:'#34c759'},
  {icon:'uptime',title:'Uptime',value:s?`${Math.floor(s.uptime/86400)}d ${Math.floor(s.uptime%86400/3600)}h`:'—',sub:'since last restart',color:'#ffd60a'}
 ] as const;
 const history=(s?.cpuHistory||[]).slice(-40);
 const cpuLine=history.map((value,i)=>`${99-(history.length-1-i)*98/39},${17-Math.max(0,Math.min(100,value))*.16}`).join(' ');
 return <section className="stats-panel"><div className="stats-grid" style={{gridTemplateColumns:`repeat(${Math.min(3,Math.max(1,rows.filter(r=>!hidden.includes(r.icon)&&(r.icon!=='battery'||s?.battery!=null)).length))},minmax(0,1fr))`}}>{rows.filter(r=>!hidden.includes(r.icon)&&(r.icon!=='battery'||s?.battery!=null)).map(r=>{
  const level='percent'in r?Math.max(0,Math.min(100,r.percent||0)):0;
  const color=level>=85&&r.icon!=='battery'?'#ff453a':r.color;
  return <div className="stat-card card" key={r.title}><small><I name={r.icon==="network"?"down":r.icon} style={{color:r.color}}/>{r.title}</small><strong>{r.value}</strong>{r.icon==='cpu'?<svg className="cpu-sparkline" viewBox="0 0 100 18" preserveAspectRatio="none" role="img" aria-label="Recent CPU usage"><polyline points={cpuLine} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round"/>{history.length===1&&<circle cx="99" cy={17-Math.max(0,Math.min(100,history[0]))*.16} r=".75" fill={color}/>}</svg>:'percent'in r?<div className="meter"><i style={{width:`${level}%`,background:color}}/></div>:null}{r.icon!=='cpu'&&<span>{r.sub}</span>}</div>;
 })}</div><button className="small-button task-manager" onClick={()=>void run('utility.open',{target:'taskManager'})}><I name="stats"/>Open Task Manager</button></section>;
}
export function Teleprompter({state,run}:PanelProps){
 const [voice,setVoice]=useState(false),[speaking,setSpeaking]=useState(false);const gate=useRef(new VoiceGate());
 const [playing,setPlaying]=useState(false),[editing,setEditing]=useState(false),[script,setScript]=useState(state.teleprompter.script),[wpm,setWpm]=useState(state.teleprompter.wpm),[progress,setProgress]=useState(0),[offset,setOffset]=useState(0);
 const paragraphs=useRef<HTMLDivElement>(null),clock=useRef(0);
 useEffect(()=>{if(!editing){setScript(state.teleprompter.script);setWpm(state.teleprompter.wpm);}},[state.teleprompter.script,state.teleprompter.wpm,editing]);
 const words=script.split(/\s+/).filter(Boolean),lines=script.split(/\n+/).filter(Boolean),duration=Math.max(1,words.length/wpm*60);
 let cumulative=0;const ends=lines.map(line=>{cumulative+=line.split(/\s+/).filter(Boolean).length;return cumulative/Math.max(1,words.length);});
 const current=Math.max(0,Math.min(lines.length-1,ends.findIndex(n=>n>progress)===-1?lines.length-1:ends.findIndex(n=>n>progress)));
 useLayoutEffect(()=>{const p=paragraphs.current?.children[current] as HTMLElement|undefined,next=paragraphs.current?.children[current+1] as HTMLElement|undefined;if(p){const from=current?ends[current-1]:0,fraction=Math.max(0,Math.min(1,(progress-from)/Math.max(.00001,ends[current]-from)));setOffset(p.offsetTop+(next?next.offsetTop-p.offsetTop:0)*fraction);}},[progress,current,script,editing]);
 useEffect(()=>{if(!playing)return;gate.current.reset();clock.current=performance.now();const id=setInterval(()=>{const now=performance.now(),elapsed=(now-clock.current)/1000;clock.current=now;const level=liveVoice().at(-1)||0;const talking=!voice||gate.current.update(level,now);setSpeaking(talking);if(talking)setProgress(p=>Math.min(1,p+elapsed/duration));},50);return()=>clearInterval(id);},[playing,duration,voice]);
 useEffect(()=>{if(progress>=1)setPlaying(false);},[progress]);
 useEffect(()=>{if(!playing||!voice)return;let live=true;void run('teleprompter.voice',{enabled:true}).catch(()=>{if(live)setPlaying(false);});return()=>{live=false;void run('teleprompter.voice',{enabled:false});};},[playing,voice,run]);
 const pace=(value:number)=>{setWpm(value);void run('teleprompter.save',{script,wpm:value});};
 const jump=(delta:number)=>{const line=Math.max(0,Math.min(lines.length-1,current+delta));setProgress(line===0?0:Math.min(1,(ends[line-1]||0)+.000001));};
 return <div className="prompter" onKeyDown={e=>{if(editing||(e.target as HTMLElement).matches('input,textarea,select'))return;if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();jump(e.key==='ArrowUp'?-1:1);}}}><div className="panel-title"><strong>Teleprompter{voice&&playing&&<small className="voice-status">{speaking?'Following your voice':'Paused for your voice'}</small>}</strong><span>Line {lines.length?current+1:0} of {lines.length}</span></div>{editing?<div className="script-edit"><textarea aria-label="Teleprompter script" value={script} onChange={e=>setScript(e.target.value)}/><button className="primary" onClick={()=>void run('teleprompter.save',{script,wpm}).then(()=>{setEditing(false);setProgress(0);})}>Save script</button></div>:<><div className="script-window"><div ref={paragraphs} style={{position:'relative',transform:`translateY(${-offset}px)`}}>{lines.map((line,i)=><p className={i===current?'current':''} key={i}>{line}</p>)}</div></div><div className="prompter-controls"><IconButton name="mic" label={voice?'Use timed scrolling':'Follow my voice'} active={voice} onClick={()=>setVoice(!voice)}/><IconButton name="reset" label="Reset script" onClick={()=>{setPlaying(false);setProgress(0);}}/><IconButton name="up" label="Previous line" disabled={current===0} onClick={()=>jump(-1)}/><IconButton name="down" label="Next line" disabled={current>=lines.length-1} onClick={()=>jump(1)}/><button className="primary" disabled={!lines.length} onClick={()=>{if(progress>=1)setProgress(0);setPlaying(!playing);}}><I name={playing?'pause':'play'}/>{playing?'Pause':'Start'}</button><div className="pace"><IconButton name="minus" label="Slower" onClick={()=>pace(Math.max(30,wpm-10))}/><b>{wpm}<small>WPM</small></b><IconButton name="plus" label="Faster" onClick={()=>pace(Math.min(350,wpm+10))}/></div><IconButton className="script-edit-button" name="edit" label="Edit script" onClick={()=>{setPlaying(false);setEditing(true);}}/></div><Seek position={progress*duration} duration={duration} onSeek={n=>setProgress(n/duration)}/></>}</div>;
}
export function Capture({state,run}:PanelProps){
 const [systemAudio,setSystemAudio]=useState(true),[microphone,setMicrophone]=useState(false);const recording=state.recording;const active=recording&&['starting','recording','stopping'].includes(recording.status);
 return <div className="capture-grid"><section className="card"><strong><I name="camera"/>Screenshot</strong><div className="capture-actions"><button onClick={()=>void run('capture.screenshot',{mode:'full'})}><I name="monitor" size={20}/>Full screen</button><button onClick={()=>void run('capture.screenshot',{mode:'area'})}><I name="crop" size={20}/>Area</button></div><p>Saved to Pictures / Notch Screenshots and copied, ready to paste.</p></section><section className="card"><strong><I name="record" className="danger"/>Screen recording</strong>{active?<div className="recording-active"><span className="recording-dot"/><strong>{recording.status==='recording'?'Recording':recording.status==='starting'?'Preparing capture':'Saving recording'}</strong><span>{bytes(recording.bytes)}</span><button className="white-button" disabled={recording.status==='stopping'} onClick={()=>void run('capture.stop')}><I name="record"/>Stop</button><button className="small-button" onClick={()=>void run('capture.cancel')}>Discard</button></div>:<><div className="capture-actions"><button onClick={()=>void run('capture.record',{mode:'full',systemAudio,microphone})}><I name="monitor" size={20}/>Full screen</button><button onClick={()=>void run('capture.record',{mode:'area',systemAudio,microphone})}><I name="crop" size={20}/>Area</button></div><div className="recording-options"><label><input type="checkbox" checked={systemAudio} onChange={e=>setSystemAudio(e.target.checked)}/>System audio</label><label><input type="checkbox" checked={microphone} onChange={e=>setMicrophone(e.target.checked)}/>Microphone</label></div></>}{recording?.status==='complete'?<button className="recording-result" onClick={()=>void run('capture.reveal')}><I name="shelf"/>Show saved recording</button>:<p>{recording?.error||'Saved to Videos / Notch Recordings.'}</p>}</section></div>;
}
export function Shelf({state,run}:PanelProps){
 const [phone,setPhone]=useState(false),[source,setSource]=useState<'saved'|'downloads'>('saved');
 const share=async()=>{setPhone(true);if(state.shelf.length)await run('phone.offer',{ids:state.shelf.map(f=>f.id)});};
 return <section className="shelf" onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();}} onDrop={e=>{e.preventDefault();if(window.notch?.addDroppedFiles)void window.notch.addDroppedFiles(Array.from(e.dataTransfer.files)).then(r=>{if(!r.ok)throw new Error(r.error);setSource('saved');});}}>
 <div className="panel-title"><strong>Files</strong><Segments value={source} options={[{value:'saved',label:'Saved'},{value:'downloads',label:'Recent downloads'}]} onChange={setSource}/>{source==='saved'&&<><button className="small-button" onClick={()=>void share()}><I name="phone"/>Send to phone</button><IconButton name="copy" label="Copy all files" disabled={!state.shelf.length} onClick={()=>void run('shelf.copyAll')}/><IconButton name="delete" label="Clear shelf" disabled={!state.shelf.length} onClick={()=>void run('shelf.clear')}/><IconButton name="plus" label="Add files" onClick={()=>void run('shelf.add')}/></>}</div>
 {source==='downloads'?<RecentDownloads state={state} run={run}/>:<div className="shelf-files scroll">{state.shelf.length?state.shelf.map(f=><article className="shelf-file card" draggable onDragStart={e=>{e.preventDefault();void run('shelf.drag',{id:f.id});}} key={f.id}><button onClick={()=>void run('shelf.open',{id:f.id})}><I name="file" size={32}/><strong>{f.name}</strong><span>{bytes(f.size)}</span></button><div className="shelf-actions"><IconButton name="copy" label={`Copy ${f.name}`} onClick={()=>void run('shelf.copy',{id:f.id})}/><IconButton name="download" label={`Save ${f.name}`} onClick={()=>void run('shelf.save',{id:f.id})}/><IconButton name="close" label={`Remove ${f.name} from shelf`} onClick={()=>void run('shelf.remove',{id:f.id})}/></div></article>):<div className="shelf-empty"><Empty icon="shelf" title="A place for files in transit" detail="Drop files here, then drag them into another app."/><button className="small-button" onClick={()=>setPhone(true)}>Or get files from your phone <I name="phone"/></button></div>}</div>}
 {phone&&<PhoneLinkPanel state={state} run={run} close={()=>setPhone(false)}/>}</section>;
}
export function Stopwatch({state,run}:PanelProps){const [now,setNow]=useState(Date.now());useEffect(()=>{const id=setInterval(()=>setNow(Date.now()),80);return()=>clearInterval(id);},[]);const s=state.stopwatch;const elapsed=s.elapsed+(s.running?now-(s.startedAt||now):0);return <div className="stopwatch"><strong><ClockTime seconds={elapsed/1000}/><small>.{String(Math.floor(elapsed%1000/10)).padStart(2,'0')}</small></strong><div><IconButton name="reset" label="Reset stopwatch" onClick={()=>void run('stopwatch.reset')}/><IconButton name={s.running?'pause':'play'} label={s.running?'Pause stopwatch':'Start stopwatch'} className="play-button" onClick={()=>void run('stopwatch.toggle')}/></div></div>;}
export function Panel({tab,...props}:PanelProps&{tab:Tab}){switch(tab){case'notifications':return <NotificationInbox inbox={props.state.notificationInbox} receiving={props.state.settings.notificationPreviews===true && !['denied','permission-required','package-required'].includes(props.state.notificationAccess?.status??'')} onRead={id=>{void props.run('notifications.read',{id});}} onReadAll={()=>{void props.run('notifications.readAll');}} onSettings={()=>{void props.run('window.settings');}}/>;case'home':return<Home {...props}/>;case'media':return<Media {...props}/>;case'controls':return<Controls {...props}/>;case'bluetooth':return<BluetoothPanel {...props}/>;case'clipboard':return<ClipboardPanel {...props}/>;case'focus':return<Focus {...props}/>;case'weather':return<Weather {...props}/>;case'teleprompter':return<Teleprompter {...props}/>;case'capture':return<Capture {...props}/>;case'stats':return<Stats {...props}/>;case'shelf':return<Shelf {...props}/>;case'stopwatch':return<Stopwatch {...props}/>;case'mixer':return<Mixer {...props}/>;case'agents':return<AgentPanel state={props.state} run={props.run}/>;}}
