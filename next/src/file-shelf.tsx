import React,{useRef,useState} from 'react';
import {ArrowRight,ScanLine} from 'lucide-react';
import {RecentDownloads} from './activity';
import {Empty, I, IconButton, Segments, bytes} from './components';
import type {PanelProps} from './panels';
import {PhoneLinkPanel} from './phone';
import {useFileWheel} from './file-wheel';
import {convertFile,inputKind,type ConversionInput,type FileFormat} from './file-conversion';

export function FileShelf({state,run}:PanelProps){
  const [phone,setPhone]=useState(false),[source,setSource]=useState<'saved'|'downloads'>('saved');
  const [message,setMessage]=useState(''), busy=useRef(false), pointer=useRef({x:0,y:0,lastX:0,lastY:0});
  async function convert(item:ConversionInput,format:FileFormat){
    if(busy.current)return;
    const api=window.notch;
    if(!api?.readConversion||!api.saveConversion){setMessage('Open the Windows app to save converted files.');return;}
    busy.current=true;setMessage('Converting '+item.name+'…');
    try{
      let file=item.file;
      if(!file){const source=await api.readConversion(item.id);file=new File([source.bytes],source.name,{type:source.type});}
      const blob=await convertFile(file,format);
      const result=await api.saveConversion({name:file.name,id:item.id,format},new Uint8Array(await blob.arrayBuffer()));
      setMessage(result.saved?'Saved '+result.name:'');
    }catch(error){const text=error instanceof Error?error.message:'Could not convert this file.';setMessage(text.replace(/^.*?: Error: /,''));}
    finally{busy.current=false;}
  }
  const wheel=useFileWheel((item,format)=>void convert(item,format),setMessage);
  function menu(item:ConversionInput,el:HTMLElement){setMessage('');wheel.open(item,el);}
  const change=(s:'saved'|'downloads')=>{wheel.close();setMessage('');setSource(s);};
  const share=async()=>{wheel.close();setPhone(true);if(state.shelf.length)await run('phone.offer',{ids:state.shelf.map(f=>f.id)});};
  return <section className="shelf yfw-zone" ref={wheel.zone} onDragOver={wheel.onDragOver} onDragLeave={wheel.onDragLeave}
    onDrop={event=>{event.preventDefault();wheel.close();if(event.dataTransfer.files.length&&window.notch?.addDroppedFiles)void window.notch.addDroppedFiles(Array.from(event.dataTransfer.files)).then(result=>{
      if(result.ok){setMessage('');setSource('saved');}else setMessage(result.error||'Could not add this file.');
    }).catch(()=>setMessage('Could not add this file.'));}}>
    <div className="panel-title"><strong>Files</strong><Segments value={source} options={[{value:'saved',label:'Saved'},{value:'downloads',label:'Recent downloads'}]} onChange={change}/>
      {source==='saved'&&<><button className="small-button" onClick={()=>void share()}><I name="phone"/>Send to phone</button>
      <IconButton name="copy" label="Copy all files" disabled={!state.shelf.length} onClick={()=>void run('shelf.copyAll')}/>
      <IconButton name="delete" label="Clear shelf" disabled={!state.shelf.length} onClick={()=>void run('shelf.clear')}/>
      <IconButton name="plus" label="Add files" onClick={()=>void run('shelf.add')}/></>}
    </div>
    {source==='downloads'?<RecentDownloads state={state} run={run} onConvert={menu} onConvertDrag={wheel.start}/>:<div className="shelf-files scroll">{state.shelf.length?state.shelf.map(f=>{
      const item={id:'saved:'+f.id,name:f.name},convertible=!!inputKind(f.name);
      const nativeDrag=(e:React.DragEvent)=>{e.preventDefault();e.stopPropagation();void run('shelf.drag',{id:f.id});};
      return <article className="shelf-file card" key={f.id} draggable onPointerDown={e=>{pointer.current={x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY};}}
        onPointerMove={e=>{if(e.buttons===1){pointer.current.lastX=e.clientX;pointer.current.lastY=e.clientY;}}}
        onDragStart={e=>{
          const point=pointer.current,dx=point.lastX-point.x,dy=point.lastY-point.y;
          if(convertible&&(dx>=3&&dx>=Math.abs(dy)||Math.hypot(dx,dy)<3)){wheel.start(e,item);return;}
          nativeDrag(e);
        }}><button onClick={()=>void run('shelf.open',{id:f.id})}><I name="file" size={32}/><strong>{f.name}</strong><span>{bytes(f.size)}</span></button>
        <div className="shelf-actions">{convertible&&<><button className="icon-button" aria-label={'Convert '+f.name} title={'Convert '+f.name} onClick={e=>menu(item,e.currentTarget)}><ScanLine size={14}/></button>
          <button className="icon-button" draggable aria-label={'Drag or copy '+f.name+' to another app'} title="Drag to another app, or click to copy" onDragStart={nativeDrag} onClick={()=>void run('shelf.copy',{id:f.id})}><I name="grip" size={14}/></button></>}
          <IconButton name="copy" label={'Copy '+f.name} onClick={()=>void run('shelf.copy',{id:f.id})}/>
          <IconButton name="download" label={'Save '+f.name} onClick={()=>void run('shelf.save',{id:f.id})}/>
          <IconButton name="close" label={'Remove '+f.name+' from shelf'} onClick={()=>void run('shelf.remove',{id:f.id})}/></div>
      </article>;
    }):<div className="shelf-empty"><Empty icon="shelf" title="A place for files in transit" detail="Drop files here, then drag them into another app."/><button className="small-button" onClick={()=>setPhone(true)}>Or get files from your phone <I name="phone"/></button></div>}</div>}
    <p className="yfw-status" role="status">{message}</p>
    {!message&&(source==='saved'?state.shelf.some(f=>inputKind(f.name)):state.downloads?.items.some(f=>f.status==='complete'&&inputKind(f.name)))&&<small className="yfw-hint"><ArrowRight size={12}/>Drag right to convert</small>}
    {wheel.overlay}
    {phone&&<PhoneLinkPanel state={state} run={run} close={()=>setPhone(false)}/>}
  </section>;
}
