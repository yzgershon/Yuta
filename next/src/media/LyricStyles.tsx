// The sixteen lyric styles. Every style reads the same cursor (current line and, when the source supplies
// word timings, current word). Line-only lyrics animate per line; no style estimates word timings.
// Continuous motion uses CSS variables the room writes each frame: --lp (line progress), --wp (word
// progress) and --beat (smoothed low-band audio energy).
import React,{Component,memo,useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {LyricLine} from './types';
import type {LyricStyle} from './prefs';

export interface Cursor {line:number;word:number}
export interface LyricViewProps {style:LyricStyle;lines:LyricLine[];cursor:Cursor;seek?:(index:number)=>void;reduced:boolean}
type LineState='past'|'now'|'next';
type WordState='sung'|'now'|'todo';
interface Token {text:string;space:boolean;k:number}
type Vars=React.CSSProperties&Record<`--${string}`,string|number>;

export function tokens(line:LyricLine):Token[]{
  if(line.words?.length)return line.words.map((w,k)=>({text:w.text.trim(),space:/\s$/.test(w.text),k})).filter(t=>t.text);
  const parts=line.text.split(/\s+/).filter(Boolean);
  return parts.map((text,k)=>({text,space:k<parts.length-1,k}));
}
const synced=(line:LyricLine)=>!!line.words?.length;
const isGap=(line:LyricLine|undefined)=>!!line&&!line.text.trim()&&!synced(line);
const lineState=(i:number,current:number):LineState=>i<current?'past':i===current?'now':'next';
function wordState(state:LineState,line:LyricLine,wi:number,k:number):WordState{
  if(state==='past')return 'sung';
  if(state==='next')return 'todo';
  if(!synced(line))return 'sung';
  return k<wi?'sung':k===wi?'now':'todo';
}
function hash(n:number){const x=Math.sin(n*12.9898)*43758.5453;return x-Math.floor(x);}

const Gap=()=><span className="mr-gap" role="img" aria-label="Instrumental break"><i/><i/><i/></span>;
function Words({line,state,wi,render}:{line:LyricLine;state:LineState;wi:number;render?:(t:Token)=>React.ReactNode}){
  return <>{tokens(line).map(t=><React.Fragment key={t.k}>
    <span className={`mr-w is-${wordState(state,line,wi,t.k)}`} data-k={t.k} style={{'--k':t.k} as Vars}>{render?render(t):t.text}</span>{t.space?' ':null}
  </React.Fragment>)}</>;
}
function Body({line,state,wi}:{line:LyricLine;state:LineState;wi:number}){return isGap(line)?<Gap/>:<Words line={line} state={state} wi={wi}/>;}
function seekProps(i:number,seek?:(i:number)=>void){
  if(!seek)return {};
  return {role:'button',tabIndex:0,title:'Play from here',onClick:()=>seek(i),onKeyDown:(e:React.KeyboardEvent)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();seek(i);}}};
}
function Shell({i,state,seek,className='',style,children}:{i:number;state:LineState;seek?:(i:number)=>void;className?:string;style?:Vars;children:React.ReactNode}){
  return <div className={`mr-line is-${state} ${className}`} style={style} {...seekProps(i,seek)}>{children}</div>;
}

