import {bridge} from './bridge';
let voice=0;const history:number[]=Array(25).fill(0);
let current:readonly number[]|null=null,lastAt=0;
let clients=0,dispose:(()=>void)|undefined;
const listeners=new Set<()=>void>();const silence=Object.freeze(Array(24).fill(0) as number[]);
// A high-rate spectrum must not re-render the complete app, iframe and lists.
// Canvas consumers read this tiny stream directly; ordinary UI stays event based.
export function connectAudioStream(){
 if(++clients===1)dispose=bridge.subscribeLevels?.((levels,mic=0)=>{voice=Math.min(.9,Math.max(0,(20*Math.log10(Math.max(.0001,mic))+55)/55));history.shift();history.push(voice);current=levels;lastAt=performance.now();for(const listener of listeners)listener();});
 return()=>{if(--clients===0){dispose?.();dispose=undefined;current=null;}};
}
export function liveLevels(fallback?:readonly number[]|null):readonly number[]{return current?(performance.now()-lastAt<400?current:silence):fallback||silence;}
export function onAudioFrame(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};}

export function liveVoice(){return performance.now()-lastAt<400?history:history.map(()=>0);}
