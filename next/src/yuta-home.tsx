// Personal Home (640x330 panel, 608x255 body): compact media, grouped connections, one row of pinned apps,
// an inline clipboard and the companion file pocket. Everything shown comes from AppState; a null service is
// shown as unavailable rather than guessed. Files dropped anywhere on Home go to the pocket (shelf).
import React,{useCallback,useEffect,useRef,useState} from 'react';
import type {AppState,ClipboardItem,Command,QuickApp,Tab} from './contract';
import {I,IconButton,Seek} from './components';
import type {IconName} from './components';
import {Companion,type CompanionMood} from './companion';
import {sourceName} from './media/sources';
import {songStyle,useArtworkPalette} from './media/palette';
import {CompactSpectrum} from './spectrum';
import {ArrowUpRight,ChevronRight,FileText,Image as ImageGlyph} from 'lucide-react';
import './yuta-home.css';

type Run=(name:Command,args?:unknown)=>Promise<unknown>;
export type YutaHomeProps={state:AppState;run:Run;select:(tab:Tab)=>void};

const CLIP_PAGE_SIZE=40;
const CHEW_MS=1320,HAPPY_MS=1700;

export function YutaHome({state,run,select}:YutaHomeProps){
  const pocket=usePocket();
  return <div className={`yh ${pocket.phase!=='idle'?'is-pocketing':''}`} {...pocket.dropHandlers}>
    <div className="yh-left">
      <Connections state={state} run={run} select={select}/>
      <PinnedApps apps={state.quickApps} run={run}/>
      <CompactMedia state={state} run={run} select={select}/>
    </div>
    <InlineClipboard state={state} run={run}/>
    <Pocket state={state} select={select} phase={pocket.phase} lastName={pocket.lastName}/>
  </div>;
}

/* ---------- media ---------- */
function CompactMedia({state,run,select}:YutaHomeProps){
  const m=state.media;const palette=useArtworkPalette(m?.artwork);const [now,setNow]=useState(Date.now());
  useEffect(()=>{if(!m?.playing)return;const t=setInterval(()=>setNow(Date.now()),250);return()=>clearInterval(t);},[m?.playing]);
  const position=m?Math.min(m.duration||Infinity,m.position+(m.playing?Math.max(0,now-m.updatedAt)/1000:0)):0;
  return <section className={`yh-media card ${m?.playing?'is-playing':''} ${m?'has-track':'is-empty'}`} style={songStyle(palette)} aria-label="Now playing">
    {m?.artwork&&<div className="yh-wash" style={{backgroundImage:`url("${m.artwork}")`}} aria-hidden="true"/>}
    <button type="button" className="yh-track" onClick={()=>select('media')} aria-label={m?`Open Media: ${m.title}${m.artist?` by ${m.artist}`:''}`:'Open Media'}>
      <span className="yh-art">{m?.artwork?<img src={m.artwork} alt=""/>:<I name="musicNotes" size={20}/>}</span>
      <span className="yh-track-text"><strong title={m?.title}>{m?.title||'Not playing'}</strong><span title={m?.artist}>{m?m.artist||m.album||'Unknown artist':'Play something to see it here'}</span></span>
      {m?.playing&&state.settings.musicVisualizer&&<CompactSpectrum levels={state.audio?.levels} width={43} height={22} tint={palette.accent}/>}
    </button>
    <Seek wave={!!m?.playing&&!!state.settings.musicVisualizer} position={position} duration={m?.duration||0} onSeek={value=>void run('media.seek',{position:value})} disabled={!m?.canSeek}/>
    <div className="yh-transport">
      <span className="yh-source" title={m?sourceName(m.source,m.title):undefined}>{m?sourceName(m.source,m.title):''}</span>
      <div className="yh-transport-keys">
        <IconButton name="previous" label="Previous track" disabled={!m} onClick={()=>void run('media.previous')}/>
        <IconButton name={m?.playing?'pause':'play'} label={m?.playing?'Pause':'Play'} className="play-button" disabled={!m} onClick={()=>void run('media.playPause')}/>
        <IconButton name="next" label="Next track" disabled={!m} onClick={()=>void run('media.next')}/>
      </div>
      <SoundButton audio={state.audio} run={run}/>
    </div>
  </section>;
}
function SoundButton({audio,run}:{audio:AppState['audio'];run:Run}){
  if(!audio)return <IconButton name="volume" label="Sound unavailable" className="yh-sound" disabled/>;
  const out=shortOutput(audio.output);
  return <IconButton name={audio.muted?'mute':audio.volume<34?'volumeLow':'volume'} label={audio.muted?`Unmute ${out}`:`Mute ${out}`} active={audio.muted} className="yh-sound" onClick={()=>void run('audio.mute')}/>;
}

