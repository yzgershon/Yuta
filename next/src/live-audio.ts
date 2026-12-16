import {bridge} from './bridge';

const history:number[]=Array(25).fill(0);
const silence=Object.freeze(Array(24).fill(0) as number[]);
const silentVoice=Object.freeze(Array(25).fill(0) as number[]);
const listeners=new Set<()=>void>();
let current:readonly number[]|null=null,lastAt=0,quiet=false;
let clients=0,dispose:(()=>void)|undefined;

// The fast stream stays outside React. Publish the start of silence exactly
// once so the last frame can decay, then leave the canvas asleep. Preserve
// the microphone tail long enough to draw the full voice history.
export function connectAudioStream(){
  if(++clients===1)dispose=bridge.subscribeLevels?.((levels,mic=0)=>{
    const voice=mic>.00175?Math.min(.9,Math.max(0,(20*Math.log10(mic)+55)/55)):0;
    history.shift();history.push(voice);
    current=levels;lastAt=performance.now();
    const silent=!levels.some(value=>value>.001)&&!history.some(value=>value>0);
    if(quiet&&silent)return;
    quiet=silent;
    for(const listener of listeners)listener();
  });
  return()=>{
    if(--clients===0){
      dispose?.();dispose=undefined;current=null;lastAt=0;quiet=false;history.fill(0);
    }
  };
}

export function liveLevels(fallback?:readonly number[]|null):readonly number[]{
  return current?(performance.now()-lastAt<400?current:silence):fallback||silence;
}
export function onAudioFrame(listener:()=>void){
  listeners.add(listener);
  return()=>{listeners.delete(listener);};
}
export function liveVoice(){return performance.now()-lastAt<400?history:silentVoice;}
