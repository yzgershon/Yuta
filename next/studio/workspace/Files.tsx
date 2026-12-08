import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowUpRight, Check, ChevronRight, Columns2, FileText, Folder, FolderOpen, ImagePlus, Images, PanelsTopLeft, Plus, ScanLine } from 'lucide-react';
import {useFileWheel} from '../../src/file-wheel';
import {convertFile,extensions,type ConversionInput,type FileFormat} from '../../src/file-conversion';
import './files.css';

type Source = 'Downloads' | 'Photos' | 'Explorer';
type FileEntry = { id: string; name: string; type: 'photo' | 'palette' | 'note'; metadata: string; source: 'Downloads' | 'Photos'; url?: string };
type FolderId = 'downloads' | 'pictures' | 'project';
const photo = new URL('../blue-ridge.jpg', import.meta.url).href;
const examples: FileEntry[] = [
  { id: 'ridge', name: 'Blue Ridge.jpg', type: 'photo', metadata: 'Photograph · 4 min ago', source: 'Downloads', url: photo },
  { id: 'brief', name: 'Field notes.txt', type: 'note', metadata: 'Plain text · 18 min ago', source: 'Downloads' },
  { id: 'palette', name: 'Palette study.png', type: 'palette', metadata: 'Color study · Today', source: 'Downloads' },
];
const note = ['FIELD NOTES', 'Blue Ridge, Virginia', 'An early start on the ridge. The light changed', 'from warm peach to blue before the mist lifted.', 'Keep the wide photograph for the cover.'];
const swatches = ['#bac0d9', '#7d8cb0', '#364a69', '#dfae91', '#eed9af'];
const folders: {id: FolderId; title: string; path: string}[] = [
  {id: 'downloads', title: 'Downloads', path: 'This PC / Downloads'},
  {id: 'pictures', title: 'Camera roll', path: 'Pictures / Camera roll'},
  {id: 'project', title: 'Design exports', path: 'Documents / Design exports'},
];
const initialContents: Record<FolderId, string[]> = {
  downloads: examples.map(entry => entry.name), pictures: ['Morning walk.jpg', 'Trailhead.jpg'], project: ['Cover layout.png'],
};
const imageInput = 'image/jpeg,image/png,image/webp';

function Thumbnail({ entry }: { entry: FileEntry }) {
  if (entry.type === 'photo') return <span className="yf-thumb photo"><img src={entry.url} alt="" /></span>;
  if (entry.type === 'palette') return <span className="yf-thumb palette" aria-hidden="true">{swatches.map(color => <i key={color} style={{backgroundColor:color}} />)}</span>;
  return <span className="yf-thumb note"><FileText aria-hidden="true" size={18} /></span>;
}

async function sampleFile(file:FileEntry) {
  if(file.type==='note') return new File([note.join('\n')],file.name,{type:'text/plain'});
  if(file.url){
    const response=await fetch(file.url);if(!response.ok)throw Error('The source photo could not be opened.');
    const blob=await response.blob();return new File([blob],file.name,{type:blob.type});
  }
  const canvas=document.createElement('canvas');canvas.width=750;canvas.height=420;
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Image conversion is unavailable.');
  swatches.forEach((color,i)=>{ctx.fillStyle=color;ctx.fillRect(i*150,0,150,420);});
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Could not open the color study.')),'image/png'));
  return new File([blob],file.name,{type:'image/png'});
}

