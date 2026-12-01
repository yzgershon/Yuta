import React from 'react';
import type {AppState} from './contract';
import {I} from './components';
import {CompactSpectrum} from './spectrum';
import './compact.css';
export function shortTrack(title:string){return title.replace(/\s*[([]\s*(?:feat\.?|ft\.?|with)\b.*?[)\]]/gi,'').replace(/\s+(?:feat\.?|ft\.?)\s+.+$/i,'').trim()||title;}
export function CompactMedia({state,microphone=false}:{state:AppState;microphone?:boolean}){
 const m=state.media;
 return <span className={`compact-media ${microphone?'compact-voice':''}`}>
  <span className="compact-art">{!microphone&&m?.artwork?<img src={m.artwork} alt=""/>:<I name={microphone?'mic':'media'} size={17}/>}</span>
  <span className="compact-title">{microphone?'Microphone in use':shortTrack(m?.title||'Now playing')}</span>
  {(microphone||state.settings.musicVisualizer)&&<CompactSpectrum voice={microphone} playing={microphone||m?.playing} levels={state.audio?.levels} width={66} height={23}/>}
 </span>;
}
export function StatusBattery({value,charging=false,compact=false}:{value:number;charging?:boolean;compact?:boolean}){
 const percent=Math.max(0,Math.min(100,Math.round(value)));
 return <span className={`status-battery ${charging?'charging':''} ${compact?'small':''}`} aria-label={`${percent}% battery${charging?', charging':''}`}><b>{percent}<small>%</small></b><span className="status-battery-shell"><span className="status-battery-fill" style={{width:`${percent}%`}}/>{charging&&<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{color:percent>=60?'#14291e':'#b0f3c5'}} ><path d="M7 0 2 7h3l-1 5 6-7H7z"/></svg>}</span></span>;
}
