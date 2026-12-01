// Companion: an approved 2x2 expression sheet (idle, anticipate, chew, happy) shown as a fixed sprite.
// Poses crossfade. Only the chew pose moves, and only inside a feathered mouth/cheek patch that is
// transformed on the compositor, so hair, head outline and body stay registered (no whole-head scaling).
// Sprite files are user-approved assets in public/companions. If one is missing, a neutral pocket glyph
// is shown instead. This component never draws a character itself.
import React,{useEffect,useState} from 'react';
import {I} from './components';
import './companion.css';

export type CompanionId='yuta'|'panda'|'rika';
export type CompanionMood='idle'|'anticipate'|'chew'|'happy';

interface Sheet {
  name:string;
  /** Relative to the renderer document (Vite public dir). */
  sprite:string;
  /** Mouth centre in % of one 627 px cell; the chew patch is anchored here. */
  mouth:[number,number];
  /** Half-width/half-height of the feathered chew patch in % of the cell. */
  patch:[number,number];
  /** Chew amplitude multiplier (1 = base keyframes). A small mouth needs more to be visible at 128 px. */
  chew:number;
  /** Lowest opaque row in % of the cell; used to stand the figure on the same floor. */
  foot:number;
  /** True once the mouth/patch numbers have been checked against the sheet at 2x. */
  calibrated:boolean;
}
// All three were measured on their chew cells (reference/claude/home-fixture/calib and tools/zoom-grid.cjs):
// mouth = centre of the mouth-line bounding box; patch reaches the blush/cheek puffs but stops inside the
// face outline at mouth height (about 36–67 % for Yuta, 25–76 % for Rika), so the outline never moves.
export const COMPANIONS:Record<CompanionId,Sheet>={
  yuta:{name:'Yuta',sprite:'companions/yuta-v2.png',mouth:[52.2,47.2],patch:[14,7],chew:2.5,foot:96.7,calibrated:true},
  panda:{name:'Panda',sprite:'companions/panda-v2.png',mouth:[53,42],patch:[21,9.5],chew:1,foot:90.4,calibrated:true},
  rika:{name:'Rika',sprite:'companions/rika-v2.png',mouth:[51.5,48.9],patch:[22,9],chew:1.5,foot:96,calibrated:true},
};
export const COMPANION_IDS=Object.keys(COMPANIONS) as CompanionId[];
export const companionId=(value:unknown):CompanionId=>value==='panda'||value==='rika'?value:'yuta';
const moodLabel:Record<CompanionMood,string>={idle:'resting',anticipate:'ready for your file',chew:'tucking your file away',happy:'happy'};

// Horizontal crop shared by every sheet (the figures sit between ~13% and ~87% of a cell).
const CROP_LEFT=.12,CROP_WIDTH=.76;
const FLOOR=97;

type Status='loading'|'ready'|'missing';
const status=new Map<string,Status>();
const waiting=new Map<string,Set<(s:Status)=>void>>();
function resolveSprite(src:string){return new URL(src,document.baseURI).href;}
function useSprite(src:string):Status{
  const [value,setValue]=useState<Status>(()=>status.get(src)||'loading');
  useEffect(()=>{
    const known=status.get(src);
    if(known&&known!=='loading'){setValue(known);return;}
    let listeners=waiting.get(src);
    if(!listeners){
      listeners=new Set();waiting.set(src,listeners);status.set(src,'loading');
      const image=new Image();image.decoding='async';
      const settle=(s:Status)=>{status.set(src,s);const set=waiting.get(src);waiting.delete(src);set?.forEach(fn=>fn(s));};
      image.onload=()=>settle('ready');image.onerror=()=>settle('missing');image.src=src;
    }
    listeners.add(setValue);
    return()=>{listeners?.delete(setValue);};
  },[src]);
  return value;
}

export interface CompanionProps {
  character?:CompanionId|string;
  mood?:CompanionMood;
  /** Rendered height in CSS px. Width is 76% of this. */
  size?:number;
  /** Accessible name. Pass '' when a parent control already describes the companion. */
  label?:string;
  className?:string;
}
export function Companion({character='yuta',mood='idle',size=96,label,className=''}:CompanionProps){
  const id=companionId(character);const sheet=COMPANIONS[id];
  const src=resolveSprite(sheet.sprite);const loaded=useSprite(src);
  const name=label===undefined?`${sheet.name}, ${moodLabel[mood]}`:label;
  const vars={
    '--size':`${size}px`,
    '--sprite':`url("${src}")`,
    '--mx':`${sheet.mouth[0]}%`,'--my':`${sheet.mouth[1]}%`,
    '--px':`${sheet.patch[0]}%`,'--py':`${sheet.patch[1]}%`,'--chew-k':sheet.chew,
    '--lift':`${((FLOOR-sheet.foot)/100*size).toFixed(2)}px`,
    '--crop':`${(-CROP_LEFT*size).toFixed(2)}px`,
    // Mouth position inside the cropped frame, for the morsel.
    '--mouth-x':`${((sheet.mouth[0]/100-CROP_LEFT)*size).toFixed(2)}px`,
    '--mouth-y':`${(sheet.mouth[1]/100*size+(FLOOR-sheet.foot)/100*size).toFixed(2)}px`,
  } as React.CSSProperties;
  const a11y=name?{role:'img','aria-label':name}:{'aria-hidden':true as const};
  if(loaded==='missing')return <span className={`companion companion-missing is-${mood} ${className}`} style={vars} {...a11y}><span className="companion-placeholder" aria-hidden="true"><I name="shelf" size={Math.round(size*.26)}/></span></span>;
  return <span className={`companion companion-${id} is-${mood} ${loaded==='ready'?'is-ready':''} ${className}`} data-mood={mood} style={vars} {...a11y}>
    <span className="companion-glow" aria-hidden="true"/>
    <span className="companion-frame" aria-hidden="true">
      <span className="companion-pose pose-idle"/>
      <span className="companion-pose pose-anticipate"/>
      <span className="companion-pose pose-chew"><span className="companion-chew"/></span>
      <span className="companion-pose pose-happy"/>
    </span>
    {mood==='chew'&&<span className="companion-morsel" aria-hidden="true"><I name="file" size={Math.max(9,Math.round(size*.11))}/></span>}
  </span>;
}
