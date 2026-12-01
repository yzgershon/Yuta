'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const APP_ORIGIN='https://yuta.local';
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2','.ico':'image/x-icon','.json':'application/json'};
// Preserve the original WebView host origin required by Darch's frame-ancestors.
// This serves bundled files only, without a listener, DNS lookup or certificate.
function appOriginHandler(directory,forward){
 const root=path.resolve(directory);
 return async request=>{
  const url=new URL(request.url);if(url.origin!==APP_ORIGIN)return forward(remoteRequest(request));
  if(!['GET','HEAD'].includes(request.method)||url.username||url.password)return new Response(null,{status:405});
  let relative;try{relative=decodeURIComponent(url.pathname);}catch{return new Response(null,{status:400});}
  if(relative.includes('\\')||relative.includes('\0'))return new Response(null,{status:400});
  const file=path.resolve(root,'.'+(relative==='/'?'/index.html':relative));
  const inside=path.relative(root,file);if(!inside||inside.startsWith('..')||path.isAbsolute(inside))return new Response(null,{status:403});
  const type=types[path.extname(file).toLowerCase()];if(!type)return new Response(null,{status:404});
  try{const bytes=await fs.readFile(file);return new Response(request.method==='HEAD'?null:bytes,{headers:{'Content-Type':type,'X-Content-Type-Options':'nosniff','Content-Security-Policy':"frame-ancestors 'none'",'Cache-Control':'no-cache'}});}catch{return new Response(null,{status:404});}
 };
}
function remoteRequest(request){
 // Electron's protocol Request omits Chromium's Origin and fetch metadata.
 // Restore only from its trusted initiator, never from the destination URL.
 if(['GET','HEAD'].includes(request.method)||!request.initiatorOrigin)return request;
 let origin;try{const u=new URL(request.initiatorOrigin);if(!['http:','https:'].includes(u.protocol)||u.origin!==request.initiatorOrigin)return request;origin=u.origin;}catch{return request;}
 const headers=new Headers(request.headers);headers.set('Origin',origin);headers.set('Sec-Fetch-Site',origin===new URL(request.url).origin?'same-origin':'cross-site');
 return new Request(request,{headers});
}
module.exports={APP_ORIGIN,appOriginHandler,remoteRequest};
