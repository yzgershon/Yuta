'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function prepareShelfFiles(existing,files){
 if(!Array.isArray(files)||files.length>100)throw new Error('Add up to 100 files at a time');
 const paths=new Set(existing.map(x=>x.path.toLowerCase())),added=[];
 for(const file of files){
  if(typeof file!=='string'||!path.isAbsolute(file)||file.length>32767)throw new Error('Only files on disk can be kept');
  const resolved=path.resolve(file),info=fs.statSync(resolved);
  if(!info.isFile())throw new Error('Folders cannot be kept yet. Choose files instead.');
  if(paths.has(resolved.toLowerCase()))continue;
  if(existing.length+added.length>=500)throw new Error('The pocket holds up to 500 files');
  added.push({id:crypto.randomUUID(),name:path.basename(resolved),path:resolved,size:info.size,kind:path.extname(resolved).slice(1)||'file'});
  paths.add(resolved.toLowerCase());
 }
 return added;
}
module.exports={prepareShelfFiles};
