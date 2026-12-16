// Listening-room visualizer drawn from the native loopback spectrum (state.audio.levels, 24 log bands, 10–40 Hz).
// Bands are resampled to 48 bins and eased toward each new report every frame (fast attack, slow release),
// so motion stays smooth between native updates. DPR is capped, the frame rate follows the performance
// setting, drawing stops while hidden or silent, and everything is released on unmount.
import {liveLevels,onAudioFrame} from '../live-audio';
import React,{useEffect,useRef} from 'react';
import type {VisualizerStyle} from './prefs';
import type {Palette} from './palette';

export const BINS=48;
const SILENCE=.012;
/** Linear resample of the native bands with a soft knee so loud passages do not clip. */
export function resampleLevels(levels:readonly number[]|null|undefined,out:Float32Array):Float32Array{
  const n=levels?.length||0;
  if(!levels||!n){out.fill(0);return out;}
  // Native already maps dB onto the dynamic range. A light shoulder leaves
  // percussion room to peak instead of lifting every band near the ceiling.
  const knee=1-Math.exp(-.62);
  for(let i=0;i<out.length;i++){
    const x=n===1?0:i*(n-1)/(out.length-1);const a=Math.floor(x),b=Math.min(n-1,a+1),f=x-a;
    let v=(levels[a]||0)*(1-f)+(levels[b]||0)*f;
    v=Number.isFinite(v)?Math.max(0,Math.min(1,v)):0;
    v*=.9+.25*i/(out.length-1); // gentle treble tilt: high bands carry less energy
    out[i]=Math.min(1,(1-Math.exp(-.62*v))/knee);
  }
  return out;
}
interface Particle {x:number;y:number;vx:number;vy:number;life:number;max:number;size:number;c:number}
type Ctx=CanvasRenderingContext2D;

function bars(ctx:Ctx,w:number,h:number,v:Float32Array,c:string[]){
  const gap=Math.max(1.5,w/BINS*.3),bw=Math.max(1,(w-gap*(BINS-1))/BINS);
  const g=ctx.createLinearGradient(0,h,0,0);g.addColorStop(0,c[0]);g.addColorStop(1,c[1]);
  ctx.fillStyle=g;ctx.beginPath();
  for(let i=0;i<BINS;i++){const bh=Math.max(2,v[i]*h*.9);ctx.roundRect(i*(bw+gap),h-bh,bw,bh,Math.min(bw/2,3));}
  ctx.fill();
}
function mirror(ctx:Ctx,w:number,h:number,v:Float32Array,c:string[]){
  const gap=Math.max(1.5,w/BINS*.3),bw=Math.max(1,(w-gap*(BINS-1))/BINS),mid=h/2;
  const g=ctx.createLinearGradient(0,0,0,h);g.addColorStop(0,c[0]);g.addColorStop(.5,c[1]);g.addColorStop(1,c[0]);
  ctx.fillStyle=g;ctx.beginPath();
  for(let i=0;i<BINS;i++){const bh=Math.max(1.5,v[i]*h*.46);ctx.roundRect(i*(bw+gap),mid-bh,bw,bh*2,Math.min(bw/2,3));}
  ctx.fill();
}
function waves(ctx:Ctx,w:number,h:number,v:Float32Array,c:string[],phase:number){
  const base=h*.7;
  for(let layer=2;layer>=0;layer--){
    const amp=h*.55*(1-layer*.2);const pts:[number,number][]=[];
    for(let i=0;i<BINS;i++){const wob=.7+.3*Math.sin(phase*(1.4+layer*.35)+i*.42+layer*1.7);pts.push([i/(BINS-1)*w,base-v[i]*amp*wob]);}
    const top=new Path2D();top.moveTo(pts[0][0],pts[0][1]);
    for(let i=1;i<pts.length;i++){const [px,py]=pts[i-1],[x,y]=pts[i];top.quadraticCurveTo(px,py,(px+x)/2,(py+y)/2);}
    top.lineTo(w,pts[pts.length-1][1]);
    const fill=new Path2D(top);fill.lineTo(w,h);fill.lineTo(0,h);fill.closePath();
    ctx.globalAlpha=.16+.1*(2-layer);ctx.fillStyle=c[layer];ctx.fill(fill);
    ctx.globalAlpha=.85-layer*.22;ctx.strokeStyle=c[layer];ctx.lineWidth=1.6;ctx.stroke(top);
  }
  ctx.globalAlpha=1;
}
function ring(ctx:Ctx,w:number,h:number,v:Float32Array,c:string[],phase:number){
  const cx=w/2,cy=h/2,m=Math.min(w,h),R=m*.31,len=m*.17,spokes=BINS*2;
  ctx.lineCap='round';ctx.lineWidth=Math.max(1.5,R*2*Math.PI/spokes*.42);
  for(let k=0;k<spokes;k++){
    const i=k<BINS?k:spokes-1-k;const a=k/spokes*Math.PI*2-Math.PI/2+phase*.12;
    const cos=Math.cos(a),sin=Math.sin(a),r2=R+2+Math.max(1.5,v[i]*len);
    ctx.strokeStyle=c[i<BINS/3?0:i<BINS*2/3?1:2];ctx.beginPath();ctx.moveTo(cx+cos*(R+2),cy+sin*(R+2));ctx.lineTo(cx+cos*r2,cy+sin*r2);ctx.stroke();
  }
  ctx.globalAlpha=.28;ctx.strokeStyle=c[2];ctx.lineWidth=1;ctx.beginPath();ctx.arc(cx,cy,R-2,0,Math.PI*2);ctx.stroke();ctx.globalAlpha=1;
}
function particles(ctx:Ctx,w:number,h:number,v:Float32Array,c:string[],list:Particle[],dt:number,reduced:boolean,carry:{n:number}){
  let low=0,all=0;for(let i=0;i<BINS;i++){all+=v[i];if(i<8)low+=v[i];}low/=8;all/=BINS;
  // A faint spectrum floor keeps the mode legible when few particles are alive.
  ctx.globalAlpha=.22;bars(ctx,w,h*.35,v,c);ctx.globalAlpha=1;
  if(reduced){for(let i=0;i<BINS;i+=2){ctx.fillStyle=c[i%3];ctx.beginPath();ctx.arc((i+.5)/BINS*w,h-v[i]*h*.8-4,2,0,Math.PI*2);ctx.fill();}return;}
  carry.n+=all*dt/16*3.2;
  while(carry.n>=1&&list.length<140){carry.n--;list.push({x:Math.random()*w,y:h+4,vx:(Math.random()-.5)*24,vy:-(30+Math.random()*60+low*220),life:0,max:1100+Math.random()*1500,size:1+Math.random()*2.2+low*2.2,c:(Math.random()*3)|0});}
  if(carry.n>4)carry.n=0;
  for(let i=list.length-1;i>=0;i--){
    const p=list[i];p.life+=dt;p.x+=p.vx*dt/1000;p.y+=p.vy*dt/1000*(1+low);
    if(p.life>p.max||p.y<-8){list.splice(i,1);continue;}
    ctx.globalAlpha=Math.sin(Math.PI*p.life/p.max)*.9;ctx.fillStyle=c[p.c];ctx.beginPath();ctx.arc(p.x,p.y,p.size,0,Math.PI*2);ctx.fill();
  }
  ctx.globalAlpha=1;
}

