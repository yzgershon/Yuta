import React, {useEffect,useRef} from 'react';
import {liveLevels,onAudioFrame} from '../live-audio';
import './playback-trace.css';

// The native range remains the only interaction target. Its thumb, the
// played section and the two time labels all share the same scrub position.
export function PlaybackTrace({fraction,playing}:{fraction:number;playing:boolean}){
  const ref=useRef<SVGPathElement>(null);
  useEffect(()=>{
    const line=ref.current;if(!line)return;
    const quiet=matchMedia('(prefers-reduced-motion: reduce)');
    if(!playing||quiet.matches){line.setAttribute('d','M0 8H200');return;}
    let phase=0,amplitude=0,last=0,reset:ReturnType<typeof setTimeout>;
    function draw(){
      const now=performance.now();
      if(!line||document.hidden||now-last<23)return;
      const levels=liveLevels();
      const peak=Math.max(0,...levels.slice(0,12));
      const dt=Math.min(60,now-last);last=now;
      amplitude+=(peak*4.1-amplitude)*(peak*4.1>amplitude?.8:.42);
      phase+=dt*(.0035+peak*.008);
      if(amplitude<.12){line.setAttribute('d','M0 8H200');return;}
      let d='';
      for(let x=0;x<=200;x+=2){
        const y=8+Math.sin(x*.28-phase)*amplitude*(.75+.25*Math.sin(phase*.33+x*.07));
        d+=(x?' L':'M')+x+' '+y.toFixed(2);
      }
      line.setAttribute('d',d);
      clearTimeout(reset);
      reset=setTimeout(()=>line.setAttribute('d','M0 8H200'),360);
    }
    draw();const unsubscribe=onAudioFrame(draw);
    return()=>{clearTimeout(reset);unsubscribe();};
  },[playing]);
  return <span className="playback-trace" aria-hidden="true" style={{'--progress':fraction} as React.CSSProperties}>
    <svg viewBox="0 0 200 16" preserveAspectRatio="none"><path ref={ref} d="M0 8H200" fill="none" vectorEffect="non-scaling-stroke"/></svg>
  </span>;
}
