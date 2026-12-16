// Artwork palette reads local data or the private in-memory image protocol.
import {useEffect,useState,type CSSProperties} from 'react';

export interface Palette {
  /** Three representative colours, most prominent first. */
  colors:[string,string,string];
  /** A vivid, readable accent on dark backgrounds. */
  accent:string;
  /** A very dark tint of the cover for shading. */
  shade:string;
  light?:[string,string,string];
  fallback:boolean;
}
export const fallbackPalette:Palette={colors:['#a99aef','#6d9eea','#7579dd'],accent:'#a99aef',shade:'rgb(6,7,17)',fallback:true};

type RGB=[number,number,number];
function toHsl([r,g,b]:RGB):[number,number,number]{
  r/=255;g/=255;b/=255;const max=Math.max(r,g,b),min=Math.min(r,g,b);const l=(max+min)/2;
  if(max===min)return [0,0,l];
  const d=max-min;const s=l>.5?d/(2-max-min):d/(max+min);
  const h=max===r?(g-b)/d+(g<b?6:0):max===g?(b-r)/d+2:(r-g)/d+4;
  return [h*60,s,l];
}
function fromHsl(h:number,s:number,l:number):RGB{
  const k=(n:number)=>(n+h/30)%12;const a=s*Math.min(l,1-l);
  const f=(n:number)=>l-a*Math.max(-1,Math.min(k(n)-3,Math.min(9-k(n),1)));
  return [Math.round(f(0)*255),Math.round(f(8)*255),Math.round(f(4)*255)];
}
const hex=(c:RGB)=>'#'+c.map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join('');
const hueGap=(a:number,b:number)=>{const d=Math.abs(a-b)%360;return d>180?360-d:d;};

/** Pure palette selection from RGBA pixel data (exported for tests and reuse). */
export function paletteFromPixels(data:Uint8ClampedArray):Palette{
  const buckets=new Map<number,{n:number;r:number;g:number;b:number}>();
  for(let i=0;i<data.length;i+=4){
    if(data[i+3]<200)continue;
    const r=data[i],g=data[i+1],b=data[i+2];
    const key=(r>>4)<<8|(g>>4)<<4|(b>>4);
    const bucket=buckets.get(key);
    if(bucket){bucket.n++;bucket.r+=r;bucket.g+=g;bucket.b+=b;}else buckets.set(key,{n:1,r,g,b});
  }
  const candidates=[...buckets.values()].map(b=>{
    const rgb:RGB=[b.r/b.n,b.g/b.n,b.b/b.n];const [h,s,l]=toHsl(rgb);
    const light=l<.07||l>.96?.04:1-Math.abs(l-.5)*.9;
    return {rgb,h,s,l,n:b.n,score:b.n*(.22+s)*light};
  }).sort((a,b)=>b.score-a.score);
  if(!candidates.length)return fallbackPalette;
  const picks:typeof candidates=[];
  for(const c of candidates){
    if(picks.every(p=>hueGap(p.h,c.h)>26||Math.abs(p.l-c.l)>.28||(p.s<.15)!==(c.s<.15)))picks.push(c);
    if(picks.length===3)break;
  }
  const colorful=picks.filter(p=>p.s>=.18);
  const base=colorful[0]||picks[0];
  while(picks.length<3){const [h,s,l]=[base.h+(picks.length===1?32:-32),Math.max(base.s,.25),Math.min(.7,Math.max(.4,base.l))];const rgb=fromHsl((h+360)%360,s,l);picks.push({...base,rgb,h,s,l});}
  const vivid=[...picks].sort((a,b)=>b.s-a.s)[0];
  const accent=vivid.s<.12?'#e4e4e7':hex(fromHsl(vivid.h,Math.max(.55,Math.min(.9,vivid.s)),Math.max(.58,Math.min(.7,vivid.l))));
  const shade=hex(fromHsl(base.h,Math.min(.5,base.s),.07));
  // Pick luminous colours from the cover itself, including small, bright
  // details on otherwise very dark artwork. Ignore near-neutral pixels.
  const hues=new Float32Array(36);
  for(const c of candidates){
    const high=Math.max(...c.rgb),chroma=high-Math.min(...c.rgb);
    if(high<48||chroma<15)continue;
    hues[Math.round(c.h/10)%36]+=c.n*chroma*(high/255)**1.4;
  }
  const primary=hues.indexOf(Math.max(...hues));
  let offset=0,score=0;
  for(let i=0;i<36;i++){
    const distance=(i-primary+54)%36-18;
    const weight=hues[i]*Math.min(10,Math.abs(distance))**1.5;
    if(Math.abs(distance)>=4&&weight>score){offset=distance;score=weight;}
  }
  const center=primary*10+offset*5,spread=Math.max(28,Math.abs(offset)*5);
  const light:Palette['light']=hues[primary]
    ?[hex(fromHsl((center-spread+360)%360,1,.63)),hex(fromHsl((center+360)%360,1,.60)),hex(fromHsl((center+spread+360)%360,1,.63))]
    :['#8c90fb','#c9ddff','#89afff'];
  return {light,colors:[hex(picks[0].rgb),hex(picks[1].rgb),hex(picks[2].rgb)],accent,shade,fallback:false};
}

const cache=new Map<string,Palette>();
const inflight=new Map<string,Promise<Palette>>();
export function extractPalette(src:string):Promise<Palette>{
  const request=inflight.get(src);
  if(request)return request;
  const pending=readArtwork(src).finally(()=>inflight.delete(src));
  inflight.set(src,pending);
  return pending;
}
export function songStyle(palette:Palette):CSSProperties{
  const [a,b,c]=palette.light??['#9971ff','#6e96ff','#5addff'];
  return {'--song-a':a,'--song-b':b,'--song-c':c,'--song-tint':palette.accent,'--song-shade':palette.shade} as CSSProperties;
}
async function readArtwork(src:string):Promise<Palette>{
  const hit=cache.get(src);if(hit)return hit;
  const image=new Image();image.decoding='async';if(src.startsWith('yuta-asset:'))image.crossOrigin='anonymous';image.src=src;
  await image.decode();
  const size=36;const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return fallbackPalette;
  ctx.drawImage(image,0,0,size,size);
  const palette=paletteFromPixels(ctx.getImageData(0,0,size,size).data);
  cache.set(src,palette);
  if(cache.size>24)cache.delete(cache.keys().next().value as string);
  return palette;
}
export function useArtworkPalette(src:string|null|undefined):Palette{
  const [palette,setPalette]=useState<Palette>(()=>(src&&cache.get(src))||fallbackPalette);
  useEffect(()=>{
    if(!src){setPalette(fallbackPalette);return;}
    let live=true;
    extractPalette(src).then(p=>{if(live)setPalette(p);},()=>{if(live)setPalette(fallbackPalette);});
    return()=>{live=false;};
  },[src]);
  return palette;
}
