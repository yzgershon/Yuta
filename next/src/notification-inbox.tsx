import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bell, BellOff, BellRing, Check, CheckCheck, ChevronRight, Copy, KeyRound, MessageCircle, ArrowUpRight, Reply } from 'lucide-react';
import {ProviderGlyph} from './notification-glyph';
import {DraftReply,providerLabel,type NoticeProvider,type NoticeRun} from './notification-compose';
import './notification-inbox.css';

export interface NotificationInboxItem {
  id: string;
  app: string;
  title: string;
  body: string;
  createdAt: number;
  read: boolean;
  provider?: NoticeProvider;
  challenge?:boolean; canCopyCode?:boolean; inWindows?:boolean;
  source: 'windows' | 'phone-link' | 'claude-duet';
}
export type NotificationInboxState = {items: NotificationInboxItem[]; unread: number};
export interface NotificationInboxProps {
  inbox?: NotificationInboxState;
  onRead: (id: string) => void;
  onReadAll: () => void;
  onSettings?: () => void;
  receiving?: boolean;
  run?: NoticeRun;
}
const clock = new Intl.DateTimeFormat(undefined,{hour:'numeric', minute:'2-digit'});
const day = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'});
const groupDay = new Intl.DateTimeFormat(undefined,{weekday:'short',month:'short',day:'numeric'});
const fullTime = new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});

function brand(item: NotificationInboxItem) {
  const name = item.app.trim();
  if (item.challenge) return {name:item.source==='phone-link'&&name==='Phone Link'?'From your phone':name, type:'code'};
  if (item.source === 'claude-duet' || /^claude duet$/i.test(name)) return {name:'Claude Duet', type:'duet'};
  if (/^(?:Google |Samsung )?Messages$/i.test(name)) return {name, type:'messages'};
  if (/^WhatsApp(?: Business)?$/i.test(name)) return {name, type:'whatsapp'};
  if (/^Gmail$|^Google Mail$/i.test(name)) return {name, type:'gmail'};
  if (/^Phone Link$|^Link to Windows$/i.test(name)) return {name:'From your phone', type:'phone'};
  return {name:name || 'Windows', type:'other'};
}

function AppMark({ item }: {item: NotificationInboxItem}) {
  const {name, type} = brand(item);
  let mark: React.ReactNode;
  if (type === 'duet') mark = <svg viewBox="0 0 28 28" fill="none">
    <g stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
      <path d="m14 3-.3 5m6.5-3.5-3 4.3m7.5.7-5 2M25 16l-5-.8m1.1 7-3.6-3.8M15.2 25l-.6-5.3M8.2 23l3-4.8M3.8 17.4l5.5-1.9M3.7 10.8l5.4 1.3M7.7 5.4l3.1 4.2"/>
    </g><path d="m13.2 8.2 4.5 1.9 2 4.2-2 4-4.6.8-3.8-2.7.1-4.6z" fill="currentColor"/>
  </svg>;
  else if (type === 'messages' || type === 'whatsapp' || type === 'gmail') mark = <ProviderGlyph app={type==='messages'?'Messages':type==='whatsapp'?'WhatsApp':'Gmail'}/>;
  else if (type === 'phone') mark = <MessageCircle size={18}/>;
  else if (type === 'code') mark = <KeyRound size={18}/>;
  else mark = Array.from(name)[0]?.toUpperCase() || <Bell size={17}/>;
  return <span className={'yni-mark '+type} aria-hidden="true">{mark}</span>;
}

function dateLabel(time:number) {
  const today=new Date(),date=new Date(time);
  if(date.toDateString()===today.toDateString())return 'Today';
  today.setDate(today.getDate()-1);
  return date.toDateString()===today.toDateString()?'Yesterday':groupDay.format(date);
}
function Timestamp({value, expanded=false}:{value:number;expanded?:boolean}){
  const date=new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const sameDay = date.toDateString() === new Date().toDateString();
  return <time dateTime={date.toISOString()} title={fullTime.format(date)}>{expanded?fullTime.format(date):sameDay?clock.format(date):day.format(date)}</time>;
}

