import React,{useEffect,useState} from 'react';
import type {AppState,Command} from './contract';
import {I,IconButton} from './components';
import './agents.css';
import {AgentAnswer} from './agent-answer';
export interface AgentSession {id:string;provider:string;sessionId:string;cwd:string;title:string;model:string;status:string;step:string;summary:string;updatedAt:number;connection:string;steps:{at:number;label:string}[];tokens:Record<string,number|string>|null;limits:unknown;}
export interface AgentRequest {id:string;sessionId:string;provider:string;kind:'question'|'permission';tool:string;detail:string;expires:number;alwaysLabel:string|null;acceptDisabled?:boolean;uncertain?:boolean;source?:string;questions:{id?:string;header:string;question:string;multiSelect:boolean;options:{label:string;description:string}[]}[];}
export interface AgentState {gatedspace?:{status:string;message:string};sessions:AgentSession[];requests:AgentRequest[];providers:Record<string,string>;observing:boolean;error:string;}

export function AgentPreview({request,sessionTitle,open}:{request:AgentRequest;sessionTitle?:string;open:()=>void}){
 const detail=request.kind==='question'?request.questions[0]?.question:request.tool||'Permission request';
 return <section className={`agent-completion agent-peek provider-${request.provider}`}><Face provider={request.provider} status="waiting"/><div><strong>{sessionTitle||names[request.provider]||request.provider} needs you</strong><p>{detail}</p></div><button className="small-button" onClick={open}>{request.kind==="question"?"Reply":"Review"}</button></section>;
}
type Run=(name:Command,args?:unknown)=>Promise<unknown>;
const names:Record<string,string>={claude:'Claude Code',codex:'Codex',antigravity:'Antigravity'};
function Face({provider,status}:{provider:string;status:string}) {
 const mark=provider==='codex'?'Codex':provider==='claude'?'Claude':provider;
 return <span className={`ys-provider session-avatar provider-${provider} status-${status}`} data-provider={mark} aria-label={`${mark}: ${status}`}>
   {provider==='codex'||provider==='claude'?<i/>:<I name="agents" size={17}/>}
 </span>;
}
export function AgentBadge({state,open}:{state:AppState;open:()=>void}) {
 const a=state.agents;
 if(!a?.observing && !state.settings.gatedspaceEnabled && !a?.requests.length && a?.gatedspace?.status!=='connected')return null;
 const waiting=a?.requests.length||0;
 return <button className="icon-button agent-header-button" title="Agent sessions" aria-label="Agent sessions"
   aria-description={waiting ? `${waiting} pending` : undefined} onClick={open}>
   <I name="agents" size={19}/>{waiting>0&&<small>{waiting}</small>}
 </button>;
}
export function AgentRequestCard({request,run}:{request:AgentRequest;run:Run}){
 if(request.kind==='question')return <AgentAnswer key={request.id} request={request} run={run}/>;
 return <AgentPermission key={request.id} request={request} run={run}/>;
}
function AgentPermission({request,run}:{request:AgentRequest;run:Run}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function respond(choice:string){setBusy(true);setError('');try{await run('agents.respond',{id:request.id,choice});}catch(cause){setError(cause instanceof Error?cause.message:'The request could not be completed.');}finally{setBusy(false);}}
 return <section className={`agent-request provider-${request.provider}`}><header><Face provider={request.provider} status="waiting"/><div><strong>{names[request.provider]} needs you</strong><small>{request.tool}</small></div></header><div className="agent-request-body scroll">{request.uncertain&&<p role="alert">Check this request in GatedSpace. Its delivery could not be confirmed.</p>}<pre>{request.detail}</pre>{error&&<p role="alert">{error}</p>}</div><footer><button className="small-button" disabled={busy} onClick={()=>void respond('defer')}>In original app</button><button className="small-button" disabled={busy||request.uncertain} onClick={()=>void respond('deny')}>Deny</button>{request.alwaysLabel&&<button className="small-button" disabled={busy||request.acceptDisabled} onClick={()=>void respond('always')}>Always allow this</button>}<button className="primary" disabled={busy||request.acceptDisabled} onClick={()=>void respond('allow')}>Allow once</button></footer></section>;
}
export function UsageLimits({value}:{value:unknown}){const v=value as {primary?:{used_percent:number;resets_at:number};secondary?:{used_percent:number;resets_at:number}}|null;return <>{(['primary','secondary'] as const).map(key=>{const limit=v?.[key];return limit&&Number.isFinite(limit.used_percent)?<div className="agent-limit" key={key}><span>{key==='primary'?'Current window':'Longer window'} · {Math.round(limit.used_percent)}% used</span><progress max="100" value={limit.used_percent}/>{Number.isFinite(limit.resets_at)&&<small>Resets {new Date(limit.resets_at*1000).toLocaleString()}</small>}</div>:null;})}</>;}
export function AgentSettings({state,run}:{state:AppState;run:Run}){const a=state.agents;return <div className="agent-settings"><section><I name="agents" size={24}/><div><strong>GatedSpace</strong><small>{a?.gatedspace?.message||'Connect your open agent panes locally.'}</small></div><label><input type="checkbox" aria-label="Connect GatedSpace" checked={state.settings.gatedspaceEnabled!==false} onChange={e=>void run('settings.update',{gatedspaceEnabled:e.target.checked})}/> Connect</label></section><p>GatedSpace provides live activity, completion summaries and supported questions through its existing local connection. Replies go only to the displayed pending request.</p><p>Observe local session files for activity and summaries. Install hooks separately to answer supported questions and permission requests here.</p><label><input type="checkbox" checked={state.settings.agentObserve===true} onChange={e=>void run('settings.update',{agentObserve:e.target.checked})}/> Observe local Claude Code and Codex sessions</label><label>Approval requests <select value={String(state.settings.agentApprovals||'all')} onChange={e=>void run('settings.update',{agentApprovals:e.target.value})}><option value="all">All connected providers</option><option value="claude">Claude Code only</option><option value="none">In original app only</option></select></label>{['claude','codex'].map(provider=><section key={provider}><Face provider={provider} status={a?.providers[provider]==='connected'?'working':'idle'}/><div><strong>{names[provider]}</strong><small>{a?.providers[provider]||'Not connected'}</small></div><button className="small-button" onClick={()=>void run('agents.install',{provider,enabled:true})}>Install hooks</button><button className="small-button" onClick={()=>void run('agents.install',{provider,enabled:false})}>Remove</button></section>)}<p>Installation adds Notch’s hooks to your user configuration and preserves existing hooks. Review them in your provider’s Hooks settings; Codex requires trust before they run. New sessions may be required.</p>{a?.error&&<p role="alert">{a.error}</p>}</div>;}

export function AgentCompletion({session,run,open}:{session:AgentSession;run:Run;open:()=>void}){return <section className={`agent-completion provider-${session.provider}`}><Face provider={session.provider} status="complete"/><div><strong>{session.title||session.cwd.split(/[\\/]/).pop()||names[session.provider]} · Finished</strong><p>{session.summary||'Your changes are ready to review.'}</p></div><button className="small-button" onClick={open}>Review</button><IconButton name="close" label="Dismiss completion" onClick={()=>void run('agents.dismiss',{id:session.id})}/></section>;}
