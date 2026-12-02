import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Activity,AudioLines,Bell,ChevronRight,Headphones,Layers3,Mic,Monitor,Play,Plug,Repeat2,RotateCcw,SlidersHorizontal,Square} from 'lucide-react';
import {groups,scenes,type Scene} from './scenes';
import './studio.css';

const icons=[Headphones,Bell,Plug,Mic,SlidersHorizontal,Activity];
const themes=['none','ambient','aurora','night-sky','visualizer','waves','synthwave','fireflies','holographic','topographic','midnight-liquid','liquid-titanium','supernova-horizon','cyber-matrix-3d','celestial-orrery','prism-core'];
function WaveMark(){return <span className="wave-mark" aria-hidden="true">{[7,16,23,14,8].map((h,i)=><i key={i} style={{height:h}}/>)}</span>;}
function Studio(){
  const [scene,setScene]=useState(scenes[0]),[group,setGroup]=useState<typeof groups[number]>(groups[0]);
  const [source,setSource]=useState(''),[loop,setLoop]=useState(true),[glow,setGlow]=useState(true),[theme,setTheme]=useState('none');
  const [playing,setPlaying]=useState(false),[ready,setReady]=useState(false),[themeOpen,setThemeOpen]=useState(false);
  const [pass,setPass]=useState(0);
  const screen=useRef<HTMLDivElement>(null),frame=useRef<HTMLIFrameElement>(null),loopTimeout=useRef<ReturnType<typeof setTimeout>>();
  const current=useRef({scene,source,glow,theme,loop});current.current={scene,source,glow,theme,loop};
  const send=(type:string,data:Record<string,unknown>={})=>frame.current?.contentWindow?.postMessage({studio:'yuta-control',type,...data},'*');
  function fit(item:Scene){const width=screen.current?.clientWidth||700;
    const longest=({shell:640,pocket:640,done:580,request:420,message:420,toast:420,download:400,music:360,flow:356,cancel:356,error:356} as Record<string,number>)[item.id]||330;
    return Math.min(1,(width-24)/longest);
  }
  function replay(item=scene,app=source){clearTimeout(loopTimeout.current);send('play',{id:item.id,source:app,scale:fit(item)});}
  function select(item:Scene){const selectedSource=item.sources?.[0]||'';setScene(item);setSource(selectedSource);setGroup(item.group);replay(item,selectedSource);
    if(innerWidth<=780&&screen.current&&screen.current.getBoundingClientRect().top<0)screen.current.parentElement?.scrollIntoView({block:'start',behavior:'instant'});}
  useEffect(()=>{const surface=screen.current;if(!surface)return;const observer=new ResizeObserver(()=>send('fit',{scale:fit(current.current.scene)}));observer.observe(surface);return()=>observer.disconnect();},[]);
  function stop(){clearTimeout(loopTimeout.current);setPlaying(false);setLoop(false);current.current.loop=false;send('stop');}
  useEffect(()=>{function message(e:MessageEvent){if(e.source!==frame.current?.contentWindow||e.data?.studio!=='yuta-stage')return;const selection=current.current;
    if(e.data.type==='ready'){setReady(true);send('settings',{glow:selection.glow,theme:selection.theme});replay(selection.scene,selection.source);}
    if(e.data.type==='started'){setPlaying(true);setPass(n=>n+1);}
    if(e.data.type==='ended'){setPlaying(false);clearTimeout(loopTimeout.current);if(selection.loop)loopTimeout.current=setTimeout(()=>{if(current.current.loop&&!document.hidden)replay(current.current.scene,current.current.source);},700);}
  }window.addEventListener('message',message);return()=>{window.removeEventListener('message',message);clearTimeout(loopTimeout.current);};},[]);
  useEffect(()=>{if(ready)send('settings',{glow,theme});},[glow,theme,ready]);
  useEffect(()=>{function keys(e:KeyboardEvent){if(!ready||e.repeat||e.altKey||e.ctrlKey||e.metaKey||e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement||e.target instanceof HTMLButtonElement)return;
    if(e.code==='KeyR'){e.preventDefault();replay();}if(e.code==='Escape'){stop();setThemeOpen(false);}}
    window.addEventListener('keydown',keys);return()=>window.removeEventListener('keydown',keys);},[ready,scene,source]);
  useEffect(()=>{const change=()=>{if(document.hidden){clearTimeout(loopTimeout.current);send('stop');}else if(current.current.loop&&ready)replay(current.current.scene,current.current.source);};document.addEventListener('visibilitychange',change);return()=>document.removeEventListener('visibilitychange',change);},[ready]);
  const GroupIcon=icons[groups.indexOf(scene.group)];const selectedScenes=scenes.filter(s=>s.group===group);
  return <main className="workspace">
    <header className="mast"><div className="brand"><WaveMark/><span>Yuta</span><i/><span className="area">Design studio</span></div><span className="environment"><span/>Simulated events</span></header>
    <h1>Motion studio<span>.</span></h1><p className="intro">Replay the notch as it sounds, listens and responds.</p>
    <div className="desk"><section className="player" aria-label="Animation preview">
      <div className="frame-top"><span><Monitor size={14}/> Notch preview</span><button aria-expanded={themeOpen} aria-controls="appearance" onClick={()=>setThemeOpen(!themeOpen)}><SlidersHorizontal size={14}/>Appearance</button></div>
      {themeOpen&&<div id="appearance"><label><input type="checkbox" checked={glow} onChange={e=>setGlow(e.target.checked)}/> Sensory glow</label><label>Background<select value={theme} onChange={e=>setTheme(e.target.value)}>{themes.map(t=><option key={t} value={t}>{t==='none'?'Clean black':t.replaceAll('-',' ')}</option>)}</select></label></div>}
      <div ref={screen} className={'screen '+(['shell','pocket','done','request','edge'].includes(scene.id)?'wide':'')+(scene.id==='edge'?' edge':'')}><div className="horizon" aria-hidden="true"><i/><i/><i/></div><iframe ref={frame} title="Interactive Yuta notch" src="./stage.html" /><div className="screen-meta"><span><i className={playing?'on':''}/>{playing?'Playing':ready?'Stopped':'Loading'}</span><span>{String(scene.seconds).padStart(2,'0')} s</span></div>
        <div className="track" aria-hidden="true">{playing&&<i key={pass} style={{animationDuration:scene.seconds+'s'}}/>}</div>
      </div>
      <div className="detail"><div className="category"><GroupIcon size={15}/>{scene.group}<span className="tag">{scene.concept?'Design concept':'In Yuta'}</span></div><h2>{scene.name}</h2><p>{scene.detail}</p>
        {scene.sources&&<label className="source">Sample app<select value={source||scene.sources[0]} onChange={e=>{setSource(e.target.value);replay(scene,e.target.value);}}>{scene.sources.map(s=><option key={s}>{s}</option>)}</select></label>}
        <div className="playback"><button className="replay" disabled={!ready} onClick={()=>replay()}><RotateCcw size={15}/>Replay</button><button disabled={!ready} aria-label={playing?'Stop preview':'Play preview'} title={playing?'Stop preview':'Play preview'} onClick={()=>playing?stop():replay()}>{playing?<Square size={14}/>:<Play size={15}/>}</button><button className="loop" aria-pressed={loop} onClick={()=>{clearTimeout(loopTimeout.current);setLoop(!loop);if(!loop&&!playing)replay();}}><Repeat2 size={16}/>Loop</button></div>
      </div>
    </section>
    <section className="library" aria-label="Event library"><div className="library-title"><Layers3 size={17}/><h2>Event library</h2><span>{scenes.length}</span></div>
      <div className="groups" aria-label="Event categories">{groups.map((g,i)=>{const Icon=icons[i];return <button key={g} aria-pressed={group===g} onClick={()=>{if(group!==g)select(scenes.find(s=>s.group===g)!);}}><Icon size={14}/>{g}</button>;})}</div>
      <div className="scene-list">{selectedScenes.map(item=><button key={item.id} aria-pressed={item.id===scene.id} onClick={()=>select(item)}><span className="row-symbol">{item.id===scene.id?<AudioLines size={17}/>:<Play size={13}/>}</span><span>{item.name}{item.concept&&<small>Design concept</small>}</span><ChevronRight size={15}/></button>)}</div>
    </section></div>
  </main>;
}
createRoot(document.getElementById('root')!).render(<Studio/>);
