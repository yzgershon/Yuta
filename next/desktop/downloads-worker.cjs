'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');const {parentPort,workerData}=require('node:worker_threads');const {DatabaseSync}=require('node:sqlite');
const CHROME_EPOCH=11644473600000;const partial=/\.(crdownload|part|download)$/i;
const idFor=s=>crypto.createHash('sha256').update(s.toLowerCase()).digest('hex').slice(0,24);
function profiles(roots){const files=[];for(const root of roots){if(!fs.existsSync(root.path))continue;for(const name of ['',...fs.readdirSync(root.path,{withFileTypes:true}).filter(x=>x.isDirectory()&&/^(Default|Profile \d+|User Data)$/.test(x.name)).map(x=>x.name)]){const p=path.join(root.path,name,'History');if(fs.existsSync(p))files.push({file:p,source:root.name});}}return files.slice(0,30);}
function browserRows(file,source,now=Date.now()){
 let db;try{db=new DatabaseSync(file,{readOnly:true,timeout:30});const columns=new Set(db.prepare('PRAGMA table_info(downloads)').all().map(x=>x.name));if(!['target_path','current_path','received_bytes','total_bytes','state','start_time'].every(k=>columns.has(k)))return[];
 const optional=columns.has('paused')?',paused':'';const statement=db.prepare('SELECT target_path,current_path,received_bytes,total_bytes,state,start_time'+optional+' FROM downloads ORDER BY start_time DESC LIMIT 40');statement.setReadBigInts(true);const rows=statement.all();
 return rows.flatMap(r=>{const file=String(r.target_path||r.current_path),current=String(r.current_path||file);if(!path.isAbsolute(file))return[];const started=Math.floor(Number(r.start_time)/1000)-CHROME_EPOCH;if(started<now-30*86400000)return[];let status=['active','complete','cancelled','interrupted'][Number(r.state)]||'interrupted';const actual=fs.existsSync(current)?current:fs.existsSync(file)?file:null;let size=Number(r.received_bytes)||0,modified=started;if(actual)try{const s=fs.statSync(actual);size=s.size;modified=s.mtimeMs;}catch{}
 if(status==='active'&&(!actual||modified<now-86400000))return[];if(status==='active'&&(r.paused||modified<now-300000))status=r.paused?'paused':'stalled';
 return[{id:idFor(file),path:file,currentPath:current,name:path.basename(file),source,status,received:size,total:Math.max(size,Number(r.total_bytes)||0),startedAt:started,modifiedAt:modified}];});
 }catch{return [];}finally{db?.close();}
}
function scan({directory,roots},previous=new Map(),now=Date.now()){
 const result=new Map();for(const p of profiles(roots))for(const r of browserRows(p.file,p.source,now))result.set(r.id,r);
 if(fs.existsSync(directory))for(const item of fs.readdirSync(directory,{withFileTypes:true})){if(!item.isFile()||!partial.test(item.name))continue;const currentPath=path.join(directory,item.name),target=currentPath.replace(partial,''),id=idFor(target);if(result.has(id))continue;try{const stat=fs.statSync(currentPath);if(now-stat.mtimeMs>86400000)continue;result.set(id,{id,path:target,currentPath,name:path.basename(target),source:'Downloads',status:now-stat.mtimeMs>300000?'stalled':'active',received:stat.size,total:0,startedAt:stat.birthtimeMs,modifiedAt:stat.mtimeMs});}catch{}}
 for(const [id,old]of previous){if(result.has(id)||!['active','paused','stalled'].includes(old.status))continue;const exists=fs.existsSync(old.path);result.set(id,{...old,status:exists?'complete':'cancelled',modifiedAt:now,received:exists?fs.statSync(old.path).size:old.received});}
 return [...result.values()].sort((a,b)=>b.startedAt-a.startedAt).slice(0,60);
}
if(parentPort){let previous=new Map();parentPort.on('message',msg=>{if(msg!=='poll')return;try{const items=scan(workerData,previous);previous=new Map(items.map(x=>[x.id,x]));parentPort.postMessage({items});}catch(e){parentPort.postMessage({error:e.message});}});}
module.exports={scan,browserRows,profiles,idFor};