/* ---------- connections ---------- */
type Link={key:string;name:string;icon:IconName;on:boolean|null;value:string;toggle:()=>void;toggleLabel:string;open:()=>void;openLabel:string};
function Connections({state,run,select}:YutaHomeProps){
  const wifi=state.wifi,bt=state.bluetooth;
  const btConnected=bt?.devices.filter(d=>d.connected)||[];
  const links:Link[]=[
    {key:'wifi',name:'Wi-Fi',icon:'wifi',on:wifi?wifi.enabled:null,
      value:!wifi?'Unavailable':!wifi.enabled?'Off':wifi.connected?(wifi.name||'Connected'):'Not connected',
      toggle:()=>void run('wifi.toggle'),toggleLabel:wifi?.enabled?'Turn Wi-Fi off':'Turn Wi-Fi on',
      open:()=>void run('utility.open',{target:'wifiSettings'}),openLabel:'Wi-Fi settings'},
    {key:'bluetooth',name:'Bluetooth',icon:'bluetooth',on:bt?bt.enabled:null,
      value:!bt?'Unavailable':!bt.enabled?'Off':btConnected.length===1?btConnected[0].name:btConnected.length?`${btConnected.length} connected`:'On',
      toggle:()=>void run('bluetooth.toggle'),toggleLabel:bt?.enabled?'Turn Bluetooth off':'Turn Bluetooth on',
      open:()=>select('bluetooth'),openLabel:'Bluetooth devices'},
  ];
  return <section className="yh-links card" aria-label="Connections">
    {links.map(l=><div key={l.key} className={`yh-link ${l.on===null?'is-unavailable':l.on?'is-on':'is-off'}`}>
      <button type="button" className="yh-link-toggle" aria-pressed={l.on===null?undefined:l.on} aria-label={l.on===null?`${l.name} unavailable`:l.toggleLabel} title={l.on===null?`${l.name} unavailable`:l.toggleLabel} disabled={l.on===null} onClick={l.toggle}><I name={l.icon} size={15}/></button>
      <button type="button" className="yh-link-text" onClick={l.open} aria-label={`${l.openLabel}: ${l.value}`} title={l.openLabel}><b>{l.name}</b><span>{l.value}</span><ChevronRight size={12} aria-hidden/></button>
    </div>)}
  </section>;
}
function shortOutput(name:string){return (name||'Output').replace(/^(Speakers|Headphones|Headset)\s*\((.*)\)$/,'$2').replace(/\s*\(.*?\)\s*$/,'')||name;}

