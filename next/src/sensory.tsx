import React,{useEffect,useRef} from 'react';
import type {AppState} from './contract';
import {liveLevels} from './live-audio';
import './sensory.css';
export function SensoryHalo({state,kind}:{state:AppState;kind:string}){
 const ref=useRef<HTMLDivElement>(null),current=useRef(state);current.current=state;
 useEffect(()=>{if(state.settings.sensory===false)return;let raf=0,last=0,energy=0;const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;const frame=(time:number)=>{raf=requestAnimationFrame(frame);if(document.hidden||time-last<50)return;last=time;const s=current.current,levels=liveLevels(s.audio?.levels);const value=kind==='voice'?s.flow?.level||0:kind==='media'?levels.reduce((a,b)=>a+b,0)/Math.max(1,levels.length):.12;energy+=(value-energy)*.3;ref.current?.style.setProperty('--sense-energy',String(reduced?.1:energy));};if(kind==='voice'||kind==='media')raf=requestAnimationFrame(frame);return()=>cancelAnimationFrame(raf);},[kind,state.settings.sensory]);
 if(state.settings.sensory===false||kind==='none')return null;
 return <div ref={ref} className={`sensory-halo sense-${kind}`} aria-hidden="true"><i className="sense-bloom"/><i className="sense-line"/></div>;
}
