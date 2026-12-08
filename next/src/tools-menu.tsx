import React,{useEffect,useRef,useState} from 'react';
import type {AppState,Command,Tab} from './contract';
import {I,IconButton} from './components';
import './tools-menu.css';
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
 return <div className="yuta-tools" ref={root}>
  <button className="icon-button" title="Tools" aria-label="Tools" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><I name="tools"/></button>
  {open&&<section className="yuta-tools-menu" role="dialog" aria-label="Tools">
   <header><strong>Tools</strong><IconButton name="close" label="Close tools" onClick={()=>setOpen(false)}/></header>
   <div className="tool-commands">
    <button onClick={()=>{select('teleprompter');setOpen(false);}}><I name="teleprompter"/><span>Teleprompter</span><I name="right"/></button>
    <button onClick={()=>{void run('edgeLight.toggle');setOpen(false);}}><I name="brightness"/><span>Screen light</span><small>{state.overlays?.edgeLight?'On':'Off'}</small></button>
    <button onClick={()=>{void run('widget.open',{view:widget.view});setOpen(false);}}><I name="widget"/><span>{widget.label}</span><I name="arrow"/></button>
   </div>
  </section>}
 </div>;
}