/* ---------- pinned apps ---------- */
// One row of six. The pencil switches the same row into edit mode (no extra row, no app list): an occupied or
// missing slot is replaced through the native picker (apps.browse) or cleared (apps.remove); an empty slot always
// browses. Escape or the check button leaves edit mode and returns focus to the pencil.
function PinnedApps({apps,run}:{apps:AppState['quickApps'];run:Run}){
  const slots:(QuickApp|null)[]=Array.from({length:6},(_,i)=>apps?.[i]??null);
  const [editing,setEditing]=useState(false);
  const toggle=useRef<HTMLButtonElement>(null);const slotEls=useRef<(HTMLButtonElement|null)[]>([]);
  useEffect(()=>{if(!apps?.some(Boolean))setEditing(false);},[apps]);
  const finish=()=>{setEditing(false);toggle.current?.focus();};
  const browse=(i:number)=>void run('apps.browse',{index:i});
  // After a removal the slot becomes an empty "+" button; keep keyboard focus on that slot.
  const remove=(i:number)=>void run('apps.remove',{index:i}).then(()=>requestAnimationFrame(()=>slotEls.current[i]?.focus()));
  const glyph=(app:QuickApp)=>app.icon?<img src={app.icon} alt=""/>:app.kind==='website'||app.kind==='folder'?<I name={app.kind==='website'?'network':'shelf'} size={18}/>:<span className="yh-monogram" aria-hidden>{app.name.slice(0,1).toUpperCase()}</span>;
  return <nav className={`yh-apps card ${editing?'is-editing':''}`} aria-label={editing?'Pinned apps, editing':'Pinned apps'}
    onKeyDown={e=>{if(editing&&e.key==='Escape'){e.preventDefault();e.stopPropagation();finish();}}}>
    <div className="yh-app-slots">
      {slots.map((app,i)=>!app
        ?<button type="button" key={i} ref={el=>{slotEls.current[i]=el;}} className="yh-app is-empty" title="Pin an app" aria-label={`Pin an app to slot ${i+1}`} disabled={!apps} onClick={()=>browse(i)}><I name="plus" size={13}/></button>
        :editing
          ?<span key={i} className={`yh-app-edit ${app.available===false?'is-missing':''}`}>
            <button type="button" ref={el=>{slotEls.current[i]=el;}} className="yh-app" title={`Replace ${app.name}`} aria-label={`Replace ${app.name}${app.available===false?' (not found)':''} in slot ${i+1}`} onClick={()=>browse(i)}>{glyph(app)}</button>
            <button type="button" className="yh-app-remove" title={`Remove ${app.name}`} aria-label={`Remove ${app.name} from slot ${i+1}`} onClick={()=>remove(i)}><I name="close" size={9}/></button>
          </span>
          :<button type="button" key={i} ref={el=>{slotEls.current[i]=el;}} className={`yh-app ${app.available===false?'is-missing':''}`} title={app.available===false?`${app.name} (not found)`:app.name} aria-label={`Open ${app.name}`} disabled={app.available===false} onClick={()=>void run('apps.open',{index:i})}>{glyph(app)}</button>)}
    </div>
    <button type="button" ref={toggle} className="yh-apps-edit" aria-pressed={editing} disabled={!apps||!slots.some(Boolean)}
      aria-label={!apps?'Pinned apps unavailable':editing?'Done editing pinned apps':'Edit pinned apps'} title={editing?'Done':'Edit pinned apps'}
      onClick={()=>editing?finish():setEditing(true)}><I name={editing?'check':'edit'} size={12}/></button>
  </nav>;
}

