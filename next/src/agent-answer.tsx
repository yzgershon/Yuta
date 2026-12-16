import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {Command} from './contract';
import type {AgentRequest} from './agents';
import {ArrowUp,Check,MessageCircle,X} from 'lucide-react';

type Draft = {choices:string[]; text:string};
const blank:Draft = {choices:[],text:''};
export function AgentAnswer({request,sessionTitle,stale=false,run,close,onHeight}:{request:AgentRequest;sessionTitle?:string;stale?:boolean;run:(name:Command,args?:unknown)=>Promise<unknown>;close?:()=>void;onHeight?:(height:number)=>void}){
 const [drafts,setDrafts]=useState<Record<string,Draft>>({});
 const [busy,setBusy]=useState(false),[sent,setSent]=useState(false),[error,setError]=useState('');
 const posting=useRef(false);const first=useRef<HTMLTextAreaElement>(null);
 const form=useRef<HTMLFormElement>(null);
 useEffect(()=>{if(close)first.current?.focus({preventScroll:true});},[]);
 useLayoutEffect(()=>{
  const root=form.current;
  if(!root||!onHeight)return;
  const fields=root.querySelector<HTMLElement>('.agent-answer-fields');
  const blocks=Array.from(root.children) as HTMLElement[];
  const parts=Array.from(fields?.children??[]) as HTMLElement[];
  function measure(){
   const style=getComputedStyle(root!);
   const fieldsHeight=parts.reduce((sum,part)=>sum+part.offsetHeight+(parseFloat(getComputedStyle(part).marginBottom)||0),0);
   const content=blocks.reduce((sum,block)=>sum+(block===fields?fieldsHeight:block.offsetHeight),0);
   const gaps=(parseFloat(style.rowGap)||0)*Math.max(0,blocks.length-1);
   onHeight!(Math.ceil(content+gaps+parseFloat(style.paddingTop)+parseFloat(style.paddingBottom)+2));
  }
  measure();
  const observer=new ResizeObserver(measure);[...blocks,...parts].forEach(block=>observer.observe(block));
  return ()=>observer.disconnect();
 },[onHeight,error,sent,stale,request.id]);
 const name=request.provider==='claude'?'Claude':request.provider==='codex'?'Codex':request.provider;
 const disabled=stale||request.acceptDisabled||busy||sent;
 const fields=request.questions.map((q,index)=>({q,id:q.id??String(index),draft:drafts[q.id??String(index)]||blank}));
 const answers=fields.map(({draft})=>[...draft.choices,draft.text.trim()].filter(Boolean).join(', '));
 const ready=!disabled&&answers.length>0&&answers.every(answer=>answer.length>0&&answer.length<=4000);
 function change(id:string,value:Draft){setDrafts(previous=>({...previous,[id]:value}));setError('');}
 async function send(){
  if(!ready||posting.current)return;
  posting.current=true;setBusy(true);setError('');
  try{
   const args={id:request.id,choice:'answer',
    answersById:Object.fromEntries(fields.map(({id},index)=>[id,answers[index]])),
    answers:Object.fromEntries(fields.map(({q},index)=>[q.question,answers[index]]))};
   await run('agents.respond',args);setSent(true);
  }catch(cause){setError(cause instanceof Error?cause.message:'The reply could not be confirmed.');}
  finally{posting.current=false;setBusy(false);}
 }
 return <form ref={form} className={'agent-answer-form'+(close?' inline':'')} aria-label={'Reply to '+name} onSubmit={e=>{e.preventDefault();void send();}} onKeyDown={event=>{
  if(event.key==='Escape'&&close&&!busy){event.preventDefault();close();}
 }}>
  <header><MessageCircle size={16}/><div><strong>{sessionTitle||name}</strong><small>{sessionTitle&&sessionTitle!==name?name+' · ':''}Question</small></div>{close&&<button type="button" className="agent-answer-close" aria-label="Close reply" onClick={close}><X size={15}/></button>}</header>
  {sent?<p className="agent-answer-status" role="status"><Check size={15}/>Answer sent to {name}.</p>:<>
   <div className="agent-answer-fields scroll">{fields.map(({q,id,draft},index)=><fieldset key={id} disabled={disabled}><legend>{q.question}</legend>
    {q.options.length>0&&<div className="agent-answer-options">{q.options.map((option,i)=><button type="button" key={i} aria-pressed={draft.choices.includes(option.label)} title={option.description||undefined}
     onClick={()=>{const included=draft.choices.includes(option.label);change(id,{choices:q.multiSelect?(included?draft.choices.filter(v=>v!==option.label):[...draft.choices,option.label]):(included?[]:[option.label]),text:q.multiSelect?draft.text:''});}}>
     {draft.choices.includes(option.label)&&<Check size={12}/>} {option.label}</button>)}</div>}
    <textarea ref={index===0?first:undefined} rows={1} maxLength={4000} aria-label={'Your answer to '+q.question} placeholder={q.options.length?'Or write an answer…':'Write an answer…'} value={draft.text}
     onChange={e=>change(id,{choices:q.multiSelect?draft.choices:[],text:e.target.value})} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&fields.length===1){e.preventDefault();void send();}}}/>
   </fieldset>)}</div>
   {error||stale||request.uncertain?<p className="agent-answer-error" role="alert">{error||(stale?'This question is no longer pending.':'Delivery could not be confirmed. Check the original session.')}</p>:null}
   <footer><button type="submit" className="agent-answer-send" disabled={!ready}><ArrowUp size={13}/>{busy?'Sending…':'Send answer'}</button></footer>
  </>}
 </form>;
}
