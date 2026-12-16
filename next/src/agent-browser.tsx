import React, {useEffect, useRef, useState} from 'react';
import {Activity, AlertCircle, ArrowLeft, CheckCheck, ChevronRight, CircleHelp, Clock, FileCode2, Folder, Terminal} from 'lucide-react';
import type {AppState, Command} from './contract';
import {AgentRequestCard, UsageLimits, type AgentRequest, type AgentSession} from './agents';
import {Empty, I} from './components';
import './session-list.css';

type Run = (name:Command, args?:unknown)=>Promise<unknown>;
type ChangedFile = {id:string;file:string;added:number;removed:number;binary:boolean};
const providers: Record<string,string> = {claude:'Claude', codex:'Codex', antigravity:'Antigravity'};
const statuses: Record<string,string> = {waiting:'Needs input',working:'Running',complete:'Ready',limited:'Usage limit',error:'Error',disconnected:'Offline',interrupted:'Stopped',loading:'Loading',idle:'Idle'};
const providerKey=(provider:string)=>provider.toLowerCase().split(/[ -]/)[0];
const providerName=(provider:string)=>providers[providerKey(provider)]||provider;
const sessionTitle = (s:AgentSession) => s.title || s.cwd?.split(/[\\/]/).filter(Boolean).at(-1) || providerName(s.provider) || 'Session';

function Provider({provider}:{provider:string}) {
 const name=providerName(provider);
 return <span className="ys-provider" data-provider={name} aria-hidden="true">
   {name==='Claude'||name==='Codex'?<i/>:<Terminal size={16}/>}
 </span>;
}
function Status({value}:{value:string}) {
 if(value==='completed')value='complete';
 const label=statuses[value] || 'Idle';
 const Mark=value==='working'?Activity:value==='waiting'?CircleHelp:value==='complete'?CheckCheck:value==='error'||value==='limited'?AlertCircle:Clock;
 return <span className="ys-status" data-state={label}><Mark size={12}/>{label}</span>;
}
function lastUpdate(at:number) {
 if(!at)return '';
 const minutes=Math.max(0,Math.floor((Date.now()-at)/60000));
 if(minutes<1)return 'Now';
 if(minutes<60)return minutes+'m';
 if(minutes<1440)return Math.floor(minutes/60)+'h';
 return Math.floor(minutes/1440)+'d';
}

export function AgentPanel({state,run,initialSessionId,initialRequestId}:{
 state:Pick<AppState,'agents'>&{settings:Pick<AppState['settings'],'gatedspaceEnabled'>};run:Run;initialSessionId?:string;initialRequestId?:string;
}) {
 const [target,setTarget]=useState({id:initialSessionId,request:initialRequestId});
 const [attention,setAttention]=useState(false);
 const rows=useRef(new Map<string,HTMLButtonElement>()),filter=useRef<HTMLButtonElement>(null);
 const lastRow=useRef('');
 useEffect(()=>{setTarget({id:initialSessionId,request:initialRequestId});},[initialSessionId,initialRequestId]);
 useEffect(()=>{
   if(!target.id && lastRow.current){
     (rows.current.get(lastRow.current)||filter.current)?.focus({preventScroll:true});
     lastRow.current='';
   }
 },[target.id]);
 const sessions=state.agents?.sessions||[],requests=state.agents?.requests||[];
 const pendingIds=new Set(requests.map(r=>r.sessionId));
 const waiting=(s:AgentSession)=>pendingIds.has(s.id)||s.status==='waiting';
 const needsInput=sessions.filter(waiting);
 const session=sessions.find(s=>s.id===target.id);
 const pending=requests.find(r=>r.sessionId===target.id&&(!target.request||r.id===target.request));
 function back(){lastRow.current=target.id||'';setTarget({id:undefined,request:undefined});}
 if(target.id)return <SessionDetail key={target.id} session={session} request={pending} requestedId={target.request} back={back} run={run}/>;
 return <section className="ys-panel ys-live" aria-label="Agent sessions">
   <header className="ys-heading"><div className="ys-heading-title"><I name="agents" size={20}/><h2>Sessions</h2><span>{sessions.length}</span></div>
     <button ref={filter} className="ys-filter" aria-pressed={attention} aria-label="Filter sessions needing input" onClick={()=>setAttention(!attention)}>
       <CircleHelp size={13}/>Needs input <b>{needsInput.length}</b>
     </button>
   </header>
   <div className="ys-list" data-attention={attention}>
     {(attention?needsInput:sessions).map(s=><button className="ys-row" data-waiting={waiting(s)} key={s.id} onClick={()=>setTarget({id:s.id,request:undefined})}
       ref={node=>{if(node)rows.current.set(s.id,node);else rows.current.delete(s.id);}}>
       <Provider provider={s.provider}/><div className="ys-row-name"><strong>{sessionTitle(s)}</strong><small>{providerName(s.provider)}</small></div>
       <Status value={waiting(s)?'waiting':s.status}/><time>{lastUpdate(s.updatedAt)}</time><ChevronRight size={14} className="ys-next"/>
     </button>)}
     {attention&&!needsInput.length&&<div className="ys-clear"><CheckCheck size={20}/><p>All caught up</p><button onClick={()=>setAttention(false)}>Show all sessions</button></div>}
     {!attention&&!sessions.length&&<div className="ys-clear"><Empty icon="agents" title="No open sessions" detail={state.agents?.gatedspace?.message||'Open a session in GatedSpace to see it here.'}/>
       {!state.settings.gatedspaceEnabled&&<button onClick={()=>void run('settings.update',{gatedspaceEnabled:true})}>Connect GatedSpace</button>}
       {!state.agents?.observing&&<button onClick={()=>void run('settings.update',{agentObserve:true})}>Observe local sessions</button>}
     </div>}
   </div>
 </section>;
}

