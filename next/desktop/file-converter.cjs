'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const extensions={PDF:'pdf',PNG:'png',JPEG:'jpg',WebP:'webp'};
const mimes={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',txt:'text/plain',md:'text/markdown',csv:'text/csv'};
function resolveItem(state,reference,workspace){
  if(typeof reference!=='string')return null;
  const prefix=reference.indexOf(':'),source=reference.slice(0,prefix),id=reference.slice(prefix+1);
  if(source==='saved')return state.shelf.find(f=>f.id===id);
  if(source==='download'&&state.downloads?.enabled)return state.downloads.items.find(f=>f.id===id&&f.status==='complete');
  return workspace?.resolve(reference)||null;
}
async function loadFile(state,id,workspace){
  const item=resolveItem(state,id,workspace);
  const type=item&&mimes[path.extname(item.name).slice(1).toLowerCase()];
  if(!item||!type)throw Error('This file is unavailable for conversion.');
  const handle=await fs.open(item.path,'r');
  try{
    const stat=await handle.stat(),limit=type.startsWith('text/')?128*1024:32*1024*1024;
    if(!stat.isFile()||stat.size>limit)throw Error(type.startsWith('text/')?'Text conversion supports up to 128 KB.':'Choose an image smaller than 32 MB.');
    const bytes=Buffer.alloc(stat.size);
    let pos=0;
    while(pos<bytes.length){const {bytesRead}=await handle.read(bytes,pos,bytes.length-pos,pos);if(!bytesRead)break;pos+=bytesRead;}
    return {name:item.name,type,bytes:bytes.subarray(0,pos)};
  } finally{await handle.close();}
}
function validOutput(buf,format){
  if(format==='PDF')return buf.subarray(0,5).toString()==='%PDF-';
  if(format==='JPEG')return buf[0]===255&&buf[1]===216&&buf[2]===255;
  if(format==='PNG')return buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  return format==='WebP'&&buf.subarray(0,4).toString()==='RIFF'&&buf.subarray(8,12).toString()==='WEBP';
}
async function saveOutput({meta,data,state,directory,showSaveDialog,workspace}){
  if(!meta||!Object.hasOwn(extensions,meta.format)||typeof meta.name!=='string'||!(data instanceof Uint8Array)||data.byteLength>128*1024*1024)throw Error('Invalid converted file.');
  const bytes=Buffer.from(data.buffer,data.byteOffset,data.byteLength);
  if(!validOutput(bytes,meta.format))throw Error('The converted file is incomplete.');
  const original=resolveItem(state,meta.id,workspace),name=path.basename(original?.name||meta.name).replace(/[<>:"/\\|?*\x00-\x1F]/g,'').slice(0,130);
  const ext=extensions[meta.format],stem=path.parse(name).name||'Converted file',same=path.extname(name).toLowerCase()==='.'+ext;
  const choice=await showSaveDialog({title:'Save converted file',defaultPath:path.join(directory,stem+(same?' converted':'')+'.'+ext),filters:[{name:meta.format,extensions:[ext]}]});
  if(choice.canceled||!choice.filePath)return {saved:false};
  if(path.extname(choice.filePath).toLowerCase()!=='.'+ext)throw Error('Choose a file name ending in .'+ext+'.');
  if(original&&path.resolve(choice.filePath).toLowerCase()===path.resolve(original.path).toLowerCase())throw Error('Choose a new name to keep the original.');
  const temporary=path.join(path.dirname(choice.filePath),'.yuta-'+randomUUID()+'.tmp');
  try{await fs.writeFile(temporary,bytes,{flag:'wx'});await fs.rename(temporary,choice.filePath);}
  finally{await fs.rm(temporary,{force:true}).catch(()=>{});}
  return {saved:true,name:path.basename(choice.filePath)};
}
function registerFileConverter({ipcMain,trusted,store,app,appDialogs,workspace}){
  ipcMain.handle('notch:read-conversion',async(event,id)=>{
    if(!trusted(event))throw Error('Unknown window');
    return loadFile(store.data,id,workspace);
  });
  ipcMain.handle('notch:save-conversion',async(event,meta,data)=>{
    if(!trusted(event))throw Error('Unknown window');
    return saveOutput({meta,data,workspace,state:store.data,directory:app.getPath('downloads'),showSaveDialog:appDialogs.showSaveDialog});
  });
}
module.exports={registerFileConverter,loadFile,saveOutput,validOutput};
