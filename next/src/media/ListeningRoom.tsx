// Listening room: the Now playing panel (620x290 notch geometry) and the fullscreen room.
// Data comes only from state.media, state.audio and state.lyrics (desktop/media-services.cjs).
import {liveLevels} from '../live-audio';
import React,{useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Check,ChevronDown,Maximize2,Music2,Pause,Play,RefreshCw,SkipBack,SkipForward,Volume2} from 'lucide-react';
import type {AppState,Media} from '../contract';
import type {AnyRun,LyricsState,RoomRun,RoomState} from './types';
import {EDGE_LIGHTS,LYRIC_STYLES,VISUALIZER_STYLES,readMediaPreferences,styleLabel,type MediaPreferences} from './prefs';
import {clamp01,formatTime,frameRate,lineEnd,lineIndexAt,playbackMs,useFrameLoop,useReducedMotion,useTicker,wordEnd,wordIndexAt} from './clock';
import {useArtworkPalette,type Palette} from './palette';
import {sourceName} from './sources';
import {Visualizer} from './Visualizer';
import {PlaybackTrace} from './PlaybackTrace';
import {LyricView,PlainLyrics,type Cursor} from './LyricStyles';
import './media.css';

export {readMediaPreferences,mediaDefaults,LYRIC_STYLES,VISUALIZER_STYLES,EDGE_LIGHTS} from './prefs';
export type {MediaPreferences,LyricStyle,VisualizerStyle,EdgeLight} from './prefs';
export type {LyricsState,LyricLine,LyricWord,LyricsStatus} from './types';

type Vars=React.CSSProperties&Record<`--${string}`,string|number>;
const SYNC_STEP=250;

/** True when the active output is one of the connected Bluetooth devices (both reported natively). */
export function isBluetoothOutput(state:AppState):boolean{
  const output=(state.audio?.devices.find(d=>d.active)?.name||state.audio?.output||'').toLowerCase();
  if(!output)return false;
  if(state.bluetooth?.devices.some(d=>d.connected&&d.name&&output.includes(d.name.toLowerCase())))return true;
  return /\bbluetooth\b|hands-free|\bairpods\b/.test(output);
}
const outputLabel=(name:string|undefined)=>(name||'').replace(/^Speakers \((.*)\)$/,'$1').replace(/^Headphones \((.*)\)$/,'$1')||'Audio output';

