import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bell, BellOff, CheckCheck, Smartphone, ArrowUpRight, Reply } from 'lucide-react';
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
const fullTime = new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});

function brand(item: NotificationInboxItem) {
  const name = item.app.trim();
  if (item.source === 'claude-duet' || /^claude duet$/i.test(name)) return {name:'Claude Duet', type:'duet'};
  if (/^(?:Google |Samsung )?Messages$/i.test(name)) return {name, type:'messages'};
  if (/^WhatsApp(?: Business)?$/i.test(name)) return {name, type:'whatsapp'};
  if (/^Gmail$|^Google Mail$/i.test(name)) return {name, type:'gmail'};
  if (/^Phone Link$|^Link to Windows$/i.test(name)) return {name:'Phone Link', type:'phone'};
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
  else if (type === 'phone') mark = <Smartphone size={19}/>;
  else mark = Array.from(name)[0]?.toUpperCase() || <Bell size={17}/>;
  return <span className={'yni-mark '+type} aria-hidden="true">{mark}</span>;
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
  const [problem,setProblem]=useState('');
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
    setDrafting(false);setProblem('');previous.current=item.id; setSelected(item.id);
    if (!item.read) onRead(item.id);
  }
  if (viewed) return <section className="yni-inbox yni-detail" aria-label="Notification details" onKeyDown={event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setSelected(null);}
  }}>
    <button ref={back} className="yni-back" onClick={()=>setSelected(null)}><ArrowLeft size={14}/>Notifications</button>
    <article className="yni-content">
      <header><AppMark item={viewed}/><div><strong>{brand(viewed).name}</strong><Timestamp value={viewed.createdAt} expanded/></div></header>
      <h2>{viewed.title || 'Notification'}</h2>
      {viewed.body && <p>{viewed.body}</p>}
      {run && viewed.provider && <div className="yni-actions">
        <button onClick={()=>{setProblem('');void run('notifications.openApp',{id:viewed.id}).catch(()=>setProblem('Could not open the app.'));}}><ArrowUpRight size={14}/>Open {providerLabel[viewed.provider]}</button>
        {!drafting && (viewed.provider==='messages'||viewed.provider==='whatsapp') && <button onClick={()=>setDrafting(true)}><Reply size={14}/>Draft reply</button>}
        {drafting&&<DraftReply id={viewed.id} provider={viewed.provider} run={run} close={()=>setDrafting(false)}/>}
        {problem&&<small role="status">{problem}</small>}
      </div>}

    </article>
  </section>;
  return <section className="yni-inbox" aria-label="Notifications inbox">
    <div className="yni-top"><h2 ref={heading} tabIndex={-1}>Notifications</h2>
      {unread>0 && <button className="yni-all" onClick={onReadAll}><CheckCheck size={14}/>Mark all read</button>}
    </div>
    <div className="yni-controls" role="group" aria-label="Filter notifications">
      <button aria-pressed={filter==='all'} onClick={()=>setFilter('all')}>All</button>
      <button aria-pressed={filter==='unread'} onClick={()=>setFilter('unread')}>Unread <span>{unread}</span></button>
    </div>
    {visible.length ? <ul className="yni-feed" aria-label={filter==='all'?'All notifications':'Unread notifications'}>{visible.map(item=>{
      const app=brand(item).name;
      return <li key={item.id} className={item.read?'read':'unread'}>
        <button className="yni-open" aria-label={`${item.read?'Read':'Unread'} notification from ${app}, ${item.title || 'Notification'}`}
          ref={node=>{if(node)rows.current.set(item.id,node);else rows.current.delete(item.id);}} onClick={()=>open(item)}>
          <AppMark item={item}/><span className="yni-copy"><span className="yni-byline">{app}</span>
            <strong>{item.title || 'Notification'}</strong>{item.body&&<small>{item.body}</small>}
          </span><span className="yni-meta"><Timestamp value={item.createdAt}/><i aria-hidden="true"/></span>
        </button>
      </li>;
    })}</ul>:<div className="yni-empty">
      <span aria-hidden="true">{filter==='unread'?<CheckCheck size={24}/>:receiving===false?<BellOff size={24}/>:<Bell size={24}/>}</span>
      <h3>{filter==='unread'?'You’re all caught up':receiving===false?'Notifications are off':'No notifications yet'}</h3>
      <p>{filter==='unread'?'Your read notifications are in All.':receiving===false?'Turn on Windows notifications in Yuta settings.':'New notifications will appear here.'}</p>
      {filter==='unread' && items.length>0 && <button onClick={()=>setFilter('all')}>Show all</button>}
      {filter==='all' && receiving===false && onSettings && <button onClick={onSettings}>Notification settings</button>}
    </div>}
  </section>;
}