// ---------------------------------------------------------------------------------------------- list styles
type ListVariant='classic'|'blur'|'branches'|'code';
const ListLine=memo(function ListLine({variant,line,i,state,wi,d,seek}:{variant:ListVariant;line:LyricLine;i:number;state:LineState;wi:number;d:number;seek?:(i:number)=>void}){
  const style={'--d':d} as Vars;
  if(variant==='code')return <Shell i={i} state={state} seek={seek} style={style}>
    <span className="mr-ln">{i+1}</span>
    <span className="mr-code-text">{state==='past'
      ?<span className="mr-cmt">{'// '}{line.text||'…'}</span>
      :<>{state==='now'&&<span className="mr-prompt">{'> '}</span>}{isGap(line)?<span className="mr-cmt">{'/* instrumental */'}</span>:<Words line={line} state={state} wi={wi}/>}{state==='now'&&<span className="mr-caret"/>}</>}
    </span>
  </Shell>;
  if(variant==='branches')return <Shell i={i} state={state} seek={seek} style={style}><span className="mr-node"/><span className="mr-branch"/><span className="mr-text"><Body line={line} state={state} wi={wi}/></span></Shell>;
  return <Shell i={i} state={state} seek={seek} style={style}><Body line={line} state={state} wi={wi}/></Shell>;
});
function useBoxSize(ref:React.RefObject<HTMLElement>){
  const [size,setSize]=useState('');
  useEffect(()=>{const el=ref.current;if(!el)return;const ro=new ResizeObserver(()=>setSize(`${el.clientWidth}x${el.clientHeight}`));ro.observe(el);return()=>ro.disconnect();},[ref]);
  return size;
}
function ListView({lines,cursor,seek,variant,anchor=.42}:{lines:LyricLine[];cursor:Cursor;seek?:(i:number)=>void;variant:ListVariant;anchor?:number}){
  const box=useRef<HTMLDivElement>(null),track=useRef<HTMLDivElement>(null);const size=useBoxSize(box);
  useLayoutEffect(()=>{
    const b=box.current,t=track.current;if(!b||!t)return;
    const el=t.children[Math.max(0,cursor.line)] as HTMLElement|undefined;if(!el)return;
    t.style.transform=`translate3d(0,${Math.round(b.clientHeight*anchor-(el.offsetTop+el.offsetHeight/2))}px,0)`;
  },[cursor.line,lines,size,anchor]);
  return <div ref={box} className={`mr-list mr-${variant}`}><div ref={track} className="mr-list-track">
    {lines.map((line,i)=>{const state=lineState(i,cursor.line);return <ListLine key={i} variant={variant} line={line} i={i} state={state} wi={state==='now'?cursor.word:-1} d={Math.min(8,Math.abs(i-Math.max(0,cursor.line)))} seek={seek}/>;})}
  </div></div>;
}

// ---------------------------------------------------------------------------------------------- wheel
function WheelView({lines,cursor,seek}:{lines:LyricLine[];cursor:Cursor;seek?:(i:number)=>void}){
  const c=Math.max(0,cursor.line);const items:number[]=[];for(let i=Math.max(0,c-4);i<Math.min(lines.length,c+5);i++)items.push(i);
  return <div className="mr-wheel"><div className="mr-wheel-drum">{items.map(i=>{
    const state=lineState(i,cursor.line);const d=i-c;
    return <Shell key={i} i={i} state={state} seek={seek} className="mr-wheel-line" style={{'--d':d,'--ad':Math.abs(d)} as Vars}><Body line={lines[i]} state={state} wi={state==='now'?cursor.word:-1}/></Shell>;
  })}</div></div>;
}