export function Visualizer({mode,levels,playing,palette,fps,reduced,className=''}:{mode:VisualizerStyle;levels:readonly number[]|null|undefined;playing:boolean;palette:Palette;fps:number;reduced:boolean;className?:string}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const live=useRef({playing,levels});live.current={playing,levels};
  const target=useRef(new Float32Array(BINS));const shown=useRef(new Float32Array(BINS));const wake=useRef<()=>void>(()=>{});
  useEffect(()=>{
    wake.current();
  },[levels,playing]);
  const colors=palette.colors.join(',');
  useEffect(()=>{
    const el=canvas.current;if(!el||mode==='off')return;
    const ctx=el.getContext('2d');if(!ctx)return;
    const c=colors.split(',');const list:Particle[]=[];const carry={n:0};
    let w=0,h=0,raf=0,last=0,phase=0;
    const start=()=>{if(!raf&&w&&h&&!document.hidden)raf=requestAnimationFrame(frame);};
    const resize=()=>{
      const dpr=Math.min(el.clientWidth>920?1.25:2,window.devicePixelRatio||1);w=el.clientWidth;h=el.clientHeight;
      el.width=Math.max(1,Math.round(w*dpr));el.height=Math.max(1,Math.round(h*dpr));ctx.setTransform(dpr,0,0,dpr,0,0);last=0;start();
    };
    const observer=new ResizeObserver(resize);
    const interval=1000/(reduced?8:Math.max(1,fps));
    const frame=(now:number)=>{
      raf=0;
      if(document.hidden||!w||!h)return;
      if(last&&now-last<interval-1.5){start();return;}
      const dt=last?Math.min(120,now-last):16;last=now;
      if(live.current.playing)resampleLevels(liveLevels(live.current.levels),target.current);else target.current.fill(0);
      const t=target.current,s=shown.current;let peak=0;
      for(let i=0;i<BINS;i++){const goal=t[i],cur=s[i];const tau=reduced?1:goal>cur?16:62;s[i]=cur+(goal-cur)*(1-Math.exp(-dt/tau));if(s[i]>peak)peak=s[i];if(goal>peak)peak=goal;}
      if(peak<SILENCE)s.fill(0);
      if(!reduced)phase+=dt*.0012;
      ctx.clearRect(0,0,w,h);
      if(mode==='bars')bars(ctx,w,h,s,c);
      else if(mode==='mirror')mirror(ctx,w,h,s,c);
      else if(mode==='waves')waves(ctx,w,h,s,c,phase);
      else if(mode==='ring')ring(ctx,w,h,s,c,phase);
      else particles(ctx,w,h,s,c,list,dt,reduced,carry);
      if(peak>=SILENCE||list.length)start();
    };
    wake.current=start;
    observer.observe(el);resize();
    const off=onAudioFrame(()=>{if(live.current.playing)start();});
    document.addEventListener('visibilitychange',start);
    return()=>{
      document.removeEventListener('visibilitychange',start);
      off();cancelAnimationFrame(raf);observer.disconnect();list.length=0;wake.current=()=>{};
    };
  },[mode,fps,reduced,colors]);
  if(mode==='off')return null;
  return <canvas ref={canvas} className={`mr-visualizer is-${mode} ${className}`} aria-hidden="true"/>;
}
