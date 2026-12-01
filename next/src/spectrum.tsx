import React,{useEffect,useRef} from 'react';
import {liveLevels,liveVoice,onAudioFrame} from './live-audio';
export function CompactSpectrum({levels,voice=false,playing=true,width=64,height=24}:{levels?:readonly number[];voice?:boolean;playing?:boolean;width?:number;height?:number}){
 const canvas=useRef<HTMLCanvasElement>(null),wake=useRef<()=>void>(()=>{}),data=useRef({levels,playing,voice});data.current={levels,playing,voice};
 useEffect(()=>{const el=canvas.current,ctx=el?.getContext('2d');if(!el||!ctx)return;const dpr=Math.min(2,devicePixelRatio||1);el.width=width*dpr;el.height=height*dpr;ctx.scale(dpr,dpr);const count=25,shown=new Float32Array(count);let raf=0,last=0,lastInput=performance.now(),inView=true;const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
  const gradient=ctx.createLinearGradient(0,0,width,0);gradient.addColorStop(0,'#ac8cff');gradient.addColorStop(.5,'#938cff');gradient.addColorStop(1,'#6cb9ff');
  const frame=(time:number)=>{raf=0;if(document.hidden||!inView)return;if(time-last<(reduced?100:32)){raf=requestAnimationFrame(frame);return;}const dt=Math.min(80,time-last||32);last=time;ctx.clearRect(0,0,width,height);const incoming=data.current.voice?liveVoice():liveLevels(data.current.levels);const fresh=data.current.playing&&time-lastInput<450;let moving=false;ctx.fillStyle=gradient;
   for(let i=0;i<count;i++){const x=i/(count-1)*(incoming.length-1),a=Math.floor(x),b=Math.min(incoming.length-1,a+1),v=(incoming[a]||0)*(1-(x-a))+(incoming[b]||0)*(x-a),target=fresh?Math.min(.88,Math.max(0,v)):0;shown[i]+=(target-shown[i])*(1-Math.exp(-dt/(target>shown[i]?28:105)));if(shown[i]>.002)moving=true;const envelope=.28+.72*Math.pow(Math.sin(Math.PI*(i+.5)/count),.55),h=1.5+shown[i]*(height-3)*envelope;ctx.beginPath();ctx.roundRect(i*width/count,Math.round((height-h)/2*dpr)/dpr,1.35,h,.675);ctx.fill();}
   // Stop scheduling frames after silence settles instead of running an idle loop.
   if(moving||fresh&&incoming.some(v=>v>.002))raf=requestAnimationFrame(frame);
  };
  const start=()=>{lastInput=performance.now();if(!raf&&!document.hidden&&inView)raf=requestAnimationFrame(frame);};wake.current=start;
  const off=onAudioFrame(start),visible=()=>{if(document.hidden){cancelAnimationFrame(raf);raf=0;}else start();};document.addEventListener('visibilitychange',visible);
  const observer=new IntersectionObserver(entries=>{inView=entries[0]?.isIntersecting??true;if(inView)start();else{cancelAnimationFrame(raf);raf=0;}});observer.observe(el);start();
  return()=>{off();observer.disconnect();document.removeEventListener('visibilitychange',visible);cancelAnimationFrame(raf);wake.current=()=>{};};
 },[width,height]);
 useEffect(()=>wake.current(),[levels,playing,voice]);
 return <canvas ref={canvas} style={{width,height,flexShrink:0}} role="img" aria-label={voice?'Live microphone level':'Live audio spectrum'}/>;
}
