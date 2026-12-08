import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {motion,useReducedMotion} from 'framer-motion';
import {ArrowDownLeft,ArrowLeft,ArrowUp,ArrowUpRight,Check,ChevronRight,Copy,KeyRound,Mail,Reply,RotateCcw,Star,X} from 'lucide-react';
import {AppMark} from './app-mark';
import {samples,type Sample} from './samples';
import '../studio.css';
import '../../src/refined.css';
import './actions.css';

type Conversation = {draft:string;sent:string[]};
const emptyConversation:Conversation={draft:'',sent:[]};
type Mode = 'notice'|'reply'|'sent'|'destination'|'dismissed';

async function copySample(code:string){
  try {
    if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(code);return true;}
  }catch{/* The sidebar can use browser copy when its clipboard API is unavailable. */}
  const focused=document.activeElement;
  const field=document.createElement('textarea');
  field.value=code;field.style.cssText='position:fixed;top:0;left:-200vw';
  document.body.appendChild(field);field.select();
  try{return document.execCommand('copy');}
  catch{return false;}
  finally{field.remove();if(focused instanceof HTMLElement)focused.focus({preventScroll:true});}
}

function Destination({item,sent,back}:{item:Sample;sent:string[];back:()=>void}){
  const backButton=useRef<HTMLButtonElement>(null);
  const end=useRef<HTMLDivElement>(null);
  useEffect(()=>{backButton.current?.focus({preventScroll:true});
    if(sent.length&&end.current){const list=end.current;list.scrollTop=list.scrollHeight;}
  },[sent.length]);
  return <section className="na-destination" data-app={item.app} aria-label={item.app+' destination preview'} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();back();}}}>
    <header><button className="na-icon" ref={backButton} onClick={back} aria-label="Back to notification"><ArrowLeft size={16}/></button>
      <AppMark app={item.app}/><strong>{item.app}</strong><span>App preview</span></header>
    {item.kind==='mail'?<article className="na-letter">
      <h2>{item.title}</h2><div className="na-byline"><span className="na-initial">NP</span><div><b>{item.sender}</b><small>{item.address}</small></div><time>{item.time}</time></div>
      {item.paragraphs?.map(p=><p key={p}>{p}</p>)}
    </article>:<div className="na-chat"><div className="na-chat-head"><span className="na-initial">{item.sender.split(' ').map(n=>n[0]).join('')}</span><h2>{item.sender}</h2></div>
      <div className="na-scroll" ref={end} role="log" aria-label={'Conversation with '+item.sender}><time>Today · {item.time}</time>
        <p className="na-received">{item.body}</p>{sent.map((message,i)=><p key={i} className="na-outgoing">{message}</p>)}
        {sent.length>0&&<small>Sent in preview</small>}
      </div></div>}
  </section>;
}