export function NotificationInbox({inbox, onRead, onReadAll, onSettings, receiving, run}: NotificationInboxProps) {
  const [filter, setFilter] = useState<'all'|'unread'>('all');
  const [selected, setSelected] = useState<string|null>(null);
  const back = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const [drafting,setDrafting]=useState(false);
  const [feedback,setFeedback]=useState<{id:string;error?:string}|null>(null);
  useEffect(()=>{
    if(!feedback)return;
    const timer=setTimeout(()=>setFeedback(null),3000);
    return ()=>clearTimeout(timer);
  },[feedback]);
  async function copyCode(id:string){
    try{await run?.('notifications.copyCode',{id});setFeedback({id});}
    catch{setFeedback({id,error:'This code is no longer available from Windows.'});}
  }
  function copyButton(item:NotificationInboxItem){
    const copied=feedback?.id===item.id&&!feedback.error;
    return <button className="yni-code-button" aria-label={copied?'Code copied':'Copy verification code'} onClick={()=>void copyCode(item.id)}>
      {copied?<Check size={13}/>:<Copy size={13}/>}<span>{copied?'Copied':'Copy code'}</span></button>;
  }
  const previous = useRef<string|null>(null);
  const items = inbox?.items || [];
  const unread = inbox?.unread || 0;
  const viewed = selected === null ? undefined : items.find(item=>item.id===selected);
  const visible = filter === 'unread' ? items.filter(item=>!item.read) : items;
  useEffect(()=>{
    if (!selected) return;
    if (viewed) back.current?.focus({preventScroll:true});
    else setSelected(null);
  },[selected,viewed?.id]);
  useEffect(()=>{
    if (selected !== null || previous.current === null) return;
    const target=rows.current.get(previous.current) || heading.current;
    target?.focus({preventScroll:true});
    previous.current=null;
  },[selected]);
  function open(item: NotificationInboxItem) {
    setDrafting(false);setFeedback(null);previous.current=item.id; setSelected(item.id);
    if (!item.read) onRead(item.id);
  }
  if (viewed) {
    const {name,type}=brand(viewed);
    const chat=viewed.provider==='messages'||viewed.provider==='whatsapp';
    const chooseApp=!viewed.provider&&viewed.source==='phone-link';
    const canReply=!viewed.challenge&&(chat||chooseApp);
    const destination=viewed.provider||(chooseApp?'messages':undefined);
    const title=viewed.title||name, detail=viewed.body;
    return <section className={'yni-inbox yni-detail tone-'+type+(drafting?' composing':'')} aria-label="Notification details" onKeyDown={event=>{
      if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();event.stopPropagation();setSelected(null);}
    }}>
      <div className="yni-detail-bar"><button ref={back} className="yni-back" onClick={()=>setSelected(null)}><ArrowLeft size={14}/>Notifications</button><Timestamp value={viewed.createdAt} expanded/></div>
      <article className="yni-reading" key={viewed.id}>
        <div className="yni-letter"><header><AppMark item={viewed}/><div className="yni-title"><small>{viewed.challenge&&title!=='Verification code'?'Verification code · ':''}{name}</small><h2>{title}</h2></div></header>
        {detail?<p className="yni-body">{detail}</p>:<p className="yni-body yni-unavailable">{viewed.challenge?(viewed.inWindows?'The source shared a verification notice without a readable code.':'The original code is no longer available from Windows.'):'The source shared only the notification title.'}</p>}
        {viewed.challenge&&viewed.inWindows&&!viewed.canCopyCode&&detail&&<p className="yni-hint">Open the original message to check the code.</p>}
        </div>
        {run&&(viewed.canCopyCode||canReply||destination)&&<div className="yni-actions">
          {viewed.canCopyCode&&copyButton(viewed)}
          {canReply&&!drafting&&<button className="yni-reply" onClick={()=>setDrafting(true)}><Reply size={15}/>Reply</button>}
          {destination&&!drafting&&<button onClick={()=>void run('notifications.openApp',{id:viewed.id,...(!viewed.provider&&{destination})}).catch(()=>setFeedback({id:viewed.id,error:'Could not open the app.'}))}><ArrowUpRight size={14}/>Open {providerLabel[destination]}</button>}
          {drafting&&<DraftReply id={viewed.id} provider={viewed.provider} run={run} close={()=>setDrafting(false)}/>}
        </div>}
        {feedback?.id===viewed.id&&<small role="status" className="yni-feedback">{feedback.error||'Code copied'}</small>}
      </article>
    </section>;
  }
  return <section className="yni-inbox" aria-label="Notifications inbox">
    <header className="yni-top"><span className="yni-emblem" aria-hidden="true"><BellRing size={19}/></span>
      <h2 ref={heading} tabIndex={-1}>Notifications</h2>
      <div className="yni-controls" role="group" aria-label="Filter notifications">
        <button aria-pressed={filter==='all'} onClick={()=>setFilter('all')}>All</button>
        <button aria-pressed={filter==='unread'} onClick={()=>setFilter('unread')}>Unread <span>{unread}</span></button>
      </div>
      {unread>0&&<button className="yni-all" aria-label="Mark all read" title="Mark all read" onClick={onReadAll}><CheckCheck size={16}/></button>}
    </header>
    {visible.length ? <ul className="yni-feed" aria-label={filter==='all'?'All notifications':'Unread notifications'}>{visible.map((item,i)=>{
      const {name,type}=brand(item), title=item.challenge?'Verification code':item.title||'Notification';
      const first=i===0||dateLabel(item.createdAt)!==dateLabel(visible[i-1].createdAt);
      const snippet=item.body||(item.challenge?(item.canCopyCode?'Ready to copy':'Verification notice'):'');
      return <li key={item.id} className={(item.read?'read':'unread')+' tone-'+type}>
        {first&&<h3 className="yni-day">{dateLabel(item.createdAt)}</h3>}
        <div className="yni-row"><button className="yni-open" aria-label={`${item.read?'Read':'Unread'} notification from ${name==='From your phone'?'your phone':name}, ${title}`}
          ref={node=>{if(node)rows.current.set(item.id,node);else rows.current.delete(item.id);}} onClick={()=>open(item)}>
          <AppMark item={item}/><span className="yni-copy"><strong>{item.challenge&&item.title!==title?item.title:title}</strong><small>{snippet||name}</small></span>
          <span className="yni-meta"><span>{name}</span><Timestamp value={item.createdAt}/></span><ChevronRight className="yni-chevron" size={13}/>
        </button>{item.canCopyCode&&run&&copyButton(item)}</div>
      </li>;
    })}</ul>:<div className="yni-empty"><span aria-hidden="true">{filter==='unread'?<CheckCheck size={29}/>:receiving===false?<BellOff size={26}/>:<Bell size={26}/>}</span>
      <h3>{filter==='unread'?'You’re all caught up':receiving===false?'Notifications are off':'No notifications yet'}</h3>
      <p>{filter==='unread'?'Your read notifications are in All.':receiving===false?'Turn on Windows notifications in Yuta settings.':'New notifications will appear here.'}</p>
      {filter==='unread'&&items.length>0&&<button onClick={()=>setFilter('all')}>Show all</button>}
      {filter==='all'&&receiving===false&&onSettings&&<button onClick={onSettings}>Notification settings</button>}</div>}
    {feedback&&<small role="status" className={feedback.error?'yni-feedback':'notice-sr'}>{feedback.error||'Code copied'}</small>}
  </section>;
}