/* ---------- clipboard ---------- */
// The row itself pastes into the composer that was focused before the island opened (clipboard.paste copies the
// item, collapses, refocuses that window and sends Ctrl+V). Pin is always visible;
// Delete appears on hover/focus. Render older history in batches while scrolling.
function InlineClipboard({state,run}:{state:AppState;run:Run}){
  const [visibleCount,setVisibleCount]=useState(CLIP_PAGE_SIZE);
  const items=state.clipboard.slice(0,visibleCount);
  const [pasted,setPasted]=useState('');const timer=useRef<ReturnType<typeof setTimeout>>();
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  const paste=useCallback((item:ClipboardItem)=>{void run('clipboard.paste',{id:item.id}).then(()=>{setPasted(item.id);clearTimeout(timer.current);timer.current=setTimeout(()=>setPasted(''),1300);});},[run]);
  return <section className="yh-clips card" aria-labelledby="yh-clips-title">
    <header title="Copies stay for 7 days. Pinned items stay until you unpin them."><h2 id="yh-clips-title">Clipboard</h2>{state.clipboard.length>0&&<small>{state.clipboard.length}</small>}<span className="yh-clip-retention">7 days</span></header>
    {items.length?<ul className="yh-clip-list scroll" aria-label="Recent clipboard items" onScroll={e=>{const el=e.currentTarget;if(el.scrollHeight-el.scrollTop-el.clientHeight<80)setVisibleCount(count=>Math.min(state.clipboard.length,count+CLIP_PAGE_SIZE));}}>
      {items.map(item=><ClipRow key={item.id} item={item} pasted={pasted===item.id} paste={paste} run={run}/>)}
      {items.length<state.clipboard.length&&<li className="yh-clip-more"><button type="button" onClick={()=>setVisibleCount(count=>count+CLIP_PAGE_SIZE)}>Show older copies</button></li>}
    </ul>:<div className="yh-clips-empty"><I name="clipboard" size={18}/><strong>Copy something</strong><span>{state.settings.clipboardCapture===false?'Clipboard capture is paused.':'It appears here, ready to paste.'}</span></div>}
  </section>;
}
function ClipRow({item,pasted,paste,run}:{item:ClipboardItem;pasted:boolean;paste:(item:ClipboardItem)=>void;run:Run}){
  const text=item.text.replace(/\s+/g,' ').trim();
  const short=item.kind==='image'?'image':item.kind==='color'?item.text.toUpperCase():text.length>40?`${text.slice(0,40)}…`:text||'empty text';
  const kind=item.kind==='image'?`Image${item.width&&item.height?` · ${item.width}×${item.height}`:''}`:item.kind==='link'?linkHost(item.text):item.kind==='color'?'Color':'Text';
  const pasteLabel=`Paste ${item.kind==='image'?'image':item.kind==='text'?short:`${item.kind} ${short}`} into the previous app`;
  return <li data-clip={item.id} className={`yh-clip kind-${item.kind} ${item.pinned?'is-pinned':''} ${pasted?'is-pasted':''}`}>
    <button type="button" className="yh-clip-main" onClick={()=>paste(item)} aria-label={pasteLabel} title="Paste into the previous app">
      {item.kind==='image'?<span className="yh-thumb">{item.preview?<img src={item.preview} alt=""/>:<I name="image" size={15}/>}</span>
        :item.kind==='color'?<span className="yh-thumb yh-swatch" style={{background:item.text}}/>
        :item.kind==='link'?<span className="yh-thumb yh-glyph"><I name="network" size={13}/></span>:null}
      <span className="yh-clip-text">
        {item.kind==='image'?<b>{kind}</b>:item.kind==='color'?<b>{item.text.toUpperCase()}</b>:<span className="yh-excerpt">{text.slice(0,180)||' '}</span>}
        <small>{pasted?<><I name="check" size={10}/>Pasted</>:<>{item.pinned&&<I name="pin" size={9}/>}{item.kind==='image'||item.kind==='color'?ago(item.createdAt):`${kind} · ${ago(item.createdAt)}`}</>}</small>
      </span>
    </button>
    <div className="yh-clip-actions">
      <IconButton name="delete" label={`Delete ${short} from clipboard history`} className="yh-delete" onClick={()=>void run('clipboard.remove',{id:item.id})}/>
      <button type="button" className={`icon-button yh-clip-pin ${item.pinned?'active':''}`} aria-label={`${item.pinned?'Unpin':'Pin'} ${short}`} aria-pressed={item.pinned} title={item.pinned?'Unpin — expires 7 days after copying':'Pin — keep until unpinned'} onClick={()=>void run('clipboard.pin',{id:item.id})}><I name="pin" size={14}/></button>
    </div>
  </li>;
}
function linkHost(value:string){try{return new URL(value.trim()).hostname.replace(/^www\./,'');}catch{return 'Link';}}
function ago(time:number){
  const s=Math.max(0,(Date.now()-time)/1000);
  if(s<45)return 'now';if(s<3600)return `${Math.round(s/60)}m`;if(s<86400)return `${Math.round(s/3600)}h`;
  return new Date(time).toLocaleDateString([],{weekday:'short'});
}

