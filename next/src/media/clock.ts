// Playback timing helpers shared by the lyrics views and visualizer.
import {useEffect,useRef,useState} from 'react';
import type {Media,Settings} from '../contract';
import type {LyricLine} from './types';

/** Current playback position in ms, interpolated from the last native report. */
export function playbackMs(media:Media|null|undefined,now=Date.now()):number{
  if(!media)return 0;
  const elapsed=media.playing?Math.max(0,now-media.updatedAt):0;
  const ms=media.position*1000+elapsed;
  return media.duration>0?Math.min(ms,media.duration*1000):ms;
}
/** Index of the last timed line that has started at t, or -1 before the first line. */
export function lineIndexAt(lines:LyricLine[],t:number):number{
  let lo=0,hi=lines.length-1,found=-1;
  while(lo<=hi){const mid=(lo+hi)>>1;const time=lines[mid].timeMs;if(time!==null&&time<=t){found=mid;lo=mid+1;}else hi=mid-1;}
  return found;
}
/** Index of the current word inside a word-synced line, or -1 before its first word / for line-only lines. */
export function wordIndexAt(line:LyricLine|undefined,t:number):number{
  if(!line?.words?.length)return -1;
  let found=-1;for(let i=0;i<line.words.length;i++){if(line.words[i].timeMs<=t)found=i;else break;}
  return found;
}
/** End of a line: its own end time, else the next line's start, else a short hold. */
export function lineEnd(lines:LyricLine[],i:number):number{
  const line=lines[i];if(!line||line.timeMs===null)return 0;
  if(line.endMs!==undefined&&line.endMs>line.timeMs)return line.endMs;
  const next=lines[i+1]?.timeMs;
  return next!==null&&next!==undefined&&next>line.timeMs?next:line.timeMs+5000;
}
export function wordEnd(line:LyricLine,i:number,lineStop:number):number{
  const w=line.words?.[i];if(!w)return lineStop;
  if(w.endMs!==undefined&&w.endMs>w.timeMs)return w.endMs;
  const next=line.words?.[i+1]?.timeMs;
  return next!==undefined&&next>w.timeMs?next:Math.max(w.timeMs+250,lineStop);
}
export const clamp01=(n:number)=>n<0?0:n>1?1:n;

export function frameRate(settings:Settings|Record<string,unknown>):number{
  const p=(settings as Record<string,unknown>).performance;
  return p==='saver'?15:p==='best'?60:30;
}
export function useReducedMotion():boolean{
  const [reduced,setReduced]=useState(()=>typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(()=>{
    if(typeof matchMedia!=='function')return;
    const q=matchMedia('(prefers-reduced-motion: reduce)');const change=()=>setReduced(q.matches);
    q.addEventListener('change',change);return()=>q.removeEventListener('change',change);
  },[]);
  return reduced;
}
/**
 * Runs fn on animation frames while active, capped at fps and skipped while the page is hidden.
 * The latest fn is always used without restarting the loop.
 */
export function useFrameLoop(active:boolean,fps:number,fn:(now:number,dt:number)=>void){
  const callback=useRef(fn);callback.current=fn;
  useEffect(()=>{
    if(!active)return;
    let raf=0,last=0;const interval=1000/Math.max(1,fps);
    const frame=(now:number)=>{
      raf=requestAnimationFrame(frame);
      if(document.hidden)return;
      if(last&&now-last<interval-1.5)return;
      const dt=last?Math.min(120,now-last):16;last=now;
      callback.current(now,dt);
    };
    raf=requestAnimationFrame(frame);
    const visible=()=>{last=0;};
    document.addEventListener('visibilitychange',visible);
    return()=>{cancelAnimationFrame(raf);document.removeEventListener('visibilitychange',visible);};
  },[active,fps]);
}
/** Re-renders every interval ms while active (for the seek bar clock). */
export function useTicker(active:boolean,interval:number){
  const [,setTick]=useState(0);
  useEffect(()=>{if(!active)return;const t=setInterval(()=>setTick(n=>(n+1)%1e6),interval);return()=>clearInterval(t);},[active,interval]);
}
export function formatTime(seconds:number):string{
  if(!Number.isFinite(seconds)||seconds<0)return '—:—';
  const s=Math.floor(seconds);const h=Math.floor(s/3600),m=Math.floor(s%3600/60),r=s%60;
  return h?`${h}:${String(m).padStart(2,'0')}:${String(r).padStart(2,'0')}`:`${m}:${String(r).padStart(2,'0')}`;
}
