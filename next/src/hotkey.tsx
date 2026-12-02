import React,{useEffect,useRef,useState} from 'react';
import {act,bridge} from './bridge';
export function HotkeyPicker({value,change,label='Change Yuta shortcut',clearable=false}:{value:string;change:(value:string)=>Promise<unknown>;label?:string;clearable?:boolean}){
 const [recording,setRecording]=useState(false),[arming,setArming]=useState(false),[error,setError]=useState('');
 const capture=useRef(''),saving=useRef(false);
 const finish=()=>{const id=capture.current;capture.current='';setRecording(false);setArming(false);if(id)void act('shortcuts.record',{recording:false,id}).catch(reason=>setError(reason.message));};
 useEffect(()=>{
  const stop=bridge.onUi(event=>{if(event.type==='shortcutRecordingEnded'&&(event.value as {id?:string})?.id===capture.current){capture.current='';setRecording(false);setArming(false);}});
  return()=>{stop();const id=capture.current;capture.current='';if(id)void act('shortcuts.record',{recording:false,id}).catch(()=>{});};
 },[]);
 return <div className="hotkey-picker"><button className="small-button" aria-label={label} onClick={async event=>{
  if(capture.current)finish();
  const button=event.currentTarget,id=crypto.randomUUID();capture.current=id;setArming(true);setError('');
  try{await act('shortcuts.record',{recording:true,id});if(capture.current===id&&document.activeElement===button){setRecording(true);setArming(false);}}
  catch(reason){if(capture.current===id){capture.current='';setArming(false);setError((reason as Error).message);}}
 }} onBlur={finish} onKeyDown={event=>{
  if(!recording)return;event.preventDefault();event.stopPropagation();
  if(event.key==='Escape'){finish();return;}
  if(saving.current||['Control','Alt','Shift','Meta'].includes(event.key))return;
  const key=event.code==='Space'?'Space':event.key.length===1?event.key.toUpperCase():event.key;
  const modifiers=[event.ctrlKey?'Control':'',event.altKey?'Alt':'',event.shiftKey?'Shift':'',event.metaKey?'Super':''].filter(Boolean);
  if(!modifiers.some(value=>value!=='Shift')){setError('Include Alt, Ctrl or Windows.');return;}
  const id=capture.current;saving.current=true;
  void change([...modifiers,key].join('+')).then(()=>{if(capture.current===id){finish();setError('');}}).catch(reason=>setError(reason.message)).finally(()=>{saving.current=false;});
 }}>{arming?'Preparing…':recording?'Press your shortcut…':value?value.replace('Control','Ctrl').replace('Super','Win').replaceAll('+',' + '):'Not set'}</button>{clearable&&value&&<button className="small-button" aria-label="Disable clipboard shortcut" onClick={()=>void change('').then(()=>setError('')).catch(reason=>setError(reason.message))}>Disable</button>}{error&&<small role="alert">{error}</small>}</div>;
}
