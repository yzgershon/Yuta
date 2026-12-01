import React,{useEffect,useRef} from 'react';
import {Check,Mic,Square,X,LoaderCircle,AlertCircle} from 'lucide-react';
import type {FlowState,Command} from './contract';
import './flow.css';

export function FlowSurface({flow,run}:{flow:FlowState;run:(name:Command,args?:unknown)=>Promise<unknown>}){
 const canvas=useRef<HTMLCanvasElement>(null);const transcript=useRef<HTMLParagraphElement>(null);const level=useRef(flow.level);level.current=flow.level;
 useEffect(()=>{if(transcript.current)transcript.current.scrollLeft=transcript.current.scrollWidth;},[flow.text]);
 useEffect(()=>{
  const element=canvas.current;if(!element)return;const ctx=element.getContext('2d');if(!ctx)return;
  const dpr=window.devicePixelRatio||1;element.width=252*dpr;element.height=34*dpr;ctx.scale(dpr,dpr);
  const history=Array(49).fill(0);let frame=0,last=0,smooth=0;
  const draw=(time:number)=>{
   if(time-last>=32){
    last=time;const target=flow.phase==='listening'?level.current:0;smooth+=(target-smooth)*(target>smooth?.72:.28);
    history.shift();history.push(smooth);
    ctx.clearRect(0,0,252,34);const gradient=ctx.createLinearGradient(0,0,252,0);gradient.addColorStop(0,'#718dff');gradient.addColorStop(.5,'#a38aff');gradient.addColorStop(1,'#6dc9ef');ctx.fillStyle=gradient;
    history.forEach((v,i)=>{const h=2+Math.pow(v,.85)*28;ctx.beginPath();ctx.roundRect(i*5+4,17-h/2,2,h,1);ctx.fill();});
   }
   frame=requestAnimationFrame(draw);
  };frame=requestAnimationFrame(draw);return()=>cancelAnimationFrame(frame);
 },[flow.phase]);
 const listening=flow.phase==='listening';const processing=flow.phase==='processing';const error=flow.phase==='error';
 const label=listening?'Listening':processing?'Transcribing':flow.phase==='complete'?'Done':flow.phase==='cancelled'?'Cancelled':'Couldn’t transcribe';
 return <section className={`flow-surface phase-${flow.phase}`} aria-label="Flow dictation" aria-live="polite">
  <div className="flow-header"><span className="flow-status-icon">{listening?<Mic size={16}/>:processing?<LoaderCircle size={16}/>:error?<AlertCircle size={16}/>:<Check size={16}/>}</span><strong>{label}</strong><span className="flow-time">{listening?`${Math.floor(flow.elapsed/60)}:${String(flow.elapsed%60).padStart(2,'0')}`:'Flow'}</span>{flow.owner!=='composer'&&(listening||processing)&&<button title="Cancel dictation" aria-label="Cancel dictation" onClick={()=>void run('flow.cancel')}><X size={14}/></button>}</div>
  <div className="flow-voice"><canvas ref={canvas} aria-label="Live microphone level"/>{listening&&flow.owner!=='composer'&&<button className="flow-stop" title="Finish dictation" aria-label="Finish dictation" onClick={()=>void run('flow.stop')}><Square size={12} fill="currentColor"/></button>}</div>
  <p ref={transcript} className={flow.text?'flow-transcript':''}>{error?flow.error:flow.text||(listening?`Speak naturally · release ${flow.hotkey} to finish`:processing?'Turning your words into text…':flow.phase==='cancelled'?'Nothing was inserted':'Text is ready')}</p>
 </section>;
}
