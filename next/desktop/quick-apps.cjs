'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const key=p=>crypto.createHash('sha256').update(p.toLowerCase()).digest('hex').slice(0,24);
function website(p){try{const u=new URL(p);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}}
function valid(p){return typeof p==='string'&&path.isAbsolute(p)&&/\.(lnk|exe)$/i.test(p);}
class QuickApps{
 constructor({directory,app,shell,dialog,nativeImage,onUpdate=()=>{}}){this.app=app;this.nativeImage=nativeImage;this.shell=shell;this.dialog=dialog;this.onUpdate=onUpdate;this.file=path.join(directory,'quick-apps.json');this.entries=new Map();this.slots=Array(6).fill(null);this.icons=new Map();try{const saved=JSON.parse(fs.readFileSync(this.file,'utf8'));if(Array.isArray(saved))this.slots=Array.from({length:6},(_,i)=>saved[i]&&(valid(saved[i].path)||saved[i].kind==='folder'&&typeof saved[i].path==='string'&&path.isAbsolute(saved[i].path)||saved[i].kind==='website'&&website(saved[i].path))?{path:saved[i].path,kind:saved[i].kind||'app',name:String(saved[i].name||path.basename(saved[i].path)).slice(0,100),id:key(saved[i].path)}:null);}catch{}}
 async image(file) {
  if(this.icons.has(file))return this.icons.get(file);
  try {
   let source=file;
   if(/\.lnk$/i.test(file)&&this.shell.readShortcutLink) {
    try {
     const link=this.shell.readShortcutLink(file);
     const expand=p=>String(p||'').replace(/%([^%]+)%/g,(_,key)=>process.env[key]||'%'+key+'%');
     const icon=expand(link.icon),target=expand(link.target);
     source=[/\.(ico|exe)$/i.test(icon)?icon:null,target].find(p=>p&&fs.existsSync(p))||file;
    }catch{}
    // Shell namespace shortcuts may have no filesystem target. The .lnk icon
    // itself is usually the white page with an arrow; keep a named fallback.
    if(source===file&&/^control panel\.lnk$/i.test(path.basename(file))) {
     const panel=path.join(process.env.SystemRoot||'C:\\Windows','System32','control.exe');
     if(fs.existsSync(panel))source=panel;
    }
   }
   let image;
   // Windows returns a generic file glyph for some .ico paths (notably PWAs).
   if(this.nativeImage&&/\.ico$/i.test(source)&&!source.startsWith('\\\\')) {
    try {
     if(fs.statSync(source).size<=4*1024*1024) {
      const ico=this.nativeImage.createFromPath(source);
      if(!ico.isEmpty())image=ico.getSize().width>64?ico.resize({width:64,quality:'best'}):ico;
     }
    }catch{}
   }
   image??=await this.app.getFileIcon(source,{size:'normal'});
   const icon=image.isEmpty?.()?null:image.toDataURL();
   this.icons.set(file,icon);
   if(this.icons.size>300)this.icons.delete(this.icons.keys().next().value);
   return icon;
  }catch{return null;}
 }
 async publish(){const slots=await Promise.all(this.slots.map(async x=>x?{id:x.id,name:x.name,kind:x.kind||'app',icon:x.kind==='website'?null:await this.image(x.path),available:x.kind==='website'||fs.existsSync(x.path)}:null));this.onUpdate(slots);return slots;}
 save(){fs.mkdirSync(path.dirname(this.file),{recursive:true});fs.writeFileSync(this.file+'.tmp',JSON.stringify(this.slots));fs.renameSync(this.file+'.tmp',this.file);}
 scan(){if(this.entries.size&&Date.now()-(this.scanAt||0)<60000)return;this.scanAt=Date.now();this.entries.clear();const roots=[path.join(process.env.APPDATA||'','Microsoft/Windows/Start Menu/Programs'),path.join(process.env.PROGRAMDATA||'','Microsoft/Windows/Start Menu/Programs')];const visit=(dir,depth)=>{if(depth>5||this.entries.size>=1500)return;let entries;try{entries=fs.readdirSync(dir,{withFileTypes:true});}catch{return;}for(const e of entries){const p=path.join(dir,e.name);if(e.isDirectory())visit(p,depth+1);else if(e.isFile()&&/\.lnk$/i.test(e.name)&&!/uninstall/i.test(e.name)){const id=key(p);this.entries.set(id,{id,path:p,name:e.name.replace(/\.lnk$/i,'')});}}};for(const root of roots)visit(root,0);}
 async list(query=''){this.scan();const q=String(query).toLowerCase().slice(0,100);return Promise.all([...this.entries.values()].filter(x=>x.name.toLowerCase().includes(q)).sort((a,b)=>a.name.localeCompare(b.name)).slice(0,40).map(async x=>({id:x.id,name:x.name,icon:await this.image(x.path)})));}
 slot(index){if(!Number.isInteger(index)||index<0||index>=6)throw new Error('Choose one of the six app slots');return index;}
 async assign(index,id){this.slot(index);const entry=this.entries.get(id);if(!entry)throw new Error('Refresh the app list and choose an app');this.slots[index]=entry;this.save();return this.publish();}
 async browse(index){this.slot(index);const picked=await this.dialog.showOpenDialog({title:'Choose an app or shortcut',properties:['openFile'],filters:[{name:'Applications and shortcuts',extensions:['exe','lnk']}]});if(picked.canceled)return;const p=picked.filePaths[0];if(!valid(p)||!fs.statSync(p).isFile())throw new Error('Choose an app or shortcut');this.slots[index]={id:key(p),path:p,name:path.basename(p).replace(/\.(exe|lnk)$/i,'')};this.save();return this.publish();}
 async folder(index){this.slot(index);const picked=await this.dialog.showOpenDialog({title:'Choose a folder',properties:['openDirectory']});if(picked.canceled)return;const p=picked.filePaths[0];if(!path.isAbsolute(p)||!fs.statSync(p).isDirectory())throw new Error('Choose a folder');this.slots[index]={id:key(p),kind:'folder',path:p,name:path.basename(p)||p};this.save();return this.publish();}
 async website(index,url){this.slot(index);if(typeof url!=='string'||url.length>2048)throw new Error('Enter a website address');const p=website(url);if(!p)throw new Error('Enter an http or https address without a password');this.slots[index]={id:key(p),kind:'website',path:p,name:new URL(p).hostname};this.save();return this.publish();}
 async remove(index){this.slot(index);this.slots[index]=null;this.save();return this.publish();}
 async open(index){this.slot(index);const entry=this.slots[index];if(entry?.kind==='website'){const url=website(entry.path);if(!url)throw new Error('This website address is invalid');await this.shell.openExternal(url);return;}if(!entry||!fs.existsSync(entry.path))throw new Error('This app was moved or removed. Choose it again.');const error=await this.shell.openPath(entry.path);if(error)throw new Error(error);}
}
module.exports={QuickApps};
