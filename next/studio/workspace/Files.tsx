import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowUpRight, Check, ChevronRight, Columns2, FileText, Folder, FolderOpen, ImagePlus, Images, PanelsTopLeft, Plus, ScanLine } from 'lucide-react';
import './files.css';

type Source = 'Downloads' | 'Photos' | 'Explorer';
type Format = 'PDF' | 'PNG' | 'JPEG' | 'WebP';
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
const formats: Format[] = ['PDF', 'PNG', 'JPEG', 'WebP'];
const mime: Record<Format, string> = { PDF: 'application/pdf', PNG: 'image/png', JPEG: 'image/jpeg', WebP: 'image/webp' };
const ext: Record<Format, string> = { PDF: 'pdf', PNG: 'png', JPEG: 'jpg', WebP: 'webp' };
const imageInput = 'image/jpeg,image/png,image/webp';
const dragType = 'application/x-yuta-studio-file';

function Thumbnail({ entry }: { entry: FileEntry }) {
  if (entry.type === 'photo') return <span className="yf-thumb photo"><img src={entry.url} alt="" /></span>;
  if (entry.type === 'palette') return <span className="yf-thumb palette" aria-hidden="true">{swatches.map(color => <i key={color} style={{backgroundColor:color}} />)}</span>;
  return <span className="yf-thumb note"><FileText aria-hidden="true" size={18} /></span>;
}

async function sourceCanvas(entry: FileEntry) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image conversion is unavailable in this browser.');
  if (entry.type === 'photo' && entry.url) {
    const image = new Image();
    image.src = entry.url;
    await image.decode();
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    ctx.drawImage(image, 0, 0);
  } else if (entry.type === 'palette') {
    canvas.width = 750; canvas.height = 420;
    swatches.forEach((color, index) => {ctx.fillStyle = color; ctx.fillRect(index * 150, 0, 150, 420);});
  } else {
    canvas.width = 900; canvas.height = 1100;
    ctx.fillStyle = '#fffdf9'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    note.forEach((line, index) => {
      ctx.fillStyle = index === 0 ? '#4e6388' : '#25232b';
      ctx.font = index === 0 ? '600 22px sans-serif' : index === 1 ? '600 44px sans-serif' : '28px sans-serif';
      ctx.fillText(line, 56, [80, 162, 248, 294, 362][index]);
    });
  }
  return canvas;
}

function encodeCanvas(canvas: HTMLCanvasElement, type: string) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => {
    if (blob && blob.type === type) resolve(blob);
    else reject(new Error('That format is unavailable in this browser.'));
  }, type, .92));
}

