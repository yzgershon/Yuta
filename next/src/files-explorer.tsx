import React,{useEffect,useState} from 'react';
import {ArrowLeft,ArrowUpRight,Columns2,File,Folder,FolderOpen,PanelsTopLeft,Plus} from 'lucide-react';
import {filesRequest,fileError,type ExplorerWindow,type FolderContents,type LocalFile} from './files-model';

type Selection=Pick<LocalFile,'id'|'name'>;
type PaneProps={root:ExplorerWindow;selected:Selection|null;select:(item:Selection)=>void;report:(message:string)=>void;refresh:number;};
function FolderPane({root,selected,select,report,refresh}:PaneProps){
  const [id,setId]=useState(root.id),[contents,setContents]=useState<FolderContents|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[revision,update]=useState(0),[copying,setCopying]=useState(false);
  useEffect(()=>{let live=true;setLoading(true);setError('');setContents(null);
    void filesRequest('browse',{id}).then(result=>{if(live)setContents(result);}).catch(e=>{if(live)setError(fileError(e));}).finally(()=>{if(live)setLoading(false);});
    return()=>{live=false;};
  },[id,refresh,revision]);
  const title=contents?.title||root.title;
  async function copy(){if(!selected||copying)return;setCopying(true);
    try{const result=await filesRequest('copy',{from:selected.id,to:id});report('Copied '+result.name+' to '+result.folder+'.');update(v=>v+1);}
    catch(e){report(fileError(e));}finally{setCopying(false);}
  }
  return <section className="yf-pane yf-native-pane" aria-label={'Folder '+title}>
    <div className="yf-folder-head">{contents?.parent&&<button title="Parent folder" aria-label={'Parent of '+title} onClick={()=>setId(contents.parent!)}><ArrowLeft size={12}/></button>}
      <Folder size={13}/><b title={contents?.path||root.path}>{title}</b>
      <button title="Open in Explorer" aria-label={'Open '+title+' in Explorer'} onClick={()=>void filesRequest('open',{id}).catch(e=>report(fileError(e)))}><ArrowUpRight size={13}/></button>
    </div>
    <ul aria-label={'Contents of '+title}>{contents?.items.map(item=><li key={item.id}><button type="button" aria-pressed={!item.folder&&item.id===selected?.id}
      onClick={()=>item.folder?setId(item.id):select(item)} onDoubleClick={()=>{if(!item.folder)void filesRequest('open',{id:item.id}).catch(e=>report(fileError(e)));}} title={item.name}>
      {item.folder?<Folder size={12}/>:<File size={12}/>}<span>{item.name}</span></button></li>)}</ul>
    {loading?<small>Loading folder…</small>:error?<small>{error}</small>:!contents?.items.length?<small>Empty folder</small>:null}
    <button className="yf-copy-to" disabled={!selected||copying||!contents} title={selected?'Copy '+selected.name+' to '+title:'Select a file to copy'}
      aria-label={'Copy selected file to '+title} onClick={()=>void copy()}><Plus size={12}/>Copy here</button>
  </section>;
}
export function FilesExplorer({selected,select,revision,report}:{selected:Selection|null;select:(i:Selection)=>void;revision:number;report:(s:string)=>void}){
  const [windows,setWindows]=useState<ExplorerWindow[]>([]),[primary,first]=useState(''),[partner,second]=useState(''),[pairing,setPairing]=useState(false),[loading,busy]=useState(true),[error,setError]=useState('');
  useEffect(()=>{let live=true;busy(true);setError('');
    void filesRequest('windows').then(all=>{if(!live)return;setWindows(all);first(old=>all.some(x=>x.id===old)?old:all[0]?.id||'');second(old=>all.some(x=>x.id===old)?old:'');}).catch(e=>{if(live){setWindows([]);setError(fileError(e));}}).finally(()=>{if(live)busy(false);});
    return()=>{live=false;};
  },[revision]);
  function choose(id:string){if(pairing&&id!==primary){second(id);setPairing(false);}else{first(id);second('');setPairing(false);}}
  return <div className="yf-columns yf-native-explorer"><div className="yf-list" role="region" aria-label="Open Explorer windows">
    {windows.map(w=><button key={w.id} onClick={()=>choose(w.id)} aria-pressed={w.id===primary||w.id===partner} aria-label={(pairing?'Pair with ':'Preview window ')+w.title} className="yf-file">
      <span className="yf-thumb folder"><FolderOpen size={18}/></span><span className="yf-details"><b>{w.title}</b><small title={w.path}>{w.path}</small></span>{w.id===partner?<Columns2 size={14}/>:<ArrowUpRight size={14}/>}</button>)}
    {!windows.length&&<p className="yf-native-empty">{loading?'Looking for Explorer windows…':error||'Open a folder in File Explorer to see it here.'}</p>}
  </div><section className="yf-explorer" aria-label="Explorer workspace"><header><span><PanelsTopLeft size={15}/>{partner?'Side by side':'Window preview'}</span>
    {windows.length>1&&<button className="yf-add" onClick={()=>{if(partner)second('');else setPairing(!pairing);}}><Columns2 size={13}/>{partner?'Unpair':pairing?'Cancel':'Pair windows'}</button>}</header>
    <div className={'yf-panes'+(partner?' paired':'')}>{[primary,partner].filter(Boolean).map(id=>{const root=windows.find(w=>w.id===id);return root&&<FolderPane key={id} root={root} selected={selected} select={select} report={report} refresh={revision}/>;})}</div>
    <footer><small>{pairing?'Choose the second window.':selected?selected.name+' selected':windows.length?'Select a file to copy between folders.':''}</small></footer>
  </section></div>;
}
