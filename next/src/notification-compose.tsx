import React,{useEffect,useRef,useState} from 'react';
import {ArrowUpRight,X} from 'lucide-react';
import type {Command} from './contract';
import './notification-actions.css';

export const providerLabel={messages:'Google Messages',whatsapp:'WhatsApp',gmail:'Gmail',outlook:'Outlook'};
export type NoticeProvider=keyof typeof providerLabel;
export type NoticeRun=(name:Command,args?:unknown)=>Promise<unknown>;

export function DraftReply({id,provider,run,close,done}:{id:string;provider:NoticeProvider;run:NoticeRun;close:()=>void;done?:()=>void}) {
  const [text,setText]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const input=useRef<HTMLTextAreaElement>(null),pending=useRef(false);
  useEffect(()=>{input.current?.focus({preventScroll:true});},[]);
  async function continueReply(){
    if(pending.current||!text.trim())return;
    pending.current=true;setBusy(true);setError('');
    try{await run('notifications.continueDraft',{id,text});(done??close)();}
    catch{setError('Could not finish the handoff. Your draft is still here.');}
    finally{setBusy(false);pending.current=false;}
  }
  return <form className="notice-draft" aria-label="Draft reply" onSubmit={e=>{e.preventDefault();void continueReply();}}
    onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}}}>
    <textarea rows={2} ref={input} aria-label="Reply draft" placeholder="Write a reply…" maxLength={1500} value={text} onChange={e=>setText(e.target.value)}/>
    <footer><small>Paste and send in {providerLabel[provider]}.</small><button type="button" aria-label="Cancel draft" onClick={close}><X size={14}/></button>
      <button type="submit" className="notice-pill" disabled={busy||!text.trim()}>Copy &amp; open <ArrowUpRight size={13}/></button></footer>
    {error&&<small role="alert">{error}</small>}
  </form>;
}
