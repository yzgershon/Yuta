import React,{useEffect,useRef,useState} from 'react';
import {ArrowDownToLine,ArrowRight,ArrowUpRight,Check,Copy,FileText,FolderOpen,GripVertical,Image,ImagePlus,Images,PanelsTopLeft,Plus,RefreshCw,ScanLine,Smartphone,Trash2} from 'lucide-react';
import {bytes} from './components';
import type {PanelProps} from './panels';
import {PhoneLinkPanel} from './phone';
import {useFileWheel} from './file-wheel';
import {convertFile,inputKind,type ConversionInput,type FileFormat} from './file-conversion';
import {filesRequest,fileError,type LocalFile} from './files-model';
import {FilesExplorer} from './files-explorer';
import './files-library.css';
import './files-live.css';

type Source='Downloads'|'Photos'|'Explorer'|'Saved';
type Row=LocalFile&{label?:string;downloadId?:string;complete?:boolean};
const sources=[{name:'Downloads',icon:ArrowDownToLine},{name:'Photos',icon:Images},{name:'Explorer',icon:PanelsTopLeft},{name:'Saved',icon:FolderOpen}] as const;
const date=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'});
function age(time:number){
  if(!time)return '';
  const minutes=Math.max(0,Math.floor((Date.now()-time)/60000));
  if(minutes<1)return 'Just now';if(minutes<60)return minutes+' min ago';
  if(minutes<1440)return Math.floor(minutes/60)+'h ago';return date.format(time);
}
function Thumbnail({item}:{item:Row}){
  const [url,setUrl]=useState(''),el=useRef<HTMLSpanElement>(null);
  const image=item.photo||inputKind(item.name)==='image';
  useEffect(()=>{let live=true;setUrl('');if(!image||item.complete===false||!el.current||!window.notch?.files)return;
    const watcher=new IntersectionObserver(entries=>{if(!entries.some(i=>i.isIntersecting))return;watcher.disconnect();
      void filesRequest('thumbnail',{id:item.id}).then(v=>{if(live&&v)setUrl(v);}).catch(()=>{});});
    watcher.observe(el.current);return()=>{live=false;watcher.disconnect();};
  },[item.id,image,item.modified,item.complete]);
  return <span className={'yf-thumb '+(image?'photo':'note')} data-kind={image?'photo':/\.pdf$/i.test(item.name)?'pdf':/\.docx?$/i.test(item.name)?'doc':'file'} ref={el}>{url?<img src={url} alt=""/>:image?<Image size={17}/>:<FileText size={18}/>}</span>;
}
export function FileShelf({state,run}:PanelProps){
  const [phone,setPhone]=useState(false),[source,setSource]=useState<Source>('Downloads'),[revision,refresh]=useState(0);
  const [disk,setDisk]=useState<LocalFile[]>([]),[loading,setLoading]=useState(false),[listError,setListError]=useState('');
  const [selected,select]=useState<Pick<LocalFile,'id'|'name'>|null>(null),[message,setMessage]=useState('');
  const busy=useRef(false),pointer=useRef({x:0,y:0,lastX:0,lastY:0});
  async function convert(item:ConversionInput,format:FileFormat){
    if(busy.current)return;const api=window.notch;
    if(!api?.readConversion||!api.saveConversion){setMessage('Open the Windows app to save converted files.');return;}
    busy.current=true;setMessage('Converting '+item.name+'…');
    try{
      let file=item.file;if(!file){const data=await api.readConversion(item.id);file=new File([data.bytes],data.name,{type:data.type});}
      const blob=await convertFile(file,format),result=await api.saveConversion({name:file.name,id:item.id,format},new Uint8Array(await blob.arrayBuffer()));
      setMessage(result.saved?'Saved '+result.name:'');
    }catch(e){setMessage(fileError(e));}finally{busy.current=false;}
  }
  const wheel=useFileWheel((item,format)=>void convert(item,format),setMessage);
  function change(value:Source){wheel.close();setMessage('');setListError('');setDisk([]);setSource(value);}
  function pick(item:Pick<LocalFile,'id'|'name'>){select(item);setMessage('');}
  useEffect(()=>{
    if(source!=='Photos'&&source!=='Downloads')return;
    let live=true;setLoading(true);setListError('');
    void filesRequest(source==='Photos'?'photos':'recent').then(rows=>{if(live){setDisk(rows);if(rows.length)select(old=>old||rows[0]);}}).catch(e=>{if(live){setDisk([]);if(window.notch?.files)setListError(fileError(e));}}).finally(()=>{if(live)setLoading(false);});
    return()=>{live=false;};
  },[source,revision]);
  async function addPhotos(){
    try{const ids=await filesRequest('addPhotos');if(!ids.length)return;change('Photos');refresh(n=>n+1);}
    catch(e){setMessage(fileError(e));}
  }
  async function share(){wheel.close();setPhone(true);if(state.shelf.length)await run('phone.offer',{ids:state.shelf.map(f=>f.id)});}
  const saved:Row[]=state.shelf.map(f=>({id:'saved:'+f.id,name:f.name,size:f.size,modified:0,location:'',label:'Saved file'}));
  const tracked:Row[]=(state.downloads?.enabled?state.downloads.items:[]).map(d=>({id:'download:'+d.id,downloadId:d.id,complete:d.status==='complete',name:d.name,size:d.received,modified:d.modifiedAt||d.startedAt,location:d.path.replace(/[\\/][^\\/]+$/,''),label:d.status==='complete'?undefined:d.status==='active'?'Downloading':d.status}));
  const identity=(f:LocalFile)=>(f.location.replace(/[\\/]+$/,'')+'\\'+f.name).toLowerCase(),known=new Set(tracked.map(identity));
  const rows:Row[]=source==='Saved'?saved:source==='Photos'?disk:[...tracked,...disk.filter(f=>!known.has(identity(f)))].sort((a,b)=>b.modified-a.modified).slice(0,55);
  function nativeDrag(e:React.DragEvent,item:Row){e.preventDefault();e.stopPropagation();void run('shelf.drag',{id:item.id.slice(6)});}
  async function open(item:Row){
    try{if(item.downloadId)await run('downloads.open',{id:item.downloadId});else if(item.id.startsWith('saved:'))await run('shelf.open',{id:item.id.slice(6)});else await filesRequest('open',{id:item.id});}
    catch(e){setMessage(fileError(e));}
  }
  async function reveal(item:Row){try{if(item.downloadId)await run('downloads.reveal',{id:item.downloadId});else await filesRequest('reveal',{id:item.id});}catch(e){setMessage(fileError(e));}}
  const act=(item:Row,command:'shelf.remove'|'shelf.save'|'shelf.copy')=>void run(command,{id:item.id.slice(6)}).catch(e=>setMessage(fileError(e)));
  return <section className="yf-files yf-live yfw-zone" aria-label="Files workspace" ref={wheel.zone} onDragOver={source==='Explorer'?undefined:wheel.onDragOver} onDragLeave={wheel.onDragLeave}
    onDrop={e=>{e.preventDefault();wheel.close();if(e.dataTransfer.files.length&&window.notch?.addDroppedFiles)void window.notch.addDroppedFiles(Array.from(e.dataTransfer.files)).then(r=>{if(r.ok)change('Saved');else setMessage(r.error||'Could not add that file.');}).catch(e=>setMessage(fileError(e)));}}>
    <header className="yf-head"><h2>Files</h2><div className="yf-live-actions">
      {source==='Saved'?<><button className="yf-add" title="Send to phone" aria-label="Send to phone" onClick={()=>void share()}><Smartphone size={14}/></button>
        <button className="yf-add" aria-label="Copy all files" title="Copy all files" disabled={!saved.length} onClick={()=>void run('shelf.copyAll')}><Copy size={13}/></button>
        <button className="yf-add" aria-label="Clear shelf" title="Clear Saved" disabled={!saved.length} onClick={()=>void run('shelf.clear')}><Trash2 size={13}/></button>
        <button className="yf-add" onClick={()=>void run('shelf.add')}><Plus size={14}/>Add files</button></>:<>
        <button className="yf-add" aria-label={'Refresh '+source} title="Refresh" onClick={()=>refresh(n=>n+1)}><RefreshCw size={13}/></button>
        {source!=='Explorer'&&<button className="yf-add" onClick={()=>void addPhotos()}><ImagePlus size={14}/>Add photo</button>}</>}
    </div></header>
    <div className="yf-sources" role="group" aria-label="File source">{sources.map(({name,icon:Icon})=><button key={name} aria-label={name==='Downloads'?'Recent downloads':name} aria-pressed={source===name} onClick={()=>{if(source!==name)change(name);}}><Icon size={13}/>{name}</button>)}</div>
    {source==='Explorer'?<FilesExplorer selected={selected} select={pick} revision={revision} report={setMessage}/>:<section className="yf-list yf-live-list" aria-label={source==='Saved'?'Saved files':'Recent '+source.toLowerCase()}>
      {rows.map(item=>{const convertible=item.complete!==false&&!!inputKind(item.name),isSaved=item.id.startsWith('saved:');
        return <div className="yf-record" key={item.id}><button className="yf-file" aria-pressed={selected?.id===item.id} draggable={isSaved||convertible}
          onPointerDown={e=>{pointer.current={x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY};}} onPointerMove={e=>{if(e.buttons===1){pointer.current.lastX=e.clientX;pointer.current.lastY=e.clientY;}}}
          onDragStart={e=>{const p=pointer.current,dx=p.lastX-p.x,dy=p.lastY-p.y;if(isSaved&&(!convertible||(Math.hypot(dx,dy)>=3&&(dx<3||dx<Math.abs(dy))))){nativeDrag(e,item);return;}if(convertible){pick(item);wheel.start(e,item);}}}
          onClick={()=>pick(item)} onDoubleClick={()=>{if(item.complete!==false)void open(item);}}>
          <Thumbnail item={item}/><span className="yf-details"><b title={item.name}>{item.name}</b><small>{[item.label||((item.name.match(/\.([^.]+)$/)?.[1]||'file').toUpperCase()),item.size?bytes(item.size):'',age(item.modified)].filter(Boolean).join(' · ')}</small></span>
          {selected?.id===item.id&&<Check size={13}/>}</button>
          {convertible&&<button className="yf-quick" aria-label={'Convert '+item.name} title="Convert" onClick={e=>{pick(item);wheel.open(item,e.currentTarget);}}><ScanLine size={14}/></button>}
          {item.complete!==false&&<button className="yf-quick" aria-label={'Open '+item.name} title="Open" onClick={()=>void open(item)}><ArrowUpRight size={14}/></button>}
          {isSaved?<><button className="yf-quick" draggable aria-label={'Drag or copy '+item.name+' to another app'} title="Drag to another app, or click to copy" onDragStart={e=>nativeDrag(e,item)} onClick={()=>act(item,'shelf.copy')}><GripVertical size={14}/></button>
            <button className="yf-quick" aria-label={'Save '+item.name} title="Save a copy" onClick={()=>act(item,'shelf.save')}><ArrowDownToLine size={14}/></button>
            <button className="yf-quick" aria-label={'Remove '+item.name+' from shelf'} title="Remove from Saved" onClick={()=>act(item,'shelf.remove')}><Trash2 size={13}/></button></>:
            <button className="yf-quick" aria-label={'Show '+item.name+' in folder'} title="Show in folder" onClick={()=>void reveal(item)}><FolderOpen size={14}/></button>}
        </div>;})}
      {!rows.length&&<div className="yf-native-empty yf-placeholder" role="status">
        <span aria-hidden>{loading?<RefreshCw size={19}/>:source==='Photos'?<Images size={23}/>:source==='Saved'?<FolderOpen size={24}/>:<ArrowDownToLine size={23}/>}</span>
        <strong>{listError||(loading?'Loading files…':source==='Saved'?'Drop files here to save them.':source==='Photos'?'No recent photos':'No recent downloads.')}</strong>
        {!loading&&!listError&&(source==='Saved'?<small>Drag files here from any Explorer window.</small>:source==='Photos'?
          <button className="yf-add" onClick={()=>void addPhotos()}>Choose a photo</button>:
          state.shelf.length?<button className="yf-add" onClick={()=>change('Saved')}>View {state.shelf.length} saved {state.shelf.length===1?'file':'files'} <ArrowRight size={13}/></button>
          :<small>New downloads will appear here.</small>)}
      </div>}
    </section>}
    <footer className="yf-rest">{source!=='Explorer'&&rows.some(f=>f.complete!==false&&inputKind(f.name))&&<span><ArrowRight size={12}/>Drag right to convert</span>}<div className="yf-feedback" role="status">{message}</div></footer>
    {wheel.overlay}{phone&&<PhoneLinkPanel state={state} run={run} close={()=>setPhone(false)}/>}
  </section>;
}