/* ---------- pocket ---------- */
type Phase=CompanionMood;
function usePocket(){
  const [phase,setPhase]=useState<Phase>('idle');const [lastName,setLastName]=useState('');
  const busy=useRef(false);const timers=useRef<ReturnType<typeof setTimeout>[]>([]);
  const clear=()=>{timers.current.forEach(clearTimeout);timers.current=[];};
  useEffect(()=>clear,[]);
  const later=(ms:number,fn:()=>void)=>{timers.current.push(setTimeout(fn,ms));};
  const hasFiles=(e:React.DragEvent)=>Array.from(e.dataTransfer.types).includes('Files');
  const over=(e:React.DragEvent)=>{if(!hasFiles(e))return;e.preventDefault();e.dataTransfer.dropEffect='copy';if(!busy.current&&phase!=='anticipate'){clear();setPhase('anticipate');}};
  const leave=(e:React.DragEvent)=>{if(busy.current||e.currentTarget.contains(e.relatedTarget as Node|null))return;setPhase(p=>p==='anticipate'?'idle':p);};
  const drop=(e:React.DragEvent)=>{
    if(!hasFiles(e))return;e.preventDefault();
    const files=Array.from(e.dataTransfer.files);
    if(!files.length||busy.current){if(!busy.current)setPhase('idle');return;}
    const add=window.notch?.addDroppedFiles;
    // Errors surface through the app's unhandled-rejection toast, like the Drop Shelf.
    if(!add){setPhase('idle');void Promise.reject(new Error('The file pocket is not available here'));return;}
    busy.current=true;clear();setLastName(files.length===1?files[0].name:`${files.length} files`);setPhase('chew');
    const started=performance.now();
    void add(files).then(result=>{
      if(!result.ok)throw new Error(result.error||'Those files could not be added');
      later(Math.max(0,CHEW_MS-(performance.now()-started)),()=>{setPhase('happy');later(HAPPY_MS,()=>{busy.current=false;setPhase('idle');});});
    }).catch(error=>{busy.current=false;clear();setPhase('idle');throw error;});
  };
  return {phase,lastName,dropHandlers:{onDragEnter:over,onDragOver:over,onDragLeave:leave,onDrop:drop}};
}
function Pocket({state,select,phase,lastName}:{state:AppState;select:(tab:Tab)=>void;phase:Phase;lastName:string}){
  const count=state.shelf.length;const recent=state.shelf.slice(-2).reverse();
  const enabled=state.settings.companionEnabled!==false;
  // The companion is drawn at the stage height (72–128 px), so the top layout and the shorter side layout both fit.
  const stage=useRef<HTMLSpanElement>(null);const [fit,setFit]=useState(128);
  useEffect(()=>{const el=stage.current;if(!el||typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(([entry])=>setFit(Math.max(72,Math.min(128,Math.floor(entry.contentRect.height)))));
    observer.observe(el);return()=>observer.disconnect();},[]);
  const line=phase==='anticipate'?'Let go to keep it':phase==='chew'?'Keeping it close…':phase==='happy'?(lastName?`Kept ${lastName}`:'Saved in Files'):count?'Open Files':'Drop files here';
  return <button type="button" className={`yh-pocket card is-${phase}`} onClick={()=>select('shelf')} aria-label={`Files, ${count} ${count===1?'file':'files'}. Drop files on Home to keep them here.`}>
    <span className="yh-pocket-head"><b>Files</b>{count>0&&<small>{count}</small>}<ArrowUpRight size={13} aria-hidden/></span>
    {recent.length>0&&<span className="yh-pocket-files" aria-hidden="true">{recent.map(f=>{
      const image=/^\.?(png|jpe?g|gif|webp|bmp|heic)$/i.test(f.kind);
      const Glyph=image?ImageGlyph:FileText;
      return <span key={f.id} title={f.name} className={image?'is-image':''}><Glyph size={12}/><span>{f.name}</span></span>;
    })}</span>}
    <span className="yh-pocket-stage" ref={stage}>{enabled?<Companion character={state.settings.companion as string} mood={phase} size={fit} label=""/>:<span className="yh-pocket-well"><I name="shelf" size={26}/></span>}</span>
    <span className="yh-pocket-line" aria-live="polite" title={line}>{line}{count>0&&phase==='idle'&&<ChevronRight size={11} aria-hidden/>}</span>
  </button>;
}