// One image on a proportional PDF page. Offsets are byte counts, including the JPEG stream.
async function imagePdf(jpeg: Blob, width: number, height: number) {
  const scale = 792 / Math.max(width, height);
  const box = [width, height].map(value => (value * scale).toFixed(2));
  const draw = `q ${box[0]} 0 0 ${box[1]} 0 0 cm /Photo Do Q\n`;
  const encode = (value: string) => new TextEncoder().encode(value);
  const objects: (string | Uint8Array<ArrayBuffer>)[][] = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${box.join(' ')}] /Resources << /XObject << /Photo 4 0 R >> >> /Contents 5 0 R >>`],
    [`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size} >>\nstream\n`, new Uint8Array(await jpeg.arrayBuffer()), '\nendstream'],
    [`<< /Length ${encode(draw).length} >>\nstream\n${draw}endstream`],
  ];
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const offsets = [0];
  let length = 0;
  function append(part: string | Uint8Array<ArrayBuffer>) {
    const bytes = typeof part === 'string' ? encode(part) : part;
    chunks.push(bytes); length += bytes.byteLength;
  }
  append('%PDF-1.4\n');
  objects.forEach((parts, index) => {
    offsets.push(length); append(`${index + 1} 0 obj\n`); parts.forEach(append); append('\nendobj\n');
  });
  const xref = length;
  append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  offsets.slice(1).forEach(offset => append(`${String(offset).padStart(10, '0')} 00000 n \n`));
  append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, {type:mime.PDF});
}

async function convert(entry: FileEntry, format: Format) {
  const canvas = await sourceCanvas(entry);
  // JPEG has no alpha. Composite onto white for a predictable PDF or JPEG page.
  if (format === 'PDF' || format === 'JPEG') {
    const ctx = canvas.getContext('2d')!;
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = 'white'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  if (format === 'PDF') return imagePdf(await encodeCanvas(canvas, mime.JPEG), canvas.width, canvas.height);
  return encodeCanvas(canvas, mime[format]);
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
  const [over, setOver] = useState<Format | null>(null);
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
    generation.current++; setResult(null); setStatus(''); setBusy(false); setOver(null);
  }
  function pick(file: FileEntry) {
    resetConversion(); setSelectedId(file.id);
  }
  function switchSource(value: Source) {
    resetConversion(); setSource(value);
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
  async function make(format: Format, file = entry) {
    const request = ++generation.current;
    setBusy(true); setOver(null); setStatus(''); setResult(null);
    try {
      const blob = await convert(file, format);
      if (request === generation.current) setResult({url: URL.createObjectURL(blob), name:file.name.replace(/\.[^.]+$/, '')+'.'+ext[format]});
    } catch {
      if (request === generation.current) setStatus('Couldn’t convert this file. Try another image.');
    } finally {if (request === generation.current) setBusy(false);}
  }
  const previewDrag = (event: React.DragEvent) => event.dataTransfer.types.includes(dragType) || event.dataTransfer.types.includes('Files');
  function drop(event: React.DragEvent, format: Format) {
    event.preventDefault(); setOver(null);
    const id = event.dataTransfer.getData(dragType);
    const item = id ? files.find(file => file.id === id) : importImage(event.dataTransfer.files[0]);
    if (item) {setSelectedId(item.id); void make(format, item);}
  }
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
  return <section className="yf-files" aria-label="Files">
    <header className="yf-head"><h2>Files</h2><button onClick={()=>input.current?.click()} className="yf-add" title="Add a local photo"><ImagePlus size={15}/>Add photo</button>
      <input type="file" ref={input} accept={imageInput} hidden onChange={e=>{if(e.target.files?.length)importImage(e.target.files[0]);e.target.value='';}}/>
    </header>
    <div className="yf-columns"><div className="yf-library">
      <div className="yf-sources" role="group" aria-label="File source">{(['Downloads','Photos','Explorer'] as Source[]).map((value,i)=>{
        const Icon = [ArrowDownToLine, Images, PanelsTopLeft][i];
        return <button key={value} aria-pressed={value===source} onClick={()=>switchSource(value)}><Icon size={13}/>{value}</button>;
      })}</div>
      {source==='Explorer'?<div className="yf-list" aria-label="Open Explorer windows">{folders.map(item=>
        <button key={item.id} onClick={()=>selectFolder(item.id)} aria-label={(choosingPair?'Pair with ':'Preview window ')+item.title} aria-pressed={item.id===folderId||item.id===pair} className="yf-file">
          <span className="yf-thumb folder"><FolderOpen size={18}/></span><span className="yf-details"><b>{item.title}</b><small>{item.path}</small></span>
          {item.id===pair?<Columns2 size={14}/>:<ArrowUpRight size={14}/>}</button>)}</div>
      :<div className="yf-list" aria-label={'Recent '+source.toLowerCase()}>{visible.map(file=><button key={file.id} draggable onDragStart={event=>{
        event.dataTransfer.setData(dragType,file.id); event.dataTransfer.effectAllowed='copy';pick(file);
      }} aria-pressed={entry.id===file.id} className="yf-file" onClick={()=>pick(file)}>
        <Thumbnail entry={file}/><span className="yf-details"><b>{file.name}</b><small>{file.metadata}</small></span>
        {entry.id===file.id?<Check size={14}/>:<ChevronRight size={14}/>}</button>)}</div>}
    </div>
    {source==='Explorer'?<section className="yf-explorer" aria-label="Explorer workspace">
      <header><span><PanelsTopLeft size={15}/>{pair?'Side by side':'Window preview'}</span>
        <button className="yf-add" onClick={()=>{setStatus('');if(pair)setPair(null);else setChoosingPair(!choosingPair);}}><Columns2 size={13}/>{pair?'Unpair':choosingPair?'Cancel':'Pair windows'}</button></header>
      <div className={'yf-panes'+(pair?' paired':'')}>{folderPane(folder.id)}{pair&&folderPane(pair)}</div>
      <footer><button className="yf-copy-to" onClick={copyIntoFolder}><Plus size={13}/>Copy selected file here</button>
        <small role="status">{status || (choosingPair?'Choose the second window.': 'Preview windows · '+entry.name+' selected')}</small></footer>
    </section>:<section className="yf-convert" aria-label="File converter">
      <div className="yf-convert-copy"><span className="yf-convert-label"><ScanLine size={15}/>Convert</span>
        <p>Drag a file onto a format, or choose one.</p>
        <div aria-live="polite" className="yf-feedback">{result?<a className="yf-save" href={result.url} download={result.name} title={result.name}><ArrowDownToLine size={14}/><span>Save {result.name}</span></a>:busy?'Converting…':status}</div>
      </div>
      <div className="yf-wheel" aria-label="Conversion formats"><div className="yf-wheel-hub" title={entry.name}><Thumbnail entry={entry}/></div>
        {formats.map(format=><button key={format} data-format={format} data-over={over===format||undefined} aria-label={'Convert '+entry.name+' to '+format}
          onClick={()=>void make(format)} onDragOver={event=>{if(previewDrag(event)){event.preventDefault();event.dataTransfer.dropEffect='copy';setOver(format);}}}
          onDragLeave={()=>setOver(null)} onDrop={event=>drop(event,format)}>{format}</button>)}
      </div>
    </section>}</div>
  </section>;
}