function SessionDetail({session,request,requestedId,back,run}:{session?:AgentSession;request?:AgentRequest;requestedId?:string;back:()=>void;run:Run}) {
 const [changes,setChanges]=useState(false);
 const [full,setFull]=useState(false);
 const backButton=useRef<HTMLButtonElement>(null);
 useEffect(()=>{backButton.current?.focus({preventScroll:true});},[]);
 const summary=session?.summary?.trim() || session?.step || '';
 return <section className="ys-panel ys-live ys-detail" aria-label="Session details" onKeyDown={e=>{
   if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();back();}
 }}>
   <div className="ys-heading"><button className="ys-back" ref={backButton} onClick={back}><ArrowLeft size={15}/>Sessions</button>
     {session&&<Status value={request?'waiting':session.status}/>}</div>
   {!session?(request?<AgentRequestCard key={request.id} request={request} run={run}/>:<p role="status">This session has closed.</p>):<>
     <div className="ys-detail-title"><Provider provider={session.provider}/><div><small>{providerName(session.provider)} · {session.connection==='gatedspace'?'GatedSpace':session.connection==='hook'?'Connected':'Observed'}</small><h3>{sessionTitle(session)}</h3></div>
       {session.cwd&&<div className="ys-actions"><button title="Open working folder" aria-label="Open working folder" onClick={()=>void run('agents.open',{id:session.id,kind:'folder'})}><Folder size={15}/></button><button title="Open in VS Code" aria-label="Open in VS Code" onClick={()=>void run('agents.open',{id:session.id,kind:'editor'})}><FileCode2 size={15}/></button></div>}
     </div>
     {requestedId&&!request&&<small role="status">This request is no longer pending.</small>}
     <div className="ys-detail-scroll">
       {request?<AgentRequestCard key={request.id} request={request} run={run}/>:<>{summary&&<div className="ys-summary" role="status" data-full={full}>{full||summary.length<=220?summary:summary.slice(0,217).trimEnd()+'…'}</div>}
         {summary.length>220&&<button className="ys-text" aria-expanded={full} onClick={()=>setFull(!full)}>{full?'Show less':'Read full update'}</button>}
         {session.steps.length>0&&<details className="ys-steps"><summary>Recent activity</summary><ol className="agent-steps">{session.steps.slice(-12).reverse().map((entry,i)=><li key={i}><span>{entry.label}</span><time>{lastUpdate(entry.at)}</time></li>)}</ol></details>}
       </>}
       {session.cwd&&<><button className="ys-disclosure" aria-expanded={changes} onClick={()=>setChanges(!changes)}><FileCode2 size={14}/>Changed files<ChevronRight size={13}/></button>
         {changes&&<SessionChanges sessionId={session.id} run={run}/>}</>}
       {Boolean(session.tokens||session.limits)&&<details className="ys-steps"><summary>Usage</summary><div className="agent-token-grid">{Object.entries(session.tokens||{}).filter(([,value])=>typeof value==='number').map(([key,value])=><div key={key}><small>{key.replaceAll('_',' ')}</small><strong>{Number(value).toLocaleString()}</strong></div>)}</div><UsageLimits value={session.limits}/></details>}
     </div>
   </>}
 </section>;
}

function SessionChanges({sessionId,run}:{sessionId:string;run:Run}) {
 const [files,setFiles]=useState<ChangedFile[]>([]),[diff,setDiff]=useState<string|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const [revision,refresh]=useState(0),[file,setFile]=useState('');
 useEffect(()=>{
   let current=true;
   setLoading(true);setError('');setDiff(null);
   const job=file?run('agents.diff',{id:file}):run('agents.changes',{id:sessionId});
   void job.then(result=>{
     if(!current)return;
     if(file)setDiff((result as {data:string}).data||'No text diff.');
     else setFiles((result as {data:ChangedFile[]}).data);
   }).catch(err=>{if(current)setError(err instanceof Error?err.message:'Could not read changes.');}).finally(()=>{if(current)setLoading(false);});
   return ()=>{current=false;};
 },[sessionId,file,revision,run]);
 return <><div className="agent-changes-label"><small>Changes in the working folder</small>
   <button className="ys-text" onClick={()=>file?setFile(''):refresh(v=>v+1)}>{file?'Back to files':'Refresh'}</button></div>
   {loading?<p>Reading changes…</p>:error?<p role="status">{error}</p>:diff!==null?<pre className="agent-diff">{diff.split('\n').map((line,i)=><span key={i} className={line.startsWith('+')?'added':line.startsWith('-')?'removed':''}>{line}{'\n'}</span>)}</pre>:files.length?files.map(f=><button key={f.id} className="agent-file" onClick={()=>setFile(f.id)}><FileCode2 size={13}/><span>{f.file}</span>{f.binary?'Binary':<><b>+{f.added}</b><em>−{f.removed}</em></>}</button>):<p>No tracked changes in this folder.</p>}</>;
}
