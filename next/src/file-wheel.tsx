import React,{useEffect,useRef,useState} from 'react';
import { File, X } from 'lucide-react';
import {formats,inputKind,type ConversionInput,type FileFormat} from './file-conversion';
import './file-wheel.css';

const internal='application/x-yuta-conversion';
type Wheel={name:string;mode:'drag'|'menu';kind:ReturnType<typeof inputKind>};
export function useFileWheel(onConvert:(item:ConversionInput,format:FileFormat)=>void,onError:(message:string)=>void){
  const zone=useRef<HTMLElement|null>(null),drag=useRef<ConversionInput|null>(null),origin=useRef(0);
  const trigger=useRef<HTMLElement|null>(null),first=useRef<HTMLButtonElement>(null);
  const [wheel,setWheel]=useState<Wheel|null>(null),[over,setOver]=useState<FileFormat|null>(null);
  function close(restore=false){
    setWheel(null);setOver(null);drag.current=null;
    if(restore)trigger.current?.focus({preventScroll:true});trigger.current=null;
  }
  useEffect(()=>{
    const end=()=>close(), escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&wheel){e.preventDefault();e.stopPropagation();close(wheel.mode==='menu');}};
    const outside=(event:PointerEvent)=>{if(wheel?.mode==='menu'&&!zone.current?.querySelector('.yfw-panel')?.contains(event.target as Node))close();};
    const hidden=()=>{if(document.hidden)close();};
    window.addEventListener('dragend',end);window.addEventListener('drop',end);window.addEventListener('blur',end);window.addEventListener('hashchange',end);window.addEventListener('keydown',escape,true);document.addEventListener('pointerdown',outside);document.addEventListener('visibilitychange',hidden);
    return()=>{window.removeEventListener('dragend',end);window.removeEventListener('drop',end);window.removeEventListener('blur',end);window.removeEventListener('hashchange',end);window.removeEventListener('keydown',escape,true);document.removeEventListener('pointerdown',outside);document.removeEventListener('visibilitychange',hidden);};
  },[wheel?.mode]);
  useEffect(()=>{if(wheel?.mode==='menu')first.current?.focus({preventScroll:true});},[wheel?.mode]);
  function start(event:React.DragEvent,file:ConversionInput){
    drag.current=file;origin.current=event.clientX;event.dataTransfer.setData(internal,file.id);event.dataTransfer.effectAllowed='copy';
  }
  function open(file:ConversionInput,button:HTMLElement){
    drag.current=file;trigger.current=button;setWheel({name:file.name,kind:inputKind(file.name),mode:'menu'});
  }
  function valid(event:React.DragEvent){return event.dataTransfer.types.includes(internal)||event.dataTransfer.types.includes('Files');}
  function onDragOver(event:React.DragEvent<HTMLElement>){
    if(!valid(event))return;
    event.preventDefault();
    const target=event.currentTarget.getBoundingClientRect();
    const onRight=event.clientX>=target.left+target.width*.6||!!(event.target as Element).closest('.yfw-panel');
    if(!onRight){if(wheel?.mode==='drag'){setWheel(null);setOver(null);}return;}
    if(drag.current&&!wheel&&event.clientX-origin.current<6)return;
    const item=drag.current,type=event.dataTransfer.items[0]?.type,kind=item?inputKind(item.name):inputKind('',type);
    if(!kind&&(item||type))return;
    if(!wheel||wheel.mode!=='drag')setWheel({mode:'drag',name:item?.name||'Dropped file',kind});
    const targetButton=(event.target as Element).closest<HTMLButtonElement>('[data-format]');
    setOver(targetButton&&!targetButton.disabled?targetButton.dataset.format as FileFormat:null);
  }
  function onDragLeave(event:React.DragEvent<HTMLElement>){
    if(wheel?.mode!=='drag')return;
    if(event.relatedTarget instanceof Node&&event.currentTarget.contains(event.relatedTarget))return;
    const r=event.currentTarget.getBoundingClientRect();
    if(event.clientX<=r.left||event.clientX>=r.right||event.clientY<=r.top||event.clientY>=r.bottom){setWheel(null);setOver(null);}
  }
  function convert(format:FileFormat,file?:File){
    const item=file?{id:'external',name:file.name,file}:drag.current;
    close(wheel?.mode==='menu');
    if(!item)return;
    const kind=inputKind(item.name,item.file?.type);
    if(!kind||kind==='text'&&format!=='PDF'){onError('Use JPEG, PNG or WebP images, or choose PDF for text.');return;}
    onConvert(item,format);
  }
  const overlay=wheel&&<section className="yfw-panel" aria-label="File converter" onDrop={e=>{e.preventDefault();e.stopPropagation();close();}}>
    <header><strong>Convert to</strong><button aria-label="Close converter" onClick={()=>close(true)}><X size={14}/></button></header>
    <div className="yfw-disc" role="group" aria-label="Conversion formats">
      <span className="yfw-hub" aria-hidden="true"><File size={19}/></span>
      {formats.map(format=><button key={format} ref={format==='PDF'?first:undefined} data-format={format} data-over={over===format||undefined}
        aria-label={'Convert '+wheel.name+' to '+format} disabled={wheel.kind==='text'&&format!=='PDF'}
        onClick={()=>convert(format)} onDragOver={e=>{if(valid(e))e.preventDefault();}}
        onDrop={e=>{e.preventDefault();e.stopPropagation();convert(format,e.dataTransfer.files[0]);}}>{format}</button>)}
    </div>
    <small>{wheel.name}</small>
  </section>;
  return {zone,start,open,close,onDragOver,onDragLeave,overlay};
}
