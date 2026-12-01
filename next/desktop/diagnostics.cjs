'use strict';
const fs=require('node:fs'),path=require('node:path');
function diagnostics(directory){const folder=path.join(directory,'diagnostics');fs.mkdirSync(folder,{recursive:true});const file=path.join(folder,'runtime.jsonl');return(type,data={})=>{try{if(fs.existsSync(file)&&fs.statSync(file).size>1e6){fs.rmSync(file+'.previous',{force:true});fs.renameSync(file,file+'.previous');}fs.appendFileSync(file,JSON.stringify({at:new Date().toISOString(),type,...data})+'\n');}catch{}};}
module.exports={diagnostics};
