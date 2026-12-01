import React,{useEffect,useRef,useState} from 'react';
import type {AppState,Command} from './contract';
import {I} from './components';
import './darch.css';

export const darchSections=['today','assignments','calendar','focus','timelog','grades','games','sat','settings','admin'] as const;
export const darchNames:Record<string,string>={today:'Today',assignments:'Assignments',calendar:'Calendar',focus:'Focus',timelog:'Time log',grades:'Grades',games:'Games',sat:'SAT',settings:'Settings',admin:'Admin'};
const origin='https://darch-sepia.vercel.app';
export interface DarchState {status:'unlinked'|'connecting'|'connected'|'offline'|'unavailable';message:string;clockOffset:number;snapshot:null|{tabs?:{id:string;label?:string;available?:boolean}[];focus?:{session?:{status:string;endsAt:number}}};}
type Run=(name:Command,args?:unknown)=>Promise<{ok:boolean;error?:string;data?:unknown}>;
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
 useEffect(()=>{if(!connected){setUrl('');setReady(false);onDialog(false);}},[connected]);
 useEffect(()=>{if(ready)post();},[ready,selected,visible.join(',')]);
 useEffect(()=>{
  const receive=(event:MessageEvent)=>{
   if(event.origin!==origin||event.source!==frame.current?.contentWindow||event.data?.source!=='darch-yuta')return;
   const data=event.data;
   if(data.type==='ready'){setReady(true);setError('');latest.current.post();}
   if(data.type==='error')setError(typeof data.message==='string'?data.message.slice(0,200):'Darch could not load.');
   if(data.type==='section'&&latest.current.visible.includes(data.section))setSection(data.section);
   if(data.type==='open')void latest.current.run('darch.open',{section:darchSections.includes(data.section)?data.section:'today'});
   if(data.type==='dialog')latest.current.onDialog(data.open===true);
  };
  window.addEventListener('message',receive);return()=>{window.removeEventListener('message',receive);latest.current.onDialog(false);};
 },[]);
 useEffect(()=>{if(!url||ready)return;const timeout=setTimeout(()=>setError('Darch is taking longer than usual. Check your connection, or try again.'),20000);return()=>clearTimeout(timeout);},[url,ready]);
 return <section className="darch-panel" aria-label="Darch workspace">
  {connected?<><div className="darch-viewport">{url&&<iframe ref={frame} title="Darch" src={url} sandbox="allow-scripts allow-same-origin allow-forms allow-downloads" referrerPolicy="no-referrer"/>}{(!ready||error)&&<div className="darch-loading" role="status">{error?<><I name="network" size={22}/><p>{error}</p><button className="small-button" onClick={()=>{setUrl('');setReady(false);setRetry(v=>v+1);}}>Try again</button></>:<><span className="darch-spinner"/><p>Opening your workspace…</p></>}</div>}</div></>:<div className="darch-connect"><div className="darch-wordmark" aria-hidden="true">D</div><h2>Darch</h2><p>Connect your account for assignments,<br/>Focus and grades.</p>{d?.message&&<small role="status">{d.message}</small>}<button className="darch-primary" disabled={d?.status==='connecting'||d?.status==='unavailable'||!d} onClick={()=>void run('darch.connect')}><I name="arrow"/>{d?.status==='connecting'?'Waiting for Chrome…':'Connect Darch'}</button></div>}
 </section>;
}