// ---------------------------------------------------------------------------------------------- focus styles
type FocusVariant='pop'|'neon'|'warp'|'poster'|'echo'|'pulse'|'rain'|'ball';
function Upcoming(){return <div className="mr-line is-now"><Gap/></div>;}
function FocusView({lines,cursor,seek,variant,reduced}:{lines:LyricLine[];cursor:Cursor;seek?:(i:number)=>void;variant:FocusVariant;reduced:boolean}){
  const c=cursor.line;const now=lines[c];const prev=c>0?lines[c-1]:undefined;const next=lines[c+1];
  const showPrev=variant!=='poster'&&variant!=='pulse';
  const lineOnly=!!now&&!synced(now);
  let main:React.ReactNode;
  if(!now)main=<Upcoming/>;
  else if(isGap(now))main=<Shell i={c} state="now" seek={seek}><Gap/></Shell>;
  else main=<Shell i={c} state="now" seek={seek}>{
    variant==='ball'?<BallLine line={now} wi={cursor.word}/>:
    variant==='poster'?<PosterLine line={now} wi={cursor.word}/>:
    variant==='rain'?<Words line={now} state="now" wi={cursor.word} render={t=>[...t.text].map((ch,j)=><i key={j} style={{'--j':j} as Vars}>{ch}</i>)}/>:
    variant==='echo'?<EchoLine line={now} wi={cursor.word} lineKey={c} reduced={reduced}/>:
    <Words line={now} state="now" wi={cursor.word}/>
  }</Shell>;
  return <div className={`mr-focus mr-${variant}`}>
    <div className="mr-focus-prev">{showPrev&&prev&&!isGap(prev)&&<Shell key={c-1} i={c-1} state="past" seek={seek}>{prev.text}</Shell>}</div>
    <div key={c} className={`mr-focus-now ${lineOnly?'is-lineonly':''}`}>{main}</div>
    <div className="mr-focus-next">{next&&!isGap(next)&&<Shell i={c+1} state="next" seek={seek}>{variant==='pulse'?<Words line={next} state="next" wi={-1}/>:next.text}</Shell>}</div>
  </div>;
}
function BallLine({line,wi}:{line:LyricLine;wi:number}){
  const box=useRef<HTMLSpanElement>(null);const size=useBoxSize(box);const [pos,setPos]=useState<{x:number;y:number}|null>(null);
  const k=synced(line)?Math.max(0,wi):0;
  useLayoutEffect(()=>{
    const el=box.current?.querySelector<HTMLElement>(`[data-k="${k}"]`);
    setPos(el?{x:el.offsetLeft+el.offsetWidth/2,y:el.offsetTop}:null);
  },[line,k,size]);
  return <span ref={box} className="mr-ball-box"><Words line={line} state="now" wi={wi}/>
    {pos&&<span className="mr-ball-dot" style={{transform:`translate(${pos.x}px,${pos.y}px)`}}><i key={`${k}`}/></span>}
  </span>;
}
function PosterLine({line,wi}:{line:LyricLine;wi:number}){
  const list=tokens(line);const longest=Math.max(0,...list.map(t=>t.text.length));
  const scale=list.length<=3?1.3:list.length<=6?1.08:list.length<=10?.9:.74;
  return <span className="mr-poster-block" style={{'--ps':scale} as Vars}>{list.map(t=>{
    const len=[...t.text].length;const size=len===longest&&len>3?'xl':len<=3?'sm':t.k%3===1?'lg':'md';
    return <span key={t.k} className={`mr-w mr-pw-${size} tone-${t.k%3} is-${wordState('now',line,wi,t.k)}`} data-k={t.k} style={{'--k':t.k} as Vars}>{t.text}</span>;
  })}</span>;
}
function EchoLine({line,wi,lineKey,reduced}:{line:LyricLine;wi:number;lineKey:number;reduced:boolean}){
  // The ripple copies repeat the whole phrase with the same spacing, so they stay aligned with the line.
  const text=tokens(line).map(t=>t.text+(t.space?' ':'')).join('');
  const started=!synced(line)||wi>=0;
  return <span className="mr-echo-box">
    <span className="mr-echo-main"><Words line={line} state="now" wi={wi}/></span>
    {!reduced&&started&&[0,1,2].map(n=><span key={`${lineKey}-${wi}-${n}`} className="mr-echo-copy" style={{'--n':n} as Vars} aria-hidden="true">{text}</span>)}
  </span>;
}

// ---------------------------------------------------------------------------------------------- fisheye
function chunkTokens(line:LyricLine):Token[][]{
  const out:Token[][]=[];let cur:Token[]=[];
  for(const t of tokens(line)){cur.push(t);if(cur.length>=4||/[,.;:!?]$/.test(t.text)){out.push(cur);cur=[];}}
  if(cur.length)out.push(cur);return out;
}
function FisheyeView({lines,cursor,seek}:{lines:LyricLine[];cursor:Cursor;seek?:(i:number)=>void}){
  const c=cursor.line;const line=lines[c];
  const tail=(i:number)=>{const l=lines[i];if(!l||isGap(l))return null;const g=chunkTokens(l);return g[g.length-1];};
  const head=(i:number)=>{const l=lines[i];if(!l||isGap(l))return null;return chunkTokens(l)[0]||null;};
  let center:Token[]|null=null,prev:Token[]|null=c>0?tail(c-1):null,next:Token[]|null=head(c+1),key=`${c}`;
  if(line&&!isGap(line)){
    if(synced(line)){
      const groups=chunkTokens(line);const at=Math.max(0,groups.findIndex(g=>g.some(t=>t.k===Math.max(0,cursor.word))));
      center=groups[at];key=`${c}-${at}`;
      if(at>0)prev=groups[at-1];
      if(at<groups.length-1)next=groups[at+1];
    }else center=tokens(line);
  }
  const text=(g:Token[]|null)=>g?g.map(t=>t.text).join(' '):'';
  return <div className="mr-fisheye">
    <div className="mr-fe-prev">{text(prev)}</div>
    <div key={key} className="mr-fe-now">{center&&line?<Shell i={c} state="now" seek={seek}>{center.map(t=>{
      const ws=wordState('now',line,cursor.word,t.k);const dist=synced(line)?Math.abs(t.k-cursor.word):1;
      return <React.Fragment key={t.k}><span className={`mr-w is-${ws}`} style={{'--m':dist===0?1.2:dist===1?1:.88} as Vars}>{t.text}</span>{' '}</React.Fragment>;
    })}</Shell>:<Upcoming/>}</div>
    <div className="mr-fe-next">{text(next)}</div>
  </div>;
}

