import React,{useEffect,useRef} from 'react';
import type {AppState} from './contract';
import {liveLevels,onAudioFrame} from './live-audio';
import './sensory.css';
export function SensoryHalo({state,kind}:{state:AppState;kind:string}){
 const ref=useRef<HTMLDivElement>(null),current=useRef(state);current.current=state;
 useEffect(()=>{if(state.settings.sensory===false||kind!=='media')return;let energy=0,last=0,quiet:ReturnType<typeof setTimeout>;const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;const frame=()=>{const time=performance.now();if(document.hidden||time-last<45)return;last=time;const levels=liveLevels(current.current.audio?.levels);const value=levels.reduce((a,b)=>a+b,0)/Math.max(1,levels.length);energy+=(value-energy)*.4;ref.current?.style.setProperty('--sense-energy',String(reduced?.1:energy));clearTimeout(quiet);quiet=setTimeout(()=>ref.current?.style.setProperty('--sense-energy','0'),450);};const off=onAudioFrame(frame);frame();return()=>{off();clearTimeout(quiet);};},[kind,state.settings.sensory]);
 useEffect(()=>{if(kind==='voice')ref.current?.style.setProperty('--sense-energy',String(state.flow?.level||0));},[kind,state.flow?.level]);
 if(state.settings.sensory===false||kind==='none')return null;
 return <div ref={ref} className={`sensory-halo sense-${kind}`} aria-hidden="true"><i className="sense-bloom"/><i className="sense-line"/></div>;
}