type Result = { name: string; url: string };
export function Files() {
  const [source, setSource] = useState<Source>('Downloads');
  const [files, setFiles] = useState(examples);
  const [selectedId, setSelectedId] = useState(examples[0].id);
  const [folderId, setFolderId] = useState<FolderId>('downloads');
  const [pair, setPair] = useState<FolderId | null>(null);
  const [choosingPair, setChoosingPair] = useState(false);
  const [contents, setContents] = useState(initialContents);
  const [result, setResult] = useState<Result | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const imported = useRef<string[]>([]);
  const offset = useRef(0);
  const entry = files.find(file => file.id === selectedId) || examples[0];
  const visible = source === 'Photos' ? files.filter(file => file.type !== 'note') : files.filter(file => file.source === 'Downloads');
  const folder = folders.find(item => item.id === folderId)!;
  useEffect(() => () => {generation.current++; imported.current.forEach(url => URL.revokeObjectURL(url));}, []);
  useEffect(() => () => {if (result) URL.revokeObjectURL(result.url);}, [result]);

  function resetConversion() {
    generation.current++; setResult(null); setStatus(''); setBusy(false);
  }
  function pick(file: FileEntry) {
    resetConversion(); setSelectedId(file.id);
  }
  function switchSource(value: Source) {
    resetConversion(); wheel.close(); setSource(value);
    if (value === 'Photos' && entry.type === 'note') setSelectedId(files.find(file => file.type !== 'note')!.id);
    if (value === 'Downloads' && entry.source !== 'Downloads') setSelectedId(examples[0].id);
  }
  function importImage(file?: File) {
    if (!file || !imageInput.split(',').includes(file.type)) {setStatus('Choose a PNG, JPEG or WebP image.');return;}
    const url = URL.createObjectURL(file); imported.current.push(url);
    const added: FileEntry = {id: 'local-'+(++offset.current), name: file.name, type: 'photo', source: 'Photos', metadata: 'Local image', url};
    setFiles(previous => [added, ...previous]); pick(added); setSource('Photos');
    return added;
  }
  async function make(item:ConversionInput,format:FileFormat) {
    const request=++generation.current;
    setBusy(true);setStatus('');setResult(null);
    try{
      const fixture=files.find(f=>f.id===item.id);
      const file=item.file||(fixture?await sampleFile(fixture):null);
      if(!file)throw Error('The source file is unavailable.');
      const blob=await convertFile(file,format);
      if(request===generation.current)setResult({url:URL.createObjectURL(blob),name:file.name.replace(/\.[^.]+$/,'')+'.'+extensions[format]});
    }catch(error){if(request===generation.current)setStatus(error instanceof Error?error.message:'Could not convert this file.');}
    finally{if(request===generation.current)setBusy(false);}
  }
  const wheel=useFileWheel((item,format)=>void make(item,format),setStatus);
  function selectFolder(id: FolderId) {
    setStatus('');
    if (choosingPair && id !== folderId) {setPair(id); setChoosingPair(false);}
    else {setFolderId(id); setPair(null); setChoosingPair(false);}
  }
  function copyIntoFolder() {
    const dest = pair || folderId;
    if (contents[dest].includes(entry.name)) {setStatus(entry.name+' is already in that window.');return;}
    setContents(previous => ({...previous, [dest]: [...previous[dest],entry.name]}));
    setStatus('Copied '+entry.name+' to '+folders.find(item=>item.id===dest)!.title+'.');
  }
  function folderPane(id: FolderId) {
    const current = folders.find(item=>item.id===id)!;
    return <div key={id} className="yf-pane"><span><Folder size={13}/>{current.title}</span><ul>{contents[id].map(name=><li key={name} title={name}>{name}</li>)}</ul></div>;
  }
  return <section className="yf-files yfw-zone" aria-label="Files" ref={wheel.zone} onDragOver={source!=='Explorer'?wheel.onDragOver:undefined} onDragLeave={wheel.onDragLeave}>
    <header className="yf-head"><h2>Files</h2><button onClick={()=>input.current?.click()} className="yf-add" title="Add a local photo"><ImagePlus size={15}/>Add photo</button>
      <input type="file" ref={input} accept={imageInput} hidden onChange={e=>{if(e.target.files?.length)importImage(e.target.files[0]);e.target.value='';}}/>
    </header>
    <div className={"yf-columns"+(source!=='Explorer'?' yf-recent':'')}><div className="yf-library">
      <div className="yf-sources" role="group" aria-label="File source">{(['Downloads','Photos','Explorer'] as Source[]).map((value,i)=>{
        const Icon = [ArrowDownToLine, Images, PanelsTopLeft][i];
        return <button key={value} aria-pressed={value===source} onClick={()=>switchSource(value)}><Icon size={13}/>{value}</button>;
      })}</div>
      {source==='Explorer'?<div className="yf-list" aria-label="Open Explorer windows">{folders.map(item=>
        <button key={item.id} onClick={()=>selectFolder(item.id)} aria-label={(choosingPair?'Pair with ':'Preview window ')+item.title} aria-pressed={item.id===folderId||item.id===pair} className="yf-file">
          <span className="yf-thumb folder"><FolderOpen size={18}/></span><span className="yf-details"><b>{item.title}</b><small>{item.path}</small></span>
          {item.id===pair?<Columns2 size={14}/>:<ArrowUpRight size={14}/>}</button>)}</div>
      :<div className="yf-list" aria-label={'Recent '+source.toLowerCase()}>{visible.map(file=><div className="yf-record" key={file.id}>
        <button draggable onDragStart={event=>{pick(file);wheel.start(event,file);}} aria-pressed={entry.id===file.id} className="yf-file" onClick={()=>pick(file)}>
          <Thumbnail entry={file}/><span className="yf-details"><b>{file.name}</b><small>{file.metadata}</small></span>
          {entry.id===file.id?<Check size={14}/>:<ChevronRight size={14}/>}</button>
        <button className="yf-quick" aria-label={'Convert '+file.name} title={'Convert '+file.name} onClick={event=>{pick(file);wheel.open(file,event.currentTarget);}}><ScanLine size={15}/></button>
      </div>)}</div>}
    </div>
    {source==='Explorer'?<section className="yf-explorer" aria-label="Explorer workspace">
      <header><span><PanelsTopLeft size={15}/>{pair?'Side by side':'Window preview'}</span>
        <button className="yf-add" onClick={()=>{setStatus('');if(pair)setPair(null);else setChoosingPair(!choosingPair);}}><Columns2 size={13}/>{pair?'Unpair':choosingPair?'Cancel':'Pair windows'}</button></header>
      <div className={'yf-panes'+(pair?' paired':'')}>{folderPane(folder.id)}{pair&&folderPane(pair)}</div>
      <footer><button className="yf-copy-to" onClick={copyIntoFolder}><Plus size={13}/>Copy selected file here</button>
        <small role="status">{status || (choosingPair?'Choose the second window.': 'Preview windows · '+entry.name+' selected')}</small></footer>
    </section>:null}</div>
    {source!=='Explorer'&&<footer className="yf-rest"><span><ArrowUpRight size={13}/>Drag right to convert</span>
      <div aria-live="polite" className="yf-feedback">{result?<a className="yf-save" href={result.url} download={result.name}><ArrowDownToLine size={13}/><span>Save {result.name}</span></a>:busy?'Converting?':status}</div></footer>}
    {wheel.overlay}
  </section>;
}
