import React, {useEffect,useLayoutEffect,useRef,type RefObject} from 'react';
import type {AppState} from './contract';
import {liveLevels,onAudioFrame} from './live-audio';
import {useArtworkPalette,songStyle} from './media/palette';
import {reactiveLight} from './media/rim-motion';
import './rim.css';

type Props={
  state:AppState;scene:string;island:RefObject<HTMLElement>;scale:number;
  active:boolean;reduced:boolean;expires?:number;
};

function toneFor(scene:string,state:AppState){
  if(scene==='track'||scene==='music'||scene==='open')return 'music';
  if(scene==='hud')return state.hud?.muted?'mute':state.hud?.kind||'volume';
  if(scene==='charging')return 'charging';
  if(scene==='notification'||scene==='ring')return state.notification?.provider==='whatsapp'?'mint':'blue';
  if(scene==='low'||scene==='battery'||scene.endsWith('error'))return 'mute';
  if(scene.startsWith('bt')||scene==='usb')return 'bluetooth';
  if(scene.includes('flow')||scene==='voice')return 'flow';
  return 'mint';
}

// This layer participates in neither shell layout nor Win32 hit testing.
// Follow the moving outline, including non-centred anchors and Windows scale.
export function Rim({state,scene,active,island,reduced,scale,expires}:Props){
  const tone=toneFor(scene,state);
  const meter=tone==='volume'||tone==='brightness';
  const level=Math.max(0,Math.min(100,state.hud?.value||0));
  const stage=useRef<HTMLDivElement>(null),trace=useRef<SVGPathElement>(null);
  const still=reduced||(state.performanceProfile||state.settings.performance)==='saver';
  const art=tone==='music'?state.media?.artwork||state.morph?.artwork:null;
  const palette=useArtworkPalette(art);
  const playing=tone==='music'&&!!state.media?.playing;
  const stamp=scene==='music'?state.morph?.id:scene==='notification'?state.notification?.id:tone;
  const anchor=state.layout?.anchor;
  useLayoutEffect(()=>{
    const notch=island.current,root=stage.current,path=trace.current;
    if(!notch||!root||!path)return;
    const draw=()=>{
      const w=root.clientWidth,rect=notch.getBoundingClientRect();
      const l=rect.left,r=rect.right,h=Math.max(1,rect.bottom);
      const ear=23*scale,tip=Math.min(.44*h,25*scale),bend=Math.min(.56*h,41*scale);
      const a=Math.min(.28*h,9*scale),b=Math.min(.12*h,8*scale);
      root.style.setProperty('--center',(l+r)/2+'px');
      root.style.setProperty('--lip',h+'px');
      root.style.setProperty('--span',rect.width+'px');
      root.style.setProperty('--reach',String(50*(rect.width+2*h)/(w+2*h)));
      path.setAttribute('d',[
        'M0 1 H',l-ear,'C',l-7*scale,1,l,a,l,tip,'V',h-bend,
        'C',l,h-b,l+9*scale,h,l+31*scale,h,'H',r-31*scale,
        'C',r-9*scale,h,r,h-b,r,h-bend,'V',tip,
        'C',r,a,r+7*scale,1,r+ear,1,'H',w,
      ].join(' '));
    };
    draw();
    const observer=new ResizeObserver(draw);
    observer.observe(notch);observer.observe(root);
    return()=>observer.disconnect();
  },[island,scale,anchor,active]);

  useEffect(()=>{
    const root=stage.current;
    if(!root||still||!playing)return;
    const light=reactiveLight(root);
    let last=0,silent=true;
    let stale:ReturnType<typeof setTimeout>;
    const clear=()=>{silent=true;light.reset();};
    const off=onAudioFrame(()=>{
      const time=performance.now();
      if(document.hidden||time-last<28)return;
      const values=liveLevels();
      let peak=0,total=0;
      for(const value of values){peak=Math.max(peak,value);total+=value;}
      if(peak<.003){if(!silent)clear();return;}
      silent=false;last=time;
      const energy=Math.min(1,peak*.42+total/Math.max(1,values.length)*1.16);
      light.update(values,energy,time);
      clearTimeout(stale);stale=setTimeout(clear,420);
    });
    return()=>{off();clearTimeout(stale);clear();};
  },[playing,still,scene]);

  useEffect(()=>{
    const root=stage.current;if(!root||tone!=='flow'||still)return;
    const value=Math.min(1,Math.max(0,state.flow?.level??.35));
    root.style.setProperty('--bass',String(value));
    root.style.setProperty('--high',String(.25+.64*value));
    return()=>{root.style.removeProperty('--bass');root.style.removeProperty('--high');};
  },[state.flow?.level,tone,still]);

  useEffect(()=>{
    const root=stage.current;
    if(!root||!expires||still)return;
    const id=setTimeout(()=>{root.dataset.end='true';},Math.max(0,expires-Date.now()-220));
    return()=>{clearTimeout(id);delete root.dataset.end;};
  },[expires,scene,still]);

  return <div ref={stage} className="rim" data-tone={tone} data-playing={playing} data-static={still}
    data-open={scene==='open'} aria-hidden="true"
    style={{...songStyle(palette),'--meter':level+'%'} as React.CSSProperties}>
      <div className="rim-aura" aria-hidden="true">
        <div className="rim-crown" />
        <svg className="rim-trace" width="100%" height="100%" fill="none" stroke="url(#rim-light-ramp)">
          <use href="#song-rim" className="rim-diffuse" strokeWidth="22" />
          <use href="#song-rim" className="rim-bloom" strokeWidth="8" />
        </svg>
        <div className="rim-pools">
          <i />
          <i />
          <i />
        </div>
        <div className="rim-cast" key={stamp} />
        {meter && <div className="rim-cursor" />}
        <svg className="rim-silk" viewBox="0 0 600 100" preserveAspectRatio="none" fill="none">
          <defs>
            <linearGradient id="rim-thread-ramp">
              <stop stopColor="var(--a)" stopOpacity="0" />
              <stop offset=".24" stopColor="var(--a)" />
              <stop offset=".51" stopColor="var(--core)" />
              <stop offset=".76" stopColor="var(--b)" />
              <stop offset="1" stopColor="var(--b)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <g stroke="url(#rim-thread-ramp)">
            {[0, 1, 2, 3, 4].map((i) => (
              <path key={i} className="rim-thread" />
            ))}
          </g>
        </svg>
      </div>
      <div className="rim-edge" aria-hidden="true" data-meter={meter}>
        <svg className="rim-trace" width="100%" height="100%" fill="none" strokeLinecap="round">
          <defs>
            <path id="song-rim" ref={trace} pathLength="100" />
            <linearGradient id="rim-light-ramp">
              <stop stopColor="var(--a)" />
              <stop offset=".31" stopColor="var(--a)" />
              <stop offset=".5" stopColor="var(--core)" />
              <stop offset=".69" stopColor="var(--b)" />
              <stop offset="1" stopColor="var(--b)" />
            </linearGradient>
          </defs>
          <g stroke="url(#rim-light-ramp)">
            <use href="#song-rim" className="rim-outline" strokeWidth="2" />
            <use href="#song-rim" className="rim-core" stroke="#fff" strokeWidth=".85" />
            <g stroke="white" className="rim-glints" strokeWidth="2.1" strokeDasharray="3 100">
              <use href="#song-rim" />
              <use href="#song-rim" />
            </g>
            {meter && (
              <use
                href="#song-rim"
                strokeWidth="2.2"
                className="rim-meter"
                strokeDasharray="100"
                strokeDashoffset={100 - level}
              />
            )}
          </g>
          <use
            key={stamp}
            href="#song-rim"
            stroke="white"
            strokeWidth="1.35"
            strokeDasharray="12 100"
            className="rim-flare"
          />
        </svg>
      </div>
  </div>;
}
