import React,{useEffect,useRef} from 'react';
import {liveLevels,liveVoice,onAudioFrame} from './live-audio';

type Props={
  levels?:readonly number[];voice?:boolean;playing?:boolean;
  width?:number;height?:number;tint?:string;
};

// Fold adjacent frequency bins out from the middle. Bass and midrange move
// the centre of the wave, while the fine details move its shoulders. No clock
// signal is mixed into the meter, including during remote or silent playback.
function musicIndex(i:number,n:number){
  const offset=i-Math.floor(n/2);
  return Math.abs(offset)*2-(offset<0?1:0);
}

export function CompactSpectrum({levels,voice=false,playing=true,width=64,height=24,tint}:Props){
  const canvas=useRef<HTMLCanvasElement>(null);
  const wake=useRef<()=>void>(()=>{});
  const data=useRef({levels,playing,voice});data.current={levels,playing,voice};
  useEffect(()=>{
    const el=canvas.current,ctx=el?.getContext('2d');if(!el||!ctx)return;
    const dpr=Math.min(3,devicePixelRatio||1);
    el.width=Math.round(width*dpr);el.height=Math.round(height*dpr);ctx.scale(dpr,dpr);
    const count=Math.min(25,Math.max(11,2*Math.floor(width/5.1)+1));
    const pitch=width/count,line=Math.min(pitch*.64,1.5);
    const shown=new Float32Array(count);
    let raf=0,last=0,lastInput=performance.now(),inView=true;
    const reduced=matchMedia('(prefers-reduced-motion:reduce)');
    const gradient=ctx.createLinearGradient(0,0,width,0);
    gradient.addColorStop(0,'#b687ff');gradient.addColorStop(.46,tint||'#a6a2ff');gradient.addColorStop(1,'#63c2ff');
    ctx.fillStyle=gradient;
    const frame=(time:number)=>{
      raf=0;if(document.hidden||!inView)return;
      if(time-last<(reduced.matches?150:15)){raf=requestAnimationFrame(frame);return;}
      const dt=Math.min(80,time-last||33);last=time;
      ctx.clearRect(0,0,width,height);
      const {voice,playing,levels}=data.current;
      const incoming=voice?liveVoice():liveLevels(levels);
      const fresh=playing&&time-lastInput<410;
      let moving=false;
      ctx.beginPath();
      for(let i=0;i<count;i++){
        const index=voice?i:musicIndex(i,count);
        const x=Math.round(index*(incoming.length-1)/(count-1));
        const v=fresh?Math.min(1,Math.max(0,incoming[x]||0)):0;
        // The source already has a release envelope. Only interpolate across
        // its 30 Hz updates instead of applying another slow low-pass filter.
        const target=voice?Math.pow(v,.91):Math.min(.99,v*1.09);
        shown[i]+=(target-shown[i])*(1-Math.exp(-dt/(target>shown[i]?10:39)));
        if(shown[i]>.003)moving=true;
        const envelope=.35+.65*Math.pow(Math.sin(Math.PI*(i+.5)/count),.68);
        const h=line+shown[i]*(height-line-1)*envelope;
        ctx.roundRect(i*pitch+(pitch-line)/2,(height-h)/2,line,h,line/2);
      }
      ctx.fill();
      if(moving)raf=requestAnimationFrame(frame);
    };
    const start=()=>{lastInput=performance.now();if(!raf&&!document.hidden&&inView)raf=requestAnimationFrame(frame);};
    wake.current=start;
    const off=onAudioFrame(start);
    const visible=()=>{if(document.hidden){cancelAnimationFrame(raf);raf=0;}else start();};
    document.addEventListener('visibilitychange',visible);
    const observer=new IntersectionObserver(entries=>{
      inView=entries[0]?.isIntersecting??true;
      if(inView)start();else{cancelAnimationFrame(raf);raf=0;}
    });
    observer.observe(el);start();
    return()=>{off();observer.disconnect();document.removeEventListener('visibilitychange',visible);cancelAnimationFrame(raf);wake.current=()=>{};};
  },[width,height,tint]);
  useEffect(()=>wake.current(),[levels,playing,voice]);
  return <canvas ref={canvas} style={{width,height,flexShrink:0}} role="img" aria-label={voice?'Live microphone level':'Live audio spectrum'}/>;
}
