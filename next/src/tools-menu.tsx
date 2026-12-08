import React,{useEffect,useRef,useState} from 'react';
import type {AppState,Command,Tab} from './contract';
import {I,IconButton} from './components';
import {PowerToolsView} from './power-tools-view';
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
export function ToolsMenu({state,run}:{state:AppState;run:(name:Command,args?:unknown)=>Promise<unknown>}){
 const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),pending=useRef(false);
 async function execute(name:Command,args?:unknown){
  if(pending.current)return;
  pending.current=true;setBusy(true);setMessage('');
  try{await run(name,args);}catch(e){setMessage(e instanceof Error?e.message:'Windows could not update the power setting.');}
  finally{pending.current=false;setBusy(false);}
 }
 useEffect(()=>{if(!open)return;const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);};const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setOpen(false);root.current?.querySelector('button')?.focus();}};window.addEventListener('pointerdown',outside);window.addEventListener('keydown',key);return()=>{window.removeEventListener('pointerdown',outside);window.removeEventListener('keydown',key);};},[open]);
 return <div className="yuta-tools" ref={root}>
  <button className="icon-button" title="Tools" aria-label="Tools" aria-expanded={open} onClick={()=>{if(!open)void execute('power.refresh');setOpen(!open);}}><I name="tools"/></button>
  {open&&<section className="yuta-tools-menu" role="dialog" aria-label="Tools">
   <header><strong>Tools</strong><IconButton name="close" label="Close tools" onClick={()=>setOpen(false)}/></header>
   <PowerToolsView power={state.power} busy={busy} message={message} toggleLid={enabled=>void execute('power.lid',{enabled})}
     start={minutes=>void execute('power.awake.start',{minutes})} stop={()=>void execute('power.awake.stop')}/>
  </section>}
 </div>;
}
