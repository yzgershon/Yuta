import React,{useEffect,useRef} from 'react';
import {liveLevels,liveVoice} from './live-audio';
export function CompactSpectrum({levels,voice=false,playing=true,width=64,height=24}:{levels?:readonly number[];voice?:boolean;playing?:boolean;width?:number;height?:number}){
 const canvas=useRef<HTMLCanvasElement>(null),data=useRef({levels,playing,voice});data.current={levels,playing,voice};
 useEffect(()=>{const el=canvas.current,ctx=el?.getContext('2d');if(!el||!ctx)return;const dpr=Math.min(2,devicePixelRatio||1);el.width=width*dpr;el.height=height*dpr;ctx.scale(dpr,dpr);const count=25,shown=new Float32Array(count);let raf=0,last=0;const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
  const frame=(time:number)=>{raf=requestAnimationFrame(frame);if(document.hidden||time-last<(reduced?120:32))return;const dt=Math.min(80,time-last||32);last=time;ctx.clearRect(0,0,width,height);const incoming=data.current.voice?liveVoice():liveLevels(data.current.levels);const gradient=ctx.createLinearGradient(0,0,width,0);gradient.addColorStop(0,'#a897ff');gradient.addColorStop(.5,'#7d9bff');gradient.addColorStop(1,'#65baff');ctx.fillStyle=gradient;
   for(let i=0;i<count;i++){const x=i/(count-1)*(incoming.length-1),a=Math.floor(x),b=Math.min(incoming.length-1,a+1),v=(incoming[a]||0)*(1-(x-a))+(incoming[b]||0)*(x-a),target=data.current.playing?Math.min(.88,Math.max(0,v)):0;shown[i]+=(target-shown[i])*(1-Math.exp(-dt/(target>shown[i]?32:115)));const envelope=.28+.72*Math.pow(Math.sin(Math.PI*(i+.5)/count),.55),h=1.6+shown[i]*(height-3)*envelope;ctx.beginPath();ctx.roundRect(i*width/count,Math.round((height-h)/2*dpr)/dpr,1.5,h,.75);ctx.fill();}
  };raf=requestAnimationFrame(frame);return()=>cancelAnimationFrame(raf);
 },[width,height]);
 return <canvas ref={canvas} style={{width,height,flexShrink:0}} role="img" aria-label="Live audio spectrum"/>;
}
