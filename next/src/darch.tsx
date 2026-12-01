import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {AppState,Command} from './contract';
import {I} from './components';
import './darch.css';

export const darchSections=['today','assignments','calendar','focus','timelog','grades','games','sat','settings','admin'] as const;
export const darchNames:Record<string,string>={today:'Today',assignments:'Assignments',calendar:'Calendar',focus:'Focus',timelog:'Time log',grades:'Grades',games:'Games',sat:'SAT',settings:'Settings',admin:'Admin'};
const origin='https://darch-sepia.vercel.app';
export interface DarchState {status:'unlinked'|'connecting'|'connected'|'offline'|'unavailable';message:string;clockOffset:number;snapshot:null|{tabs?:{id:string;label?:string;available?:boolean}[];focus?:{session?:{status:string;endsAt:number}}};}
type Run=(name:Command,args?:unknown)=>Promise<{ok:boolean;error?:string;data?:unknown}>;
const px=(value:string)=>parseFloat(value)||0;const round=(value:number)=>Math.round(value*100)/100;
// Keeps the retained Darch frame over the live .panel-body of the open island: the body's left, right and bottom padding stay,
// its top padding is used by the Darch card (the original 16/46 top-notch placement). Measured in the island-clip's own
// coordinates, so the notch scale transform, side headers and bar offsets are all taken from layout rather than constants.
// While inactive it keeps its last geometry and stays mounted, so the iframe and any unsaved Darch draft survive.
export function DarchHost({active,layoutKey,children}:{active:boolean;layoutKey:string;children:React.ReactNode}){
 const host=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
  const element=host.current,clip=element?.parentElement;if(!active||!element||!clip)return;
  let body:HTMLElement|null=null,frame=0,applied='';
  const measure=()=>{
   const next=clip.querySelector<HTMLElement>(':scope>.expanded-content .panel-body');
   if(next!==body){if(body)resize.unobserve(body);body=next;if(body)resize.observe(body);}
   if(!body)return;
   const c=clip.getBoundingClientRect(),b=body.getBoundingClientRect(),cs=getComputedStyle(clip),bs=getComputedStyle(body);
   const outer=cs.boxSizing==='border-box';
   const layoutWidth=px(cs.width)+(outer?0:px(cs.paddingLeft)+px(cs.paddingRight)+px(cs.borderLeftWidth)+px(cs.borderRightWidth));
   const layoutHeight=px(cs.height)+(outer?0:px(cs.paddingTop)+px(cs.paddingBottom)+px(cs.borderTopWidth)+px(cs.borderBottomWidth));
   const sx=c.width/layoutWidth,sy=c.height/layoutHeight;if(!(sx>0&&sy>0&&isFinite(sx)&&isFinite(sy)))return;
   const left=(b.left-c.left)/sx-px(cs.borderLeftWidth)+px(bs.borderLeftWidth)+px(bs.paddingLeft);
   const top=(b.top-c.top)/sy-px(cs.borderTopWidth)+px(bs.borderTopWidth);
   const width=b.width/sx-px(bs.borderLeftWidth)-px(bs.borderRightWidth)-px(bs.paddingLeft)-px(bs.paddingRight);
   const height=b.height/sy-px(bs.borderTopWidth)-px(bs.borderBottomWidth)-px(bs.paddingBottom);
   if(!(width>0&&height>0))return;
   const geometry=[left,top,width,height].map(round);const key=geometry.join('|');if(key===applied)return;applied=key;
   element.style.left=`${geometry[0]}px`;element.style.top=`${geometry[1]}px`;element.style.width=`${geometry[2]}px`;element.style.height=`${geometry[3]}px`;
  };
  // Sizes come from ResizeObserver; moves without a resize (bar CSS variables on .stage, position transforms) from style/class
  // changes on the clip's ancestors, which fire before paint. No per-frame loop runs while nothing changes.
  const resize=new ResizeObserver(measure),swaps=new MutationObserver(measure),moves=new MutationObserver(measure);
  const later=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(measure);};
  resize.observe(clip);swaps.observe(clip,{childList:true});
  for(let node:Element|null=clip;node&&node!==document.body;node=node.parentElement)moves.observe(node,{attributes:true,attributeFilter:['style','class']});
  window.addEventListener('resize',later);measure();later();
  return()=>{resize.disconnect();swaps.disconnect();moves.disconnect();cancelAnimationFrame(frame);window.removeEventListener('resize',later);};
 },[active,layoutKey]);
 return <div ref={host} className="darch-host" style={{visibility:active?'visible':'hidden',pointerEvents:active?'auto':'none'}} aria-hidden={!active}>{children}</div>;
}
export function DarchPanel({state,run,active,onDialog}:{state:AppState;run:Run;active:boolean;onDialog:(open:boolean)=>void}){
 const d=state.darch;const frame=useRef<HTMLIFrameElement>(null);const [url,setUrl]=useState('');const [ready,setReady]=useState(false);const [error,setError]=useState('');const [retry,setRetry]=useState(0);const [section,setSection]=useState('today');
 const connected=!!d&&['connected','offline'].includes(d.status);
 const available=(d?.snapshot?.tabs||[]).filter(t=>t.available!==false).map(t=>t.id).filter(id=>darchSections.includes(id as typeof darchSections[number]));
 const hidden=(state.settings.darchHiddenSections as string[]||[]);const tabs=available.filter(id=>!hidden.includes(id));const visible=tabs.length?tabs:available.slice(0,1);
 const selected=visible.includes(section)?section:visible[0]||'today';
 const post=()=>frame.current?.contentWindow?.postMessage({source:'yuta',type:'section',section:selected,tabs:visible},origin);
 const latest=useRef({post,run,onDialog,visible});latest.current={post,run,onDialog,visible};
 useEffect(()=>{
  if(!active||!connected||url)return;let disposed=false;setError('');
  void run('darch.frame').then(result=>{const value=(result.data as {url?:string})?.url;if(!value)throw new Error('Darch did not return a workspace.');const parsed=new URL(value);if(parsed.origin!==origin||parsed.pathname!=='/yuta')throw new Error('Invalid Darch workspace.');if(!disposed){setReady(false);setUrl(value);}}).catch(e=>{if(!disposed)setError(e.message);});
  return()=>{disposed=true;};
 },[active,connected,retry]);
 useEffect(()=>{if(!active||!connected)return;const refresh=()=>void run('darch.refresh').catch(()=>{});refresh();const timer=setInterval(refresh,10000);return()=>{clearInterval(timer);refresh();};},[active,connected]);
 useEffect(()=>{if(!connected){setUrl('');setReady(false);latest.current.onDialog(false);}},[connected]);
 // A dialog hold belongs to one Darch document. Release it whenever the frame is reset, retried or replaced, never on tab switches.
 useEffect(()=>{latest.current.onDialog(false);},[url]);
 useEffect(()=>{if(ready)post();},[ready,selected,visible.join(',')]);
 useEffect(()=>{
  const receive=(event:MessageEvent)=>{
   if(event.origin!==origin||event.source!==frame.current?.contentWindow||event.data?.source!=='darch-yuta')return;
   const data=event.data;
   if(data.type==='ready'){latest.current.onDialog(false);setReady(true);setError('');latest.current.post();}
   if(data.type==='error'){latest.current.onDialog(false);setError(typeof data.message==='string'?data.message.slice(0,200):'Darch could not load.');}
   if(data.type==='section'&&latest.current.visible.includes(data.section))setSection(data.section);
   if(data.type==='open')void latest.current.run('darch.open',{section:darchSections.includes(data.section)?data.section:'today'});
   if(data.type==='dialog')latest.current.onDialog(data.open===true);
  };
  window.addEventListener('message',receive);return()=>{window.removeEventListener('message',receive);latest.current.onDialog(false);};
 },[]);
 useEffect(()=>{if(!url||ready)return;const timeout=setTimeout(()=>{latest.current.onDialog(false);setError('Darch is taking longer than usual. Check your connection, or try again.');},20000);return()=>clearTimeout(timeout);},[url,ready]);
 return <section className="darch-panel" aria-label="Darch workspace">
  {connected?<><div className="darch-viewport">{url&&<iframe ref={frame} title="Darch" src={url} sandbox="allow-scripts allow-same-origin allow-forms allow-downloads" referrerPolicy="no-referrer"/>}{(!ready||error)&&<div className="darch-loading" role="status">{error?<><I name="network" size={22}/><p>{error}</p><button className="small-button" onClick={()=>{onDialog(false);setUrl('');setReady(false);setRetry(v=>v+1);}}>Try again</button></>:<><span className="darch-spinner"/><p>Opening your workspace…</p></>}</div>}</div></>:<div className="darch-connect"><div className="darch-wordmark" aria-hidden="true">D</div><h2>Darch</h2><p>Connect your account for assignments,<br/>Focus and grades.</p>{d?.message&&<small role="status">{d.message}</small>}<button className="darch-primary" disabled={d?.status==='connecting'||d?.status==='unavailable'||!d} onClick={()=>void run('darch.connect')}><I name="arrow"/>{d?.status==='connecting'?'Waiting for Chrome…':'Connect Darch'}</button></div>}
 </section>;
}
