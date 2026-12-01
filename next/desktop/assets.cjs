'use strict';
const {randomUUID}=require('node:crypto');
// Opaque, in-memory image URLs keep thumbnails/artwork out of every state IPC.
// Original clipboard images stay in the separately encrypted file store.
class ImageAssets {
 constructor(){this.entries=new Map();this.keys=new Map();this.bytes=0;}
 add(key,value){
  if(typeof value!=='string'||!value.startsWith('data:image/'))return value;
  const old=this.keys.get(key);if(old?.source===value)return old.url;
  const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(value);if(!match)return null;
  const data=Buffer.from(match[2],'base64');if(data.length>8e6)return null;
  const id=randomUUID(),url=`yuta-asset://image/${id}`,entry={id,key,url,type:match[1],data,source:value};
  this.entries.set(id,entry);this.keys.set(key,entry);this.bytes+=data.length;
  while(this.entries.size>128||this.bytes>24e6){const first=[...this.entries.values()].find(e=>!e.key.startsWith('clip:'));if(!first)break;this.remove(first);}
  return url;
 }
 remove(entry){this.entries.delete(entry.id);this.bytes-=entry.data.length;if(this.keys.get(entry.key)===entry)this.keys.delete(entry.key);}
 retainClips(ids){const keep=new Set(ids.map(id=>'clip:'+id));for(const entry of this.entries.values())if(entry.key.startsWith('clip:')&&!keep.has(entry.key))this.remove(entry);}
 get(url){try{const u=new URL(url);if(u.protocol!=='yuta-asset:'||u.hostname!=='image'||u.search||u.hash||u.username||u.password)return null;return this.entries.get(u.pathname.slice(1))||null;}catch{return null;}}
 persist(value){return this.get(value)?.source||value;}
 handle(request){
  const origin=request.initiatorOrigin||request.headers.get('Origin');if(origin&&origin!=='null'&&origin!=='file://'&&origin!=='https://yuta.local'&&origin!=='http://127.0.0.1:5194')return new Response(null,{status:403});
  const entry=this.get(request.url);if(!entry)return new Response(null,{status:404});
  return new Response(entry.data,{headers:{'Content-Type':entry.type,'Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Origin':origin||'null','X-Content-Type-Options':'nosniff'}});
 }
}
module.exports={ImageAssets};