function Preview({item,conversation,update,reset}:{item:Sample;conversation:Conversation;update:(c:Conversation)=>void;reset:()=>void}){
  const reduced=useReducedMotion();
  const [mode,setMode]=useState<Mode>('notice');
  const [copy,setCopy]=useState<'idle'|'copied'|'manual'>('idle');
  const editor=useRef<HTMLTextAreaElement>(null),replyButton=useRef<HTMLButtonElement>(null),openButton=useRef<HTMLButtonElement>(null);
  const manual=useRef<HTMLInputElement>(null);
  const focusAfter=useRef<'open'|'reply'|null>(null);
  useEffect(()=>{
    if(mode==='reply')editor.current?.focus();
    if(mode==='notice'&&focusAfter.current){
      (focusAfter.current==='reply'?replyButton.current:openButton.current)?.focus();focusAfter.current=null;
    }
  },[mode]);
  useEffect(()=>{if(copy==='manual'){manual.current?.focus();manual.current?.select();}},[copy]);
  const back=(to:'open'|'reply')=>{focusAfter.current=to;setMode('notice');};
  const send=()=>{const value=conversation.draft.trim();if(!value)return;update({draft:'',sent:[...conversation.sent,value]});setMode('sent');};
  const openName=item.kind==='mail'?'Open email in Gmail':'Open '+item.sender+' in '+item.app;
  const onCopy=async()=>{if(item.code)setCopy(await copySample(item.code)?'copied':'manual');};
  return <div className="na-player">
    <div className={'na-screen'+(mode==='destination'?' viewing-app':'')} data-app={item.app}>
      <div className="horizon" aria-hidden="true"/>
      {mode==='destination'?<Destination item={item} sent={conversation.sent} back={()=>back('open')}/>:
        mode==='dismissed'?<button autoFocus className="na-idle" onClick={reset} aria-label="Replay dismissed notification"><i/></button>:
        <section className={'island shoulders na-notch is-'+mode} aria-label="Notification preview">
          <div className="na-notice-row">
            <button className="na-body" ref={openButton} onClick={()=>setMode('destination')} aria-label={openName} title={openName}>
              <AppMark app={item.app}/><span className="na-text">
                <span className="na-origin">{item.kind==='mail'&&<Star size={10} fill="currentColor"/>}{item.kind==='chat'?item.app:item.app+' · '+item.sender}</span>
                <strong>{item.title}</strong>{item.kind!=='code'&&<span className="na-snippet">{item.body}</span>}
              </span>
            </button>
            {item.kind==='code'?<button onClick={onCopy} className={'na-code'+(copy==='copied'?' copied':'')} aria-label={copy==='copied'?'Copied '+item.code:'Copy code '+item.code} title="Copy verification code">
              {copy==='copied'?<Check size={14}/>:<Copy size={14}/>}<span>{copy==='copied'?'Copied':item.code?.replace(/(.{3})(.{3})/,'$1 $2')}</span>
            </button>:item.kind==='mail'?<button className="na-action" aria-label="Open important email" onClick={()=>setMode('destination')}><ArrowUpRight size={14}/><span>Open</span></button>:
              mode==='reply'?<button className="na-icon" onClick={()=>back('reply')} aria-label="Cancel reply"><X size={15}/></button>:
              <button ref={replyButton} className="na-action" onClick={()=>setMode('reply')}><Reply size={14}/>Reply</button>}
          </div>
          {copy==='manual'&&<label className="na-manual">Copy selected code<input ref={manual} value={item.code} readOnly/></label>}
          <motion.div initial={false} animate={{height:mode==='reply'||mode==='sent'?'auto':0}} transition={{duration:reduced?0:.25,ease:[.22,.9,.22,1]}} style={{overflow:'hidden'}}>
          {mode==='reply'&&<form className="na-compose" onSubmit={e=>{e.preventDefault();send();}}>
            <textarea rows={2} maxLength={1500} ref={editor} value={conversation.draft} aria-label={'Reply to '+item.sender} placeholder={'Reply to '+item.sender.split(' ')[0]+'…'}
              onChange={e=>update({...conversation,draft:e.target.value})}
              onKeyDown={e=>{if(e.nativeEvent.isComposing)return;if(e.key==='Escape'){e.preventDefault();back('reply');}
                if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send();}}}/>
            <button type="submit" className="na-send" disabled={!conversation.draft.trim()} aria-label="Send preview reply"><ArrowUp size={17}/></button>
          </form>}
          {mode==='sent'&&<div className="na-sent" role="status"><Check size={13}/>Sent in preview<button autoFocus onClick={()=>setMode('destination')}>View chat <ArrowUpRight size={12}/></button></div>}
          </motion.div>
          <span role="status" className="na-sr">{copy==='copied'?'Sample code copied to clipboard':''}</span>
        </section>}
      <div className="na-screen-foot"><span><i/>Preview</span>
        {mode!=='dismissed'&&mode!=='destination'&&<button onClick={()=>setMode('dismissed')}>Dismiss</button>}</div>
    </div>
    <div className="na-caption"><div><span className="na-caption-icon">{item.kind==='code'?<KeyRound/>:item.kind==='mail'?<Mail/>:<ArrowDownLeft/>}</span><h2>{item.label}</h2></div><p>{item.detail}</p></div>
  </div>;
}

function Actions(){
  const [id,choose]=useState(samples[0].id),[replay,setReplay]=useState(0);
  const [threads,setThreads]=useState<Record<string,Conversation>>({});
  const title=useRef<HTMLDivElement>(null);
  const item=samples.find(x=>x.id===id)!;
  function reset(){setReplay(n=>n+1);}
  return <main className="workspace na-workspace">
    <header className="mast"><a href="../index.html" className="na-brand" aria-label="Back to Motion studio"><span className="wave-mark" aria-hidden="true">{[7,16,23,14,8].map((n,i)=><i key={i} style={{height:n}}/>)}</span>Yuta</a>
      <span className="slash">/</span><a href="../index.html" className="na-back">Motion studio</a><a className="studio-actions-link" href="../workspace/index.html">Workspace preview <ArrowUpRight size={13}/></a></header>
    <div className="na-title" ref={title}><h1>Notification actions</h1><button className="na-replay" onClick={reset}><RotateCcw size={14}/>Replay</button></div>
    <div className="desk na-desk">
      <Preview key={id+':'+replay} item={item} conversation={threads[id]||emptyConversation} reset={reset}
        update={c=>setThreads(previous=>({...previous,[id]:c}))}/>
      <aside className="na-library" aria-label="Sample notifications"><h2>Try a notification</h2>
        <div className="na-samples">{samples.map(sample=><button key={sample.id} data-app={sample.app} aria-pressed={id===sample.id}
          onClick={()=>{choose(sample.id);reset();if(innerWidth<=780&&title.current&&title.current.getBoundingClientRect().top<0)title.current.scrollIntoView({block:'start'});}}><AppMark app={sample.app}/><span><strong>{sample.label}</strong><small>{sample.app} · {sample.sender}</small></span>
          <ChevronRight size={16}/></button>)}</div>
        <p className="na-footnote">Sample messages only. Replies and app views stay in this preview.</p>
      </aside>
    </div>
  </main>;
}
createRoot(document.getElementById('root')!).render(<Actions/>);
