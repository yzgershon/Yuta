import React,{useEffect,useState} from 'react';
import {AlignLeft,ArrowLeft,ArrowUpRight,Check,ChevronRight,Coffee,Copy,Palette,Sun,TextQuote} from 'lucide-react';

const tools=[
  {id:'clean',name:'Clean paste',detail:'Tidy copied text and links',icon:TextQuote},
  {id:'color',name:'Color inspector',detail:'Pick a color and copy its value',icon:Palette},
  {id:'awake',name:'Stay awake',detail:'Set a timed session',icon:Coffee},
] as const;
type Tool=typeof tools[number]['id']|'prompter';

function cleanText(input:string,join:boolean){
  return input.split(/\r?\n/).map(line=>line.trim().replace(/[\t ]+/g,' ').replace(/https?:\/\/[^\s<>]+/g,link=>{
    try{
      const url=new URL(link);
      const trackers=Array.from(url.searchParams.keys()).filter(key=>/^utm_|^(fbclid|gclid)$/i.test(key));
      if(!trackers.length)return link;
      trackers.forEach(key=>url.searchParams.delete(key));
      return url.href;
    }catch{return link;}
  })).join(join?' ':'\n').trim();
}
function CopyValue({value,label}:{value:string;label:string}){
  const [state,feedback]=useState<'idle'|'copied'|'manual'>('idle');
  useEffect(()=>feedback('idle'),[value]);
  return <><button className="wk-primary" disabled={!value} onClick={async()=>{
    try{await navigator.clipboard.writeText(value);feedback('copied');}catch{feedback('manual');}
  }}>{state==='copied'?<Check size={14}/>:<Copy size={14}/>} {state==='copied'?'Copied':label}</button>
  {state==='manual'&&<label className="wk-manual">Copy the selected value<textarea readOnly autoFocus onFocus={e=>e.currentTarget.select()} value={value}/></label>}</>;
}
const sample='  Proofs for Friday\n\nhttps://example.com/proofs?utm_source=email&version=2  ';
function CleanPaste(){
  const [input,setInput]=useState(sample),[join,setJoin]=useState(false);
  const output=cleanText(input,join);
  return <div className="wk-clean"><label>Original<textarea value={input} onChange={e=>setInput(e.target.value)} spellCheck={false}/></label>
    <label>Cleaned<textarea readOnly value={output}/></label>
    <div className="wk-tool-footer"><label><input type="checkbox" checked={join} onChange={e=>setJoin(e.target.checked)}/> Join lines</label><CopyValue value={output} label="Copy cleaned text"/></div></div>;
}
function ColorInspector(){
  const [hex,setHex]=useState('#ac9ce8'),[format,setFormat]=useState<'HEX'|'RGB'>('HEX');
  const rgb=[1,3,5].map(index=>parseInt(hex.slice(index,index+2),16));
  return <div className="wk-color"><label className="wk-swatch" style={{backgroundColor:hex}}><input type="color" aria-label="Choose color" value={hex} onChange={e=>setHex(e.target.value)}/><span>Choose color <ArrowUpRight size={13}/></span></label>
    <div><div className="wk-switch">{(['HEX','RGB'] as const).map(item=><button key={item} aria-pressed={format===item} onClick={()=>setFormat(item)}>{item}</button>)}</div>
      <output>{format==='HEX'?hex.toUpperCase():rgb.join(', ')}</output><CopyValue value={format==='HEX'?hex.toUpperCase():'rgb('+rgb.join(', ')+')'} label="Copy value"/></div></div>;
}
function StayAwake({until,setUntil}:{until:number;setUntil:(n:number)=>void}){
  const [mins,setMins]=useState(45),[now,setNow]=useState(Date.now());
  useEffect(()=>{if(!until)return;const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[until]);
  const running=until>now;
  return <div className="wk-awake"><div className="wk-awake-clock"><Coffee size={24}/><b>{running?Math.floor((until-now)/60000)+':'+String(Math.floor((until-now)/1000)%60).padStart(2,'0'):mins+' min'}</b></div>
    <div><div className="wk-switch">{[45,120,240].map(value=><button key={value} aria-pressed={mins===value} disabled={running} onClick={()=>setMins(value)}>{value===45?'45 min':value/60+' hours'}</button>)}</div>
    <p>Preview timer. Your Windows power settings stay as they are.</p>
    <button className="wk-primary" onClick={()=>{const time=Date.now();setNow(time);setUntil(running?0:time+mins*60000);}}>{running?'End session':'Start preview timer'}</button></div></div>;
}
export function Tools(){
  const [active,select]=useState<Tool|null>(null),[until,setUntil]=useState(0),[lit,setLit]=useState(false);
  const [script,setScript]=useState('Take a breath.\nLook toward the camera.\nBegin with the idea that matters most.'),[line,setLine]=useState(0);
  const lines=script.split('\n').map(text=>text.trim()).filter(Boolean);
  const tool=tools.find(item=>item.id===active);
  return <section className="wk-tools" aria-label="Tools preview">
    <header>{active&&<button aria-label="All tools" onClick={()=>select(null)}><ArrowLeft size={17}/></button>}<h2>{active==='prompter'?'Teleprompter':tool?.name||'Tools'}</h2></header>
    {active==='clean'?<CleanPaste/>:active==='color'?<ColorInspector/>:active==='awake'?<StayAwake until={until} setUntil={setUntil}/>:active==='prompter'?
      <div className="wk-tele"><label>Script<textarea aria-label="Sample script" value={script} onChange={e=>{setLine(0);setScript(e.target.value);}}/></label>
        <div><blockquote aria-live="polite">{lines[line]||'Write a line in the script.'}</blockquote><button className="wk-primary" disabled={lines.length<2} onClick={()=>setLine((line+1)%lines.length)}>{line===lines.length-1?'Restart':'Next line'} <ChevronRight size={13}/></button></div></div>
    :<><div className="wk-tools-list">{tools.map(({id,icon:Icon,name,detail})=>
      <button key={id} onClick={()=>select(id)}><span className={'wk-tool-icon '+id}><Icon size={21}/></span><span><strong>{name}</strong><small>{detail}</small></span><ChevronRight size={16}/></button>)}</div>
      <div className="wk-secondary-tools"><button onClick={()=>select('prompter')}><AlignLeft size={14}/>Teleprompter</button><button aria-pressed={lit} onClick={()=>setLit(!lit)}><Sun size={14}/>Screen light</button></div></>}
    {lit&&<span aria-hidden="true" className="wk-light-demo"/>}
  </section>;
}
