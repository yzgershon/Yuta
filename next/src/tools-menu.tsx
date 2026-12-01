import React,{useEffect,useRef,useState} from 'react';
import type {AppState,Command,Tab} from './contract';
import {I,IconButton} from './components';
import './tools-menu.css';
const tools:{tab:Tab;name:string;detail:string}[]=[{tab:'shelf',name:'File pocket',detail:'Keep and share files'},{tab:'teleprompter',name:'Teleprompter',detail:'Stay near the camera'},{tab:'capture',name:'Capture',detail:'Record or take a screenshot'},{tab:'stats',name:'System stats',detail:'A quick health check'},{tab:'weather',name:'Weather',detail:'Your local forecast'},{tab:'mixer',name:'Audio mixer',detail:'Volume for each app'}];
export function widgetForPanel(active:Tab|'mirror'){
 switch(active){
  case 'mirror': return {view:'mirror',label:'Open phone widget'};
  case 'focus': return {view:'focus',label:'Open focus widget'};
  case 'media': return {view:'media',label:'Open music widget'};
  case 'stats': return {view:'stats',label:'Open system widget'};
  case 'agents': return {view:'agents',label:'Open work widget'};
  case 'teleprompter': return {view:'teleprompter',label:'Open teleprompter widget'};
  default: return {view:'now',label:'Open Now widget'};
 }
}
export function ToolsMenu({state,run,select,active}:{active:Tab|'mirror';state:AppState;run:(name:Command,args?:unknown)=>Promise<unknown>;select:(tab:Tab)=>void}){
 const widget=widgetForPanel(active);
 const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(!open)return;const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);};const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setOpen(false);root.current?.querySelector('button')?.focus();}};window.addEventListener('pointerdown',outside);window.addEventListener('keydown',key);return()=>{window.removeEventListener('pointerdown',outside);window.removeEventListener('keydown',key);};},[open]);
 return <div className="yuta-tools" ref={root}><button className="icon-button" title="Tools" aria-label="Tools" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><I name="tools"/></button>{open&&<div className="yuta-tools-menu" role="dialog" aria-label="Tools"><header><strong>Tools</strong><IconButton name="close" label="Close tools" onClick={()=>setOpen(false)}/></header><div><button onClick={()=>{setOpen(false);void run('mirror.open');}}><span><I name="phone" size={17}/></span><div><b>Phone mirror</b><small>Use your Android screen</small></div></button>{tools.map(t=><button key={t.tab} onClick={()=>{select(t.tab);setOpen(false);}}><span><I name={t.tab} size={17}/></span><div><b>{t.name}</b><small>{t.detail}</small></div></button>)}</div><footer><button onClick={()=>{void run('edgeLight.toggle');setOpen(false);}}><I name="brightness"/>{state.overlays?.edgeLight?'Turn off light':'Screen light'}</button><button onClick={()=>{void run('widget.open',{view:widget.view});setOpen(false);}}><I name="widget"/>{widget.label}</button></footer></div>}</div>;
}