// ------------------------------------------------------------------------------------------------ pieces
function Marquee({text,className='',reduced}:{text:string;className?:string;reduced:boolean}){
  const box=useRef<HTMLSpanElement>(null);const [shift,setShift]=useState(0);
  useLayoutEffect(()=>{
    const el=box.current;if(!el)return;
    const measure=()=>{const inner=el.firstElementChild as HTMLElement|null;setShift(Math.max(0,(inner?.scrollWidth||el.scrollWidth)-el.clientWidth));};
    measure();const ro=new ResizeObserver(measure);ro.observe(el);return()=>ro.disconnect();
  },[text]);
  const moving=shift>4&&!reduced;
  return <span ref={box} className={`mr-marquee ${moving?'is-moving':''} ${className}`} title={text}>
    <span style={moving?{'--shift':`-${shift+2}px`,'--dur':`${Math.max(7,shift/18+5)}s`} as Vars:undefined}>{text}</span>
  </span>;
}
function MediaSeek({media,run,full}:{media:Media|null;run:RoomRun;full:boolean}){
  const [drag,setDrag]=useState<number|null>(null);
  const duration=media?.duration||0;const position=media?Math.min(duration||Infinity,playbackMs(media)/1000):0;
  const value=drag??position;const fill=duration?clamp01(value/duration)*100:0;
  const commit=(v:number)=>{setDrag(null);if(media?.canSeek)void run('media.seek',{position:v});};
  return <div className={`mr-seek ${full?'is-full':''}`}>
    <div className="mr-scrub">
    <PlaybackTrace fraction={fill/100} playing={!!media?.playing&&drag===null}/>
    <input type="range" aria-label="Seek playback" min={0} max={duration||1} step={.1} value={Math.min(value,duration||1)} disabled={!media?.canSeek}
      style={{'--fill':`${fill}%`} as Vars}
      onChange={e=>setDrag(Number(e.target.value))}
      onPointerUp={e=>commit(Number(e.currentTarget.value))}
      onPointerCancel={()=>setDrag(null)} onBlur={()=>setDrag(null)}
      onKeyUp={e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key))commit(Number(e.currentTarget.value));}}/>
    </div>
    <div className="mr-times"><span>{media?formatTime(value):'—:—'}</span><span>{duration?formatTime(duration):'—:—'}</span></div>
  </div>;
}
function Transport({media,run,full}:{media:Media|null;run:RoomRun;full:boolean}){
  const size=full?22:16;
  return <div className={`mr-transport ${full?'is-full':''}`}>
    <button type="button" className="mr-skip" aria-label="Previous track" disabled={!media} onClick={()=>void run('media.previous')}><SkipBack size={size} fill="currentColor" strokeWidth={1.6}/></button>
    <button type="button" className="mr-play" aria-label={media?.playing?'Pause':'Play'} disabled={!media} onClick={()=>void run('media.playPause')}>
      {media?.playing?<Pause size={full?26:18} fill="currentColor" strokeWidth={0}/>:<Play size={full?26:18} fill="currentColor" strokeWidth={0} style={{marginLeft:full?3:2}}/>}
    </button>
    <button type="button" className="mr-skip" aria-label="Next track" disabled={!media} onClick={()=>void run('media.next')}><SkipForward size={size} fill="currentColor" strokeWidth={1.6}/></button>
  </div>;
}
/** Closes a popover on Escape or a pointer press outside it. */
function useDismiss(open:boolean,close:()=>void,ref:React.RefObject<HTMLElement>){
  useEffect(()=>{
    if(!open)return;
    const down=(e:PointerEvent)=>{if(ref.current&&!ref.current.contains(e.target as Node))close();};
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();e.preventDefault();close();}};
    document.addEventListener('pointerdown',down,true);window.addEventListener('keydown',key,true);
    return()=>{document.removeEventListener('pointerdown',down,true);window.removeEventListener('keydown',key,true);};
  },[open,close,ref]);
}
function OutputChip({state,run,full}:{state:AppState;run:RoomRun;full:boolean}){
  const [open,setOpen]=useState(false);const wrap=useRef<HTMLDivElement>(null);const close=useCallback(()=>setOpen(false),[]);
  useDismiss(open,close,wrap);
  const audio=state.audio;const active=audio?.devices.find(d=>d.active);
  return <div ref={wrap} className={`mr-output ${full?'is-full':''}`}>
    <button type="button" className="mr-chip" aria-label="Switch audio output" aria-haspopup="true" aria-expanded={open} title={active?.name||audio?.output||'Audio output'} disabled={!audio} onClick={()=>setOpen(v=>!v)}>
      <Volume2 size={full?14:11} strokeWidth={2.2} className="mr-chip-icon"/><span>{outputLabel(active?.name||audio?.output)}</span><ChevronDown size={full?13:11} strokeWidth={2.2} className="mr-chip-caret"/>
    </button>
    {open&&<div className="mr-popover mr-output-pop" role="group" aria-label="Available audio outputs">
      {audio?.devices.length?audio.devices.map(d=><button type="button" key={d.id} aria-pressed={d.active} onClick={()=>void run('audio.output',{id:d.id}).then(close,()=>{})}>
        <Volume2 size={12}/><span>{d.name}</span>{d.active&&<Check size={12}/>}
      </button>):<p className="mr-popover-note">No audio outputs available</p>}
    </div>}
  </div>;
}
function syncLabel(ms:number){if(!ms)return 'In time';const s=(Math.abs(ms)/1000).toFixed(2).replace(/0$/,'');return ms>0?`${s} s earlier`:`${s} s later`;}
function LyricsMenu({prefs,lyrics,run,full,bluetooth,onClose}:{prefs:MediaPreferences;lyrics:LyricsState|null|undefined;run:RoomRun;full:boolean;bluetooth:boolean;onClose:()=>void}){
  const set=(changes:Partial<MediaPreferences>)=>void run('settings.update',changes);
  const canSync=!!lyrics?.trackKey&&lyrics.status==='synced';
  const first=useRef<HTMLInputElement>(null);useEffect(()=>{first.current?.focus({preventScroll:true});},[]);
  return <div className="mr-popover mr-lyrics-pop" role="dialog" aria-label="Lyrics options">
    <fieldset className="mr-styles"><legend>Style</legend>
      {LYRIC_STYLES.map((s,i)=><label key={s.id} className="mr-style-opt" title={s.description}>
        <input ref={i===0?first:undefined} type="radio" name="mr-lyric-style" checked={prefs.lyricStyle===s.id} onChange={()=>set({lyricStyle:s.id})}/>
        <span><b>{s.label}</b>{full&&<small>{s.description}</small>}</span>
      </label>)}
    </fieldset>
    {full&&<div className="mr-row"><span>Layout</span><div className="mr-seg">
      <button type="button" aria-pressed={prefs.lyricLayout==='split'} onClick={()=>set({lyricLayout:'split'})}>With player</button>
      <button type="button" aria-pressed={prefs.lyricLayout==='focus'} onClick={()=>set({lyricLayout:'focus'})}>Lyrics only</button>
    </div></div>}
    {full&&<div className="mr-row"><span>Background</span><div className="mr-seg">
      <button type="button" aria-pressed={prefs.lyricBackground==='artwork'} onClick={()=>set({lyricBackground:'artwork'})}>Cover</button>
      <button type="button" aria-pressed={prefs.lyricBackground==='dark'} onClick={()=>set({lyricBackground:'dark'})}>Dark</button>
    </div></div>}
    <div className="mr-row is-wrap"><span>Visualizer</span><div className="mr-seg">
      {VISUALIZER_STYLES.map(v=><button type="button" key={v.id} aria-pressed={prefs.visualizerStyle===v.id} onClick={()=>set({visualizerStyle:v.id})}>{v.label}</button>)}
    </div></div>
    {full&&<div className="mr-row is-wrap"><span>Edge light</span><div className="mr-seg">
      {EDGE_LIGHTS.map(v=><button type="button" key={v.id} aria-pressed={prefs.roomEdgeLight===v.id} onClick={()=>set({roomEdgeLight:v.id})}>{v.label}</button>)}
    </div></div>}
    <div className="mr-row mr-sync"><span>Sync</span>
      <div className="mr-seg">
        <button type="button" disabled={!canSync} onClick={()=>void run('lyrics.offset',{deltaMs:SYNC_STEP})}>Earlier</button>
        <output aria-live="polite">{canSync?syncLabel(lyrics.offsetMs):'—'}</output>
        <button type="button" disabled={!canSync} onClick={()=>void run('lyrics.offset',{deltaMs:-SYNC_STEP})}>Later</button>
      </div>
    </div>
    <p className="mr-popover-note">
      {canSync&&lyrics.offsetMs!==0&&<button type="button" className="mr-link" onClick={()=>void run('lyrics.offset',{reset:true})}>Reset sync</button>}
      {canSync?'Sync is saved for this song.':'Sync applies to time-synced lyrics.'}
      {bluetooth&&prefs.bluetoothDelay>0&&` Bluetooth output: lyrics wait ${prefs.bluetoothDelay} ms.`}
    </p>
    <div className="mr-popover-foot"><span>Lyrics from LRCLIB</span>
      {lyrics?.trackKey&&<button type="button" className="mr-link" onClick={()=>void run('lyrics.refresh').catch(()=>{})}><RefreshCw size={11}/>Look again</button>}
      <button type="button" className="mr-link" onClick={onClose}>Done</button>
    </div>
  </div>;
}
function Status({state,lyrics,run}:{state:RoomState;lyrics:LyricsState|null|undefined;run:RoomRun}){
  const media=state.media;
  let title='Your listening room',detail='Play a track in your music app to begin.',retry=false;
  if(media){
    const status=lyrics?.status;
    if(lyrics===undefined){title='Lyrics unavailable';detail='';}
    else if(!lyrics||status==='idle'||status==='loading'){title='Finding lyrics…';detail=`Looking up “${media.title}”.`;}
    else if(status==='instrumental'){title='Instrumental';detail='';}
    else if(status==='none'){title='No lyrics for this track';detail='';retry=true;}
    else if(status==='offline'||status==='error'){
      title=status==='offline'?'Lyrics are offline':'Lyrics unavailable';
      const at=lyrics.retryAt?new Date(lyrics.retryAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit'}):'';
      detail=`${lyrics.error||'The lookup failed.'}${at?` Trying again at ${at}.`:''}`;retry=true;
    }
  }
  return <div className="mr-empty" role="status">
    <Music2 size={28} strokeWidth={2}/>
    <h3>{title}</h3>{detail&&<p>{detail}</p>}
    {retry&&<button type="button" className="mr-link" onClick={()=>void run('lyrics.refresh').catch(()=>{})}><RefreshCw size={11}/>Try again</button>}
  </div>;
}
function Cover({media,full,flip,setFlip,source,run}:{media:Media|null;full:boolean;flip:boolean;setFlip:(v:boolean)=>void;source:string;run:RoomRun}){
  const art=media?.artwork;
  const front=<div className="mr-cover-face">{art?<img src={art} alt="" draggable={false}/>:<Music2 size={full?72:30} strokeWidth={1.8}/>}</div>;
  if(!full)return <div className="mr-cover" key={art||'none'}>{front}</div>;
  return <div className={`mr-cover is-full ${flip?'is-flipped':''}`}>
    <button type="button" className="mr-cover-card" aria-label={flip?'Show cover':`Playing in ${source}. Show source`} aria-pressed={flip} disabled={!media} onClick={()=>setFlip(!flip)}>
      <span className="mr-cover-face" key={art||'none'}>{art?<img src={art} alt="" draggable={false}/>:<Music2 size={72} strokeWidth={1.8}/>}</span>
      <span className="mr-cover-back"><small>Playing in</small><strong>{source}</strong>{media?.album&&<em>{media.album}</em>}</span>
    </button>
    {flip&&media&&<button type="button" className="mr-chip mr-open" onClick={()=>void run('media.open').catch(()=>{})}>Open {source}</button>}
  </div>;
}

// ------------------------------------------------------------------------------------------------ room
export function ListeningRoom({state:appState,run:anyRun,fullscreen=false,view='all'}:{state:AppState;run:AnyRun;fullscreen?:boolean;view?:'all'|'player'|'lyrics'}){
  const state=appState as RoomState;const run=anyRun as RoomRun;
  const media=state.media;const lyrics=state.lyrics;
  const prefs=useMemo(()=>readMediaPreferences(state.settings),[state.settings]);
  const reduced=useReducedMotion();const fps=frameRate({...state.settings,performance:state.performanceProfile||state.settings.performance});
  const palette:Palette=useArtworkPalette(media?.artwork);
  const source=sourceName(media?.source,media?.title);
  const bluetooth=isBluetoothOutput(state);
  const offset=(lyrics?.offsetMs||0)+prefs.lyricOffset-(bluetooth?prefs.bluetoothDelay:0);
  const lines=lyrics?.status==='synced'?lyrics.lines:EMPTY;
  const root=useRef<HTMLDivElement>(null);
  const [cursor,setCursor]=useState<Cursor>({line:-1,word:-1});
  const [menu,setMenu]=useState(false);const [flip,setFlip]=useState(false);const [idle,setIdle]=useState(false);
  const menuWrap=useRef<HTMLDivElement>(null);const closeMenu=useCallback(()=>setMenu(false),[]);
  useDismiss(menu,closeMenu,menuWrap);
  useTicker(!!media?.playing,250);
  const trackId=media?`${media.title}␟${media.artist}`:'';
  useEffect(()=>{setFlip(false);},[trackId]);

  // Per-frame playback cursor and CSS variables (--lp, --wp, --beat). React only re-renders on line/word change.
  const beat=useRef(0);const levelsRef=useRef(state.audio?.levels);levelsRef.current=state.audio?.levels;
  const tick=useCallback((_now:number,dt:number)=>{
    const el=root.current;
    const levels=liveLevels(levelsRef.current);
    let target=0;if(media?.playing&&levels?.length){for(let i=0;i<Math.min(6,levels.length);i++)target+=levels[i]||0;target/=Math.min(6,levels.length);}
    beat.current+=(target-beat.current)*(1-Math.exp(-dt/(target>beat.current?18:72)));
    if(!lines.length){el?.style.setProperty('--beat',beat.current.toFixed(3));return;}
    const t=playbackMs(media)+offset;
    const li=lineIndexAt(lines,t);const line=lines[li];const wi=wordIndexAt(line,t);
    if(el){
      const start=line?.timeMs??0,stop=line?lineEnd(lines,li):0;
      el.style.setProperty('--lp',line?clamp01((t-start)/Math.max(1,stop-start)).toFixed(3):'0');
      const w=line?.words?.[wi];el.style.setProperty('--wp',w?clamp01((t-w.timeMs)/Math.max(1,wordEnd(line!,wi,stop)-w.timeMs)).toFixed(3):'0');
      el.style.setProperty('--beat',beat.current.toFixed(3));
    }
    setCursor(c=>c.line===li&&c.word===wi?c:{line:li,word:wi});
  },[media,lines,offset]);
  useFrameLoop(!!media?.playing&&view!=='player'&&lines.length>0,fps,tick);
  useEffect(()=>{if(!lines.length)setCursor(c=>c.line===-1&&c.word===-1?c:{line:-1,word:-1});},[lines.length]);
  useEffect(()=>{tick(0,16);},[tick]);

  // Fullscreen: Esc exits (after closing a menu), chrome hides while idle during playback.
  useEffect(()=>{
    if(!fullscreen)return;
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();void run('window.fullscreen');}};
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
  },[fullscreen,run]);
  useEffect(()=>{
    if(!fullscreen)return;
    let timer:ReturnType<typeof setTimeout>;
    const wake=()=>{setIdle(false);clearTimeout(timer);if(media?.playing&&!menu)timer=setTimeout(()=>setIdle(true),3200);};
    wake();
    const events=['pointermove','pointerdown','keydown','wheel'] as const;
    for(const e of events)window.addEventListener(e,wake,{passive:true});
    return()=>{clearTimeout(timer);for(const e of events)window.removeEventListener(e,wake);};
  },[fullscreen,media?.playing,menu]);

  const seek=media?.canSeek&&lines.length?(i:number)=>{const l=lines[i];if(l?.timeMs!==null&&l?.timeMs!==undefined)void run('media.seek',{position:Math.max(0,(l.timeMs-offset)/1000+.02)});}:undefined;
  const hasSynced=lyrics?.status==='synced'&&lines.length>0;
  const hasPlain=lyrics?.status==='plain'&&lyrics.lines.length>0;
  const showVis=prefs.visualizerStyle!=='off'&&!!media;
  const vis=(className:string)=>showVis?<Visualizer mode={prefs.visualizerStyle} levels={state.audio?.levels} playing={!!media?.playing} palette={palette} fps={fps} reduced={reduced} className={className}/>:null;
  const focus=fullscreen&&prefs.lyricLayout==='focus';
  const style={'--mr-accent':media?.artwork?palette.accent:'#a99aef','--c0':palette.colors[0],'--c1':palette.colors[1],'--c2':palette.colors[2],'--mr-shade':palette.shade} as Vars;

  const stage=<div className={`mr-stage ${!hasSynced&&!hasPlain&&showVis?'mr-scene':''}`}>
    {hasSynced?<div className={`mr-lyrics mr-style-${prefs.lyricStyle}`} data-style={prefs.lyricStyle}><LyricView style={prefs.lyricStyle} lines={lines} cursor={cursor} seek={seek} reduced={reduced}/></div>
      :hasPlain?<div className="mr-lyrics is-plain"><PlainLyrics lines={lyrics!.lines}/><span className="mr-plain-note">Not time-synced</span></div>
      :<>{media&&vis('mr-stage-vis')}<Status state={state} lyrics={lyrics} run={run}/></>}
  </div>;
  const lyricsButton=media?<div ref={menuWrap} className="mr-menu-wrap">
    <button type="button" className="mr-chip mr-lyrics-button" aria-haspopup="dialog" aria-expanded={menu} onClick={()=>setMenu(v=>!v)}>Lyrics · {styleLabel(prefs.lyricStyle)}</button>
    {menu&&<LyricsMenu prefs={prefs} lyrics={lyrics} run={run} full={fullscreen} bluetooth={bluetooth} onClose={closeMenu}/>}
  </div>:null;
  const track=<div className="mr-track-text" key={trackId}>
    <Marquee className="mr-title" text={media?.title||'Not playing'} reduced={reduced}/>
    <Marquee className="mr-artist" text={media?.artist||(fullscreen?'Choose something you love':'Play something to see it here')} reduced={reduced}/>
    {fullscreen&&media?.album&&<span className="mr-album">{media.album}</span>}
  </div>;
  const classes=['mr-room',fullscreen?'is-full':'is-compact',`mr-view-${view}`,focus?'is-focus':'',prefs.lyricBackground==='dark'?'is-dark':'',reduced?'is-reduced':'',idle?'is-idle':'',media?.playing?'is-playing':'',media?.artwork?'has-art':''].filter(Boolean).join(' ');

  if(!fullscreen)return <div ref={root} className={classes} style={style}>
    {media?.artwork&&<div className="mr-ambient" key={media.artwork} style={{backgroundImage:`url(${media.artwork})`}}/>}
    {view!=='lyrics'&&<div className="mr-player">
      <div className="mr-track"><Cover media={media} full={false} flip={false} setFlip={setFlip} source={source} run={run}/>{track}</div>
      <MediaSeek media={media} run={run} full={false}/>
      <Transport media={media} run={run} full={false}/>
      <div className="mr-tools">
        <OutputChip state={state} run={run} full={false}/>
        <button type="button" className="mr-fullscreen" aria-label="Fullscreen listening room" onClick={()=>void run('window.fullscreen')}><Maximize2 size={13} strokeWidth={2}/>Fullscreen</button>
      </div>
    </div>}
    {view==='lyrics'&&<div className="mr-widget-track">{track}<button type="button" className="mr-play is-mini" aria-label={media?.playing?'Pause':'Play'} disabled={!media} onClick={()=>void run('media.playPause')}>{media?.playing?<Pause size={15} fill="currentColor" strokeWidth={0}/>:<Play size={15} fill="currentColor" strokeWidth={0}/>}</button></div>}
    {view!=='player'&&stage}
    {view!=='player'&&lyricsButton}
  </div>;

  return <div ref={root} className={classes} style={style}>
    {media?.artwork&&prefs.lyricBackground==='artwork'&&<div className="mr-cover-bg" key={media.artwork} style={{backgroundImage:`url(${media.artwork})`}}/>}
    <div className="mr-full-shade"/>
    {prefs.roomEdgeLight!=='off'&&<div className={`mr-edge is-${reduced?'still':prefs.roomEdgeLight}`} aria-hidden="true"/>}
    {hasSynced&&prefs.visualizerStyle!=='ring'&&vis('mr-room-vis')}
    {hasSynced&&focus&&prefs.visualizerStyle==='ring'&&vis('mr-room-vis is-centred')}
    <header className="mr-head">
      <span className="mr-head-source"><i className="mr-dot"/>{media?source:'Nothing playing'} · Listening room</span>
      <span className="mr-head-actions">{lyricsButton}<button type="button" className="mr-exit" onClick={()=>void run('window.fullscreen')}>Exit fullscreen <kbd>Esc</kbd></button></span>
    </header>
    <main className="mr-full-body">
      {!focus&&<section className="mr-player is-full" aria-label="Now playing">
        <div className="mr-cover-wrap">{hasSynced&&prefs.visualizerStyle==='ring'&&vis('mr-ring-vis')}<Cover media={media} full flip={flip} setFlip={setFlip} source={source} run={run}/></div>
        {track}
        <MediaSeek media={media} run={run} full/>
        <Transport media={media} run={run} full/>
        <div className="mr-tools is-full"><OutputChip state={state} run={run} full/></div>
      </section>}
      {stage}
    </main>
    <footer className="mr-foot">
      {focus&&media&&<div className="mr-mini">
        <span className="mr-mini-art">{media.artwork?<img src={media.artwork} alt=""/>:<Music2 size={18}/>}</span>
        <span className="mr-mini-text"><b>{media.title}</b><small>{media.artist}</small></span>
        <button type="button" className="mr-play is-mini" aria-label={media.playing?'Pause':'Play'} onClick={()=>void run('media.playPause')}>{media.playing?<Pause size={15} fill="currentColor" strokeWidth={0}/>:<Play size={15} fill="currentColor" strokeWidth={0} style={{marginLeft:2}}/>}</button>
      </div>}
      <span className="mr-credit">{hasSynced||hasPlain?`Lyrics from LRCLIB${hasSynced&&lyrics?.hasWordSync?' · word-synced':''}${lyrics?.offsetMs?` · ${syncLabel(lyrics.offsetMs)}`:''}`:''}</span>
    </footer>
  </div>;
}
const EMPTY:never[]=[];
