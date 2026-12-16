import React,{useEffect,useState} from 'react';
import {ArrowUpRight,Check,Copy,Reply} from 'lucide-react';
import {DraftReply,providerLabel,type NoticeProvider} from './notification-compose';
import {ProviderGlyph} from './notification-glyph';
import type {AppState,Command} from './contract';
import {ConnectionNotice} from './connection-notice';
import {I,IconButton} from './components';
import './notifications.css';
export interface NotificationPreview{chooseChat?:boolean;provider?:NoticeProvider|null;code?:string|null;composing?:boolean;id:string;app:string;title:string;body:string;icon:string|null;createdAt:number;expires:number;}
export function notificationDetail(access:AppState['notificationAccess']){
 if(access?.status==='package-required')return 'Available after installing the signed app.';
 if(access?.status==='denied')return 'Permission is off in Windows notification access settings.';
 if(access?.status==='permission-required')return 'Allow Windows notification access to show new previews.';
 if(access?.suppression==='do-not-disturb')return 'Windows Do Not Disturb is on. New previews resume when Windows allows notifications.';
 if(access?.suppression==='windows-policy-unavailable')return 'Windows notification preferences could not be checked. Previews are paused.';
 if(access?.previewAllowed===false)return 'Windows is keeping notifications quiet right now. Previews are paused.';
 if(access?.status==='unavailable')return 'Windows notification access is temporarily unavailable.';
 if(access?.windowsMode==='unsupported')return 'Uses Windows\u2019 basic notification check. This Windows version cannot report its separate Do Not Disturb state.';
 if(access?.enabled&&access.status==='allowed'&&access.previewAllowed&&(access.windowsMode==='priority-only'||access.windowsMode==='alarms-only'))return 'Windows Do Not Disturb is on. New notifications appear briefly in the notch.';
 return 'Show a brief preview. Recent notifications stay in your local inbox for up to seven days.';
}
export function NotificationSurface({notification:n,caller,run}:{notification:NotificationPreview;caller?:string|null;run:(name:Command,args?:unknown)=>Promise<unknown>}){
 const [copied,setCopied]=useState(false),[problem,setProblem]=useState('');
 useEffect(()=>{setCopied(false);setProblem('');},[n.id,n.code]);
 async function action(name:Command,args:Record<string,unknown>={}){
   setProblem('');
   try{await run(name,{id:n.id,...args});if(name==='notifications.copyCode')setCopied(true);}
   catch{setProblem(name==='notifications.copyCode'?'Could not copy the code.':'Action unavailable.');}
 }
 if(caller)return <ConnectionNotice call label={n.app+' · Incoming call'} title={caller} dismiss={()=>void action('notifications.dismiss')}/>;
 const glyph=n.provider==='messages'||/^(?:Google |Samsung )?Messages$/i.test(n.app)?'Messages':
   n.provider==='whatsapp'||/^WhatsApp(?: Business)?$/i.test(n.app)?'WhatsApp':n.provider==='gmail'||/^Gmail$/i.test(n.app)?'Gmail':null;
 const message=n.provider==='whatsapp'||n.provider==='messages'||n.chooseChat;
 const copy=<span className="notification-copy"><small>{n.chooseChat?'From your phone':n.app}</small><strong title={n.title}>{n.code?'Verification code':n.title}</strong>{!n.code&&n.body&&<span className="notice-snippet" dir="auto">{n.body}</span>}</span>;
 const icon=<span className={'notification-icon'+(glyph?' notice-provider':'')}>{glyph?<ProviderGlyph app={glyph}/>:n.icon?<img src={n.icon} alt=""/>:<I name="layers" size={22}/>}</span>;
 return <section className={'notification-interactive'+(n.composing?' is-composing':'')+(!n.code&&n.body?' has-message':'')} data-provider={n.provider||''} aria-label="Notification">
   <div className="notification-preview">
     {n.provider?<button className="notice-summary" aria-label={'Open '+providerLabel[n.provider]} onClick={()=>void action('notifications.openApp')}>{icon}{copy}</button>:<div className="notice-summary">{icon}{copy}</div>}
     {n.code?<button className="notice-pill notice-code" aria-label="Copy verification code" onClick={()=>void action('notifications.copyCode')}>
       {copied?<Check size={13}/>:<Copy size={13}/>}<span>{copied?'Copied':n.code.length===6?n.code.slice(0,3)+' '+n.code.slice(3):n.code}</span></button>
       :message&&!n.composing?<button className="notice-pill" onClick={()=>void action('notifications.compose',{open:true})}><Reply size={13}/>Draft reply</button>
       :n.provider&&!n.composing?<button className="notice-pill" aria-label={'Open '+providerLabel[n.provider]+' app'} onClick={()=>void action('notifications.openApp')}><ArrowUpRight size={13}/>Open</button>:null}
     <IconButton name="close" label="Dismiss notification preview" onClick={()=>void action('notifications.dismiss')}/>
   </div>
   {n.composing&&message&&<DraftReply id={n.id} provider={n.provider} run={run} done={()=>{}} close={()=>void action('notifications.compose',{open:false})}/>}
   {problem&&<small className="notice-error" role="alert">{problem}</small>}
   <span aria-live="polite" className="notice-sr">{copied?'Code copied':n.app+' '+n.title}</span>
 </section>;
}