// ---------------------------------------------------------------------------------------------- constellation
function StarsView({lines,cursor,seek}:{lines:LyricLine[];cursor:Cursor;seek?:(i:number)=>void}){
  const c=cursor.line;const line=lines[c];
  if(!line||isGap(line))return <div className="mr-stars"><Upcoming/></div>;
  const list=tokens(line);const n=list.length;const rows=n>7?2:1;const perRow=Math.ceil(n/rows);
  const points=list.map((t,k)=>{
    const row=rows===2&&k>=perRow?1:0;const idx=row?k-perRow:k;const count=row?n-perRow:Math.min(n,perRow);
    const x=count<=1?50:12+76*idx/(count-1);
    const baseY=rows===2?(row?68:32):50;
    const y=baseY+(k%2?1:-1)*(5+hash(c*131+k*17)*(rows===2?7:14));
    return {t,x,y,state:wordState('now',line,cursor.word,t.k)};
  });
  const lit=points.filter(p=>p.state!=='todo');
  return <div key={c} className={`mr-stars ${synced(line)?'':'is-lineonly'}`} {...seekProps(c,seek)}>
    <svg className="mr-star-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {lit.length>1&&<polyline points={lit.map(p=>`${p.x},${p.y}`).join(' ')}/>}
    </svg>
    {points.map(p=><span key={p.t.k} className={`mr-star is-${p.state}`} style={{left:`${p.x}%`,top:`${p.y}%`,'--k':p.t.k} as Vars}><i/><b>{p.t.text}</b></span>)}
    <span className="mr-sr">{line.text}</span>
  </div>;
}

// ---------------------------------------------------------------------------------------------- chat
function ChatView({lines,cursor,seek}:{lines:LyricLine[];cursor:Cursor;seek?:(i:number)=>void}){
  const c=cursor.line;const items:number[]=[];
  for(let i=Math.max(0,c-7);i<=c;i++)if(lines[i]&&(!isGap(lines[i])||i===c))items.push(i);
  return <div className="mr-chat">{items.map(i=>{
    const line=lines[i];const state=lineState(i,c);const side=i%2?'right':'left';
    const typing=state==='now'&&(isGap(line)||(synced(line)&&cursor.word<0));
    return <Shell key={i} i={i} state={state} seek={seek} className={`mr-bubble is-${side}`}>
      {typing?<Gap/>:<Words line={line} state={state} wi={state==='now'?cursor.word:-1}/>}
    </Shell>;
  })}{c<0&&<div className="mr-bubble is-left"><Gap/></div>}</div>;
}

// ---------------------------------------------------------------------------------------------- entry
class StyleBoundary extends Component<{resetKey:string;fallback:React.ReactNode;children:React.ReactNode},{failed:boolean;key:string}>{
  state={failed:false,key:this.props.resetKey};
  static getDerivedStateFromError(){return {failed:true};}
  static getDerivedStateFromProps(props:{resetKey:string},state:{key:string}){return props.resetKey!==state.key?{failed:false,key:props.resetKey}:null;}
  render(){return this.state.failed?this.props.fallback:this.props.children;}
}
export function LyricView({style,lines,cursor,seek,reduced}:LyricViewProps){
  const common={lines,cursor,seek};
  let view:React.ReactNode;
  switch(style){
    case 'blur':case 'branches':case 'code':view=<ListView {...common} variant={style} anchor={style==='code'?.48:.42}/>;break;
    case 'lens':view=<WheelView {...common}/>;break;
    case 'fisheye':view=<FisheyeView {...common}/>;break;
    case 'stars':view=<StarsView {...common}/>;break;
    case 'chat':view=<ChatView {...common}/>;break;
    case 'pop':case 'neon':case 'warp':case 'poster':case 'echo':case 'pulse':case 'rain':case 'ball':view=<FocusView {...common} variant={style} reduced={reduced}/>;break;
    default:view=<ListView {...common} variant="classic"/>;
  }
  return <StyleBoundary resetKey={style} fallback={<ListView {...common} variant="classic"/>}>{view}</StyleBoundary>;
}
/** Untimed lyrics: readable and scrollable, never highlighted as if synced. */
export function PlainLyrics({lines}:{lines:LyricLine[]}){
  return <div className="mr-plain" tabIndex={0} aria-label="Lyrics (not time-synced)">{lines.map((l,i)=>l.text?<p key={i}>{l.text}</p>:<br key={i}/>)}</div>;
}
