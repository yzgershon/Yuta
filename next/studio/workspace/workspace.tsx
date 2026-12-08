import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Activity,ArrowLeft,ArrowUpRight,BatteryCharging,Bell,CheckCheck,ChevronRight,CloudSun,Folder,Grid2X2,PictureInPicture2,Pin,Power,Settings,Smartphone,Wrench,X} from 'lucide-react';
import {GatedSpaceMark} from '../../src/gatedspace-mark';
import {Files} from './Files';
import {Sessions} from './Sessions';
import {Weather,weatherTemperature,type WeatherUnit} from './Weather';
import {Tools} from './Tools';
import {Inbox} from './Inbox';
import '../studio.css';
import './workspace.css';

const surfaces=[
  {id:'files',name:'Files',icon:Folder,detail:'Drag a recent file to the right to reveal its formats. Open Explorer to try pairing two windows.'},
  {id:'sessions',name:'Agent sessions',icon:GatedSpaceMark,detail:'Find the session that needs you. Open it to answer the question or inspect its changed files.'},
  {id:'tools',name:'Tools',icon:Wrench,detail:'Try a lid-close override or a timed keep-awake session. This preview simulates both power controls.'},
  {id:'weather',name:'Weather',icon:CloudSun,detail:'Choose an hour or day to see how the temperature, wind, and chance of rain change.'},
  {id:'inbox',name:'Notifications',icon:Bell,detail:'Open an unread notification, then try reading the sample message on the phone. Watch the count beside the bell.'},
] as const;
type View=typeof surfaces[number]['id']|'home';
function selected():View{
  const key=location.hash.slice(1);
  return key==='home'||surfaces.some(s=>s.id===key)?key as View:'files';
}
function Workspace(){
  const [view,setView]=useState<View>(selected),[pinned,setPinned]=useState(false),[unit,setUnit]=useState<WeatherUnit>('F');
  const [settings,showSettings]=useState(false),[quit,setQuit]=useState(false),[unread,setUnread]=useState(0);
  useEffect(()=>{const change=()=>setView(selected());window.addEventListener('hashchange',change);return()=>window.removeEventListener('hashchange',change);},[]);
  const choose=(key:View)=>{if(view!==key)location.hash=key;setView(key);showSettings(false);setQuit(false);};
  const surface=surfaces.find(item=>item.id===view);
  return <main className="wk-page">
    <nav className="wk-breadcrumb" aria-label="Studio navigation"><a href="../index.html"><span className="wave-mark" aria-hidden="true">{[7,16,22,14,8].map((n,i)=><i key={i} style={{height:n}}/>)}</span>Yuta <span>/</span> Motion studio</a>
      <a href="../notifications/index.html"><Bell size={14}/>Notification actions<ArrowUpRight size={12}/></a></nav>
    <h1>Workspace preview</h1>
    <div className="wk-desktop">{quit&&<button className="wk-reopen" onClick={()=>{setQuit(false);showSettings(false);}}>Reopen preview</button>}<div className="wk-notch" hidden={quit}>
      <header className="wk-bar" aria-label="Notch header">
        <nav className="wk-utilities" aria-label="Utilities">
          <button aria-label="Settings" title="Settings" aria-expanded={settings} onClick={()=>showSettings(v=>!v)}><Settings/></button>
          <button aria-pressed={pinned} aria-label={pinned?'Unpin preview':'Pin preview'} title={pinned?'Unpin preview':'Keep the preview in view while scrolling'} onClick={()=>setPinned(!pinned)}><Pin/></button>
          <span className="wk-power-status" role="img" aria-label="Battery charging"><BatteryCharging size={16}/></span>
          <button aria-label="Weather shortcut" title="Weather" onClick={()=>choose('weather')} className="wk-degrees"><CloudSun/>{weatherTemperature(unit)}°</button>
          <button disabled aria-label="Open widget" title="Available in desktop Yuta"><PictureInPicture2/></button>
          {surfaces.slice(0,3).reverse().map(({id,name,icon:Icon})=><button key={id} aria-label={name} title={name} aria-pressed={view===id} onClick={()=>choose(id)}><Icon/></button>)}
          <button disabled title="Phone mirroring is available in desktop Yuta" aria-label="Mirror phone"><Smartphone/></button>
        </nav>
        <nav className="wk-tab-rail" aria-label="Notch panels"><button title="Home" aria-label="Home" aria-pressed={view==='home'} onClick={()=>choose('home')}><Grid2X2/></button>
          <button disabled aria-label="Darch" title="Open Darch in your installed Yuta"><CheckCheck/></button>
          <button title="Weather" aria-label="Weather" aria-pressed={view==='weather'} onClick={()=>choose('weather')}><CloudSun/></button>
          <button disabled aria-label="System stats" title="System stats is available in desktop Yuta"><Activity/></button>
          <button className="wk-bell" aria-label="Notifications" aria-description={unread+' unread'} title={'Notifications · '+unread+' unread'} aria-pressed={view==='inbox'} onClick={()=>choose('inbox')}><Bell/>{unread>0&&<small>{unread}</small>}</button></nav>
      </header>
      <div className="wk-surface" data-view={view}>
        {settings&&<section className="wk-general" aria-label="General settings"><header><h2>General</h2><button aria-label="Close settings" onClick={()=>showSettings(false)}><X size={16}/></button></header>
          <small>Application</small><button className="wk-quit" onClick={()=>setQuit(true)}><Power size={16}/>Quit Yuta<ChevronRight size={14}/></button></section>}
        {surfaces.map(({id})=><div key={id} hidden={settings||view!==id}>{id==='files'?<Files/>:id==='sessions'?<Sessions/>:id==='weather'?<Weather unit={unit} setUnit={setUnit}/>:id==='inbox'?<Inbox onUnreadChange={setUnread}/>:<Tools/>}</div>)}
        {!settings&&view==='home'&&<section className="wk-home"><h2>Home</h2><div>{surfaces.map(({name,id,icon:Icon})=><button key={id} onClick={()=>choose(id)}><Icon size={19}/>{name}<ChevronRight size={14}/></button>)}</div></section>}
      </div>
    </div></div>
    <section className="wk-guide" aria-label="Workspace sections"><nav>{surfaces.map(({id,name,icon:Icon})=><button key={id} aria-pressed={id===view} onClick={()=>choose(id)}><Icon size={15}/>{name}</button>)}</nav>
      <p>{surface?.detail||'Choose a surface to explore the expanded notch.'}</p></section>
    <footer><a href="../index.html"><ArrowLeft size={13}/>Motion studio</a><span>Interactive preview · Sample data</span></footer>
    {pinned&&<style>{'.wk-desktop{position:sticky;top:0;z-index:2}'}</style>}
  </main>;
}
createRoot(document.getElementById('root')!).render(<Workspace/>);
