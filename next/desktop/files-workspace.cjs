'use strict';
const fs=require('node:fs/promises');
const {constants}=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');

const photoPattern=/\.(?:jpe?g|png|webp|heic|heif|avif|gif|bmp|tiff?)$/i;
const temporary=/\.(?:crdownload|part|download|tmp)$/i;
const key=(kind,value)=>kind+':'+createHash('sha256').update(path.resolve(value).toLowerCase()).digest('hex').slice(0,28);
const modified=(a,b)=>b.modified-a.modified||a.name.localeCompare(b.name);
function publicItem(item){return {id:item.id,name:item.name,size:item.size,modified:item.modified,folder:item.folder||false,photo:photoPattern.test(item.name),location:path.dirname(item.path)};}

async function collect(directory,{photos=false}={}){
  const found=[],todo=[{directory,depth:0}],seen=new Set();
  let folders=0,scanned=0;
  while(todo.length&&folders++<50&&scanned<4000){
    const current=todo.shift(),resolved=path.resolve(current.directory);
    if(seen.has(resolved.toLowerCase()))continue;seen.add(resolved.toLowerCase());
    let entries;
    try{entries=await fs.opendir(resolved);}catch(error){if(current.depth===0&&error.code!=='ENOENT')throw error;continue;}
    const bucket=[];
    for await(const entry of entries){
      if(++scanned>4000)break;
      const file=path.join(resolved,entry.name);
      if(entry.isDirectory()&&photos&&current.depth<3){if(todo.length<50)todo.push({directory:file,depth:current.depth+1});continue;}
      if(!entry.isFile()||temporary.test(entry.name)||/^desktop\.ini$/i.test(entry.name)||photos&&!photoPattern.test(entry.name))continue;
      bucket.push(file);
    }
    for(let i=0;i<bucket.length;i+=16){
      const rows=await Promise.all(bucket.slice(i,i+16).map(async file=>{
        try{const stat=await fs.stat(file);return {path:file,name:path.basename(file),modified:stat.mtimeMs,size:stat.size};}catch{return null;}
      }));
      found.push(...rows.filter(Boolean));
    }
  }
  return found.sort(modified).slice(0,48);
}
class FilesWorkspace{
  constructor({pictures,downloads,store,native,thumbnail,choosePhotos,shell}){
    Object.assign(this,{pictures,downloads,store,native,thumbnail,choosePhotos,shell});
    this.photos=new Map();this.recent=new Map();this.imported=new Map();this.windows=new Map();this.branches=new Map();this.entries=new Map();this.thumbs=new Map();
  }
  resolve(id){
    if(typeof id!=='string')return null;
    if(id.startsWith('saved:'))return this.store.data.shelf.find(item=>item.id===id.slice(6))||null;
    if(id.startsWith('download:'))return this.store.data.downloads?.enabled?this.store.data.downloads.items.find(item=>item.id===id.slice(9)&&item.status==='complete')||null:null;
    return this.photos.get(id)||this.recent.get(id)||this.entries.get(id)||null;
  }
  async recentFiles(photos){
    const kind=photos?'photo':'recent';
    const directory=photos?this.pictures:this.downloads;
    const rows=await collect(typeof directory==='function'?directory():directory,{photos});
    const byPath=new Map(rows.map(row=>[row.path.toLowerCase(),row]));
    if(photos)for(const file of this.imported.values()){try{const s=await fs.stat(file.path);if(s.isFile())byPath.set(file.path.toLowerCase(),{...file,size:s.size,modified:s.mtimeMs});}catch{/* Moved or removed since import. */}}
    const sorted=[...byPath.values()].sort(modified);
    const map=new Map(sorted.map(row=>{const item={...row,id:key(kind,row.path)};return[item.id,item];}));
    if(photos)this.photos=map;else this.recent=map;
    return [...map.values()].map(publicItem);
  }
  async addPhotos(){
    const picked=await this.choosePhotos();
    if(picked.canceled)return [];
    const added=[];
    for(const file of picked.filePaths){
      if(!photoPattern.test(file))continue;
      try{const stat=await fs.stat(file);if(stat.isFile()){const item={path:file,name:path.basename(file),size:stat.size,modified:stat.mtimeMs};const id=key('photo',file);this.imported.set(id,item);this.photos.set(id,{...item,id});added.push(id);}}catch{}
    }
    while(this.imported.size>64)this.imported.delete(this.imported.keys().next().value);
    return added;
  }
  async picture(id){
    const item=this.resolve(id);
    if(!item||!photoPattern.test(item.name))return null;
    const stamp=(await fs.stat(item.path)).mtimeMs;
    const cacheKey=item.path+':'+stamp;if(this.thumbs.has(cacheKey))return this.thumbs.get(cacheKey);
    const pic=await this.thumbnail(item.path);
    if(!pic)return null;
    this.thumbs.set(cacheKey,pic);if(this.thumbs.size>80)this.thumbs.delete(this.thumbs.keys().next().value);
    return pic;
  }
  async openWindows(){
    const snapshot=await this.native('explorer.windows',{});
    if(!Array.isArray(snapshot))throw Error('Explorer did not return its windows.');
    const next=new Map();
    for(const row of snapshot){
      if(!row||typeof row.path!=='string'||!path.isAbsolute(row.path)||!/^\d+$/.test(String(row.handle)))continue;
      const id='win:'+String(row.handle)+':'+key('dir',row.path).slice(4);
      next.set(id,{id,path:row.path,title:row.title||path.basename(row.path)||row.path,handle:String(row.handle),root:id});
    }
    this.windows=next;
    for(const [id,dir] of this.branches)if(!next.has(dir.root))this.branches.delete(id);
    for(const [id,item] of this.entries)if(!next.has(item.root))this.entries.delete(id);
    return [...next.values()].map(({id,title,path})=>({id,title,path}));
  }
  directory(id){const dir=this.windows.get(id)||this.branches.get(id);if(!dir||!this.windows.has(dir.root))throw Error('Refresh Explorer and select an open folder.');return dir;}
  async browse(id){
    const dir=this.directory(id),result=[];
    const entries=await fs.opendir(dir.path);
    for await(const e of entries){
      if(result.length>=180)break;
      if((!e.isFile()&&!e.isDirectory())||/^desktop\.ini$/i.test(e.name))continue;
      const file=path.join(dir.path,e.name),folder=e.isDirectory(),entryId=key(folder?'dir':'entry',file)+'@'+dir.root;
      const item={id:entryId,path:file,name:e.name,title:e.name,root:dir.root,parent:id,folder,size:0,modified:0};
      const cache=folder?this.branches:this.entries;cache.delete(entryId);cache.set(entryId,item);
      if(cache.size>2048)cache.delete(cache.keys().next().value);
      result.push(publicItem(item));
    }
    result.sort((a,b)=>Number(b.folder)-Number(a.folder)||a.name.localeCompare(b.name,undefined,{numeric:true}));
    return {id,title:dir.title,path:dir.path,parent:dir.parent||null,items:result};
  }
  async copy(from,to){
    await this.openWindows();
    const item=this.resolve(from),directory=this.directory(to);
    if(!item||item.folder)throw Error('Select a file to copy.');
    if(!(await fs.stat(item.path)).isFile())throw Error('That file is no longer available.');
    const dest=path.join(directory.path,path.basename(item.name));
    try{await fs.copyFile(item.path,dest,constants.COPYFILE_EXCL);}catch(e){if(e.code==='EEXIST')throw Error('A file with that name is already here.');throw e;}
    return {name:item.name,folder:directory.title};
  }
  async activate(id){
    const directory=this.windows.get(id);
    if(directory){await this.native('explorer.focus',{handle:directory.handle,path:directory.path});return;}
    const item=this.resolve(id)||this.branches.get(id);
    if(!item)throw Error('This file or folder is no longer available.');
    const error=await this.shell.openPath(item.path);if(error)throw Error(error);
  }
  async action(name,args,event){
    switch(name){
      case 'photos':return this.recentFiles(true);
      case 'recent':return this.recentFiles(false);
      case 'addPhotos':return this.addPhotos();
      case 'windows':return this.openWindows();
      case 'browse':return this.browse(args.id);
      case 'copy':return this.copy(args.from,args.to);
      case 'open':return this.activate(args.id);
      case 'thumbnail':return this.picture(args.id);
      case 'reveal':{const item=this.resolve(args.id);if(!item)throw Error('File is no longer available.');this.shell.showItemInFolder(item.path);return;}
      default:throw Error('Unknown Files action.');
    }
  }
}
function registerFilesWorkspace({ipcMain,trusted,store,app,appDialogs,native,nativeImage,shell}){
  const workspace=new FilesWorkspace({pictures:()=>app.getPath('pictures'),downloads:()=>app.getPath('downloads'),store,native,shell,choosePhotos:()=>appDialogs.showOpenDialog({title:'Add photos',properties:['openFile','multiSelections'],filters:[{name:'Photos',extensions:['jpg','jpeg','png','webp','heic','heif','avif','gif','bmp','tif','tiff']}]}),
    thumbnail:async file=>{try{const img=await nativeImage.createThumbnailFromPath(file,{width:80,height:80});return img.isEmpty()?null:'data:image/png;base64,'+img.toPNG().toString('base64');}catch{return null;}}});
  ipcMain.handle('notch:files',async(event,name,args={})=>{if(!trusted(event))throw Error('Unknown window');return workspace.action(name,args,event);});return workspace;
}
module.exports={FilesWorkspace,registerFilesWorkspace};
