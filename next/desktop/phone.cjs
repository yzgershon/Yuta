'use strict';
const http=require('node:http'),fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {pipeline}=require('node:stream/promises');const {Transform}=require('node:stream');const QR=require('qrcode');
const secret=()=>crypto.randomBytes(24).toString('base64url');
function safeName(value){let name=path.win32.basename(String(value||'file')).replace(/[\x00-\x1f<>:"/\\|?*]/g,'_').replace(/[. ]+$/g,'').slice(0,180);if(!name||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name))name='file_'+name;return name;}
function localAddresses(interfaces=os.networkInterfaces()){
 // Wi-Fi and Ethernet can both be valid. Put likely phone-reachable adapters
 // first for the QR while keeping other addresses available for manual pairing.
 const candidates=[];
 for(const [name,records] of Object.entries(interfaces)){
  const virtual=/tailscale|wireguard|virtual|vethernet|hyper-v|vpn|loopback|tunnel|docker|wsl|vmware|zerotier|tap-windows/i.test(name);
  const wifi=/wi[\s-]?fi|wireless|wlan/i.test(name);
  for(const record of records||[]){
   if(record.internal||record.family!=='IPv4')continue;
   const priority=/^169\.254\./.test(record.address)?4:virtual?3:wifi?0:/ethernet|^en\d|^eth\d/i.test(name)?1:2;
   candidates.push({address:record.address,priority});
  }
 }
 return [...new Set(candidates.sort((a,b)=>a.priority-b.priority).map(item=>item.address))];
}
class PhoneLink{
 constructor(directory,onState,onReceived=()=>{},{host='0.0.0.0',advertise,now=Date.now,maxBytes=2*1024**3}={}){
  this.directory=directory;this.onState=onState;this.onReceived=onReceived;this.host=host;this.advertise=advertise;this.now=now;this.maxBytes=maxBytes;
  this.lifecycle=Promise.resolve();
  this.pending=new Map();this.devices=new Map();this.transfers=new Map();this.offered=new Map();this.downloads=new Map();this.state={enabled:false,urls:[],qr:'',pending:[],devices:[],transfers:[],error:''};
 }
 publish(){this.state.pending=[...this.pending.values()].filter(p=>p.status==='pending').map(({id,name,address,code})=>({id,name,address,code}));this.state.devices=[...this.devices.values()].map(({id,name,lastSeen})=>({id,name,lastSeen}));this.state.transfers=[...this.transfers.values()].map(({id,name,size,bytes,status,direction,error})=>({id,name,size,bytes,status,direction,error})).slice(-30);this.onState(structuredClone(this.state));}
 schedule(operation){
  const result=this.lifecycle.then(operation);
  this.lifecycle=result.catch(()=>{});
  return result;
 }
 start(){
  return this.schedule(async()=>{
   try{return await this.listen();}
   catch(error){await this.shutdown();throw error;}
  });
 }
 async listen(){
  if(this.server)return this.state;this.pairSecret=secret();await fsp.mkdir(this.directory,{recursive:true});
  this.server=http.createServer((req,res)=>{void this.handle(req,res).catch(e=>{if(!res.headersSent)this.json(res,e.status||400,{error:e.message});else res.destroy();});});
  this.server.requestTimeout=15*60000;this.server.headersTimeout=15000;this.server.maxConnections=16;
  await new Promise((resolve,reject)=>{this.server.once('error',reject);this.server.listen(0,this.host,resolve);});
  const port=this.server.address().port;this.state.enabled=true;const addresses=this.advertise||localAddresses();this.state.urls=addresses.map(address=>`http://${address}:${port}/#${this.pairSecret}`);this.allowedHosts=new Set([...addresses,'127.0.0.1','localhost'].map(x=>`${x}:${port}`));
  this.state.qr=this.state.urls.length?await QR.toDataURL(this.state.urls[0],{width:300,margin:2,errorCorrectionLevel:'M'}):'';this.state.error=this.state.urls.length?'':'Connect to Wi-Fi to share with a phone.';
  this.timer=setInterval(()=>this.expire(),30000);this.timer.unref();this.publish();return this.state;
 }
 json(res,status,data){if(res.writableEnded)return;res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(data));}
 async body(req){let text='';for await(const chunk of req){text+=chunk;if(text.length>4096)throw new Error('Request too large');}return JSON.parse(text||'{}');}
 auth(req){const token=(req.headers.authorization||'').replace(/^Bearer /,'');const d=this.devices.get(token);if(!d){const e=new Error('Pair this phone first.');e.status=401;throw e;}d.lastSeen=this.now();return d;}
 async handle(req,res){
  if(!this.allowedHosts?.has(req.headers.host)){this.json(res,403,{error:'Invalid host'});return;}
  if(req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`){this.json(res,403,{error:'Origin not allowed'});return;}
  res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');const url=new URL(req.url,`http://${req.headers.host}`);
  if(req.method==='GET'&&url.pathname==='/'){res.setHeader('content-type','text/html; charset=utf-8');res.setHeader('content-security-policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");res.end(await fsp.readFile(path.join(__dirname,'phone/index.html')));return;}
  if(req.method==='GET'&&['/app.js','/style.css'].includes(url.pathname)){res.setHeader('content-type',url.pathname.endsWith('js')?'application/javascript':'text/css');res.end(await fsp.readFile(path.join(__dirname,'phone',url.pathname.slice(1))));return;}
  if(req.method==='POST'&&url.pathname==='/pair'){
   const body=await this.body(req);if(body.secret!==this.pairSecret){this.json(res,403,{error:'Scan the current code in Notch.'});return;}
   if(this.pending.size>=8){this.json(res,429,{error:'Too many pairing attempts. Try again shortly.'});return;}
   const id=crypto.randomUUID(),poll=secret(),code=crypto.randomInt(100000,1000000).toString();
   this.pending.set(poll,{id,poll,name:String(body.name||'Android phone').slice(0,60),address:req.socket.remoteAddress,code,status:'pending',createdAt:this.now()});this.publish();this.json(res,200,{poll,code});return;
  }
  if(req.method==='POST'&&url.pathname==='/pair/status'){
   const body=await this.body(req),p=this.pending.get(body.poll);if(!p){this.json(res,404,{error:'Pairing expired. Scan the code again.'});return;}
   this.json(res,200,{status:p.status,token:p.status==='approved'?p.token:undefined});return;
  }
  if(req.method==='GET'&&url.pathname==='/download'){
   const ticket=this.downloads.get(url.searchParams.get('ticket'));if(!ticket||ticket.expires<this.now()||!this.devices.has(ticket.device)){this.json(res,403,{error:'Download link expired.'});return;}
   this.downloads.delete(url.searchParams.get('ticket'));const item=this.offered.get(ticket.file);if(!item){this.json(res,404,{error:'This file is no longer shared.'});return;}
   const stats=await fsp.stat(item.path);const transfer=this.beginTransfer(item.name,stats.size,'send');transfer.device=ticket.device;res.setHeader('content-type','application/octet-stream');res.setHeader('content-disposition',`attachment; filename*=UTF-8''${encodeURIComponent(item.name)}`);res.setHeader('content-length',stats.size);
   try{await pipeline(fs.createReadStream(item.path),this.progress(transfer),res,{signal:transfer.abort.signal});transfer.status='complete';}catch(e){transfer.status=transfer.abort.signal.aborted?'cancelled':'error';transfer.error=e.message;}this.publish();return;
  }
  const device=this.auth(req);
  if(req.method==='GET'&&url.pathname==='/files'){this.json(res,200,{files:[...this.offered.values()].map(({id,name,size})=>({id,name,size})),maxBytes:this.maxBytes});return;}
  if(req.method==='POST'&&url.pathname==='/download'){
   const body=await this.body(req);if(!this.offered.has(body.id))throw new Error('File no longer available');const ticket=secret();this.downloads.set(ticket,{device:device.token,file:body.id,expires:this.now()+60000});this.json(res,200,{url:'/download?ticket='+ticket});return;
  }
  if(req.method==='POST'&&url.pathname==='/upload'){
   const size=Number(req.headers['content-length']);if(!Number.isSafeInteger(size)||size<0||size>this.maxBytes){this.json(res,413,{error:'File exceeds the transfer limit.'});return;}
   if([...this.transfers.values()].filter(x=>x.status==='active').length>=3){this.json(res,429,{error:'Wait for the current transfers.'});return;}
   const name=safeName(url.searchParams.get('name'));const transfer=this.beginTransfer(name,size,'receive');transfer.device=device.token;const temporary=path.join(this.directory,`.${transfer.id}.part`);transfer.temporary=temporary;
   try{
    await pipeline(req,this.progress(transfer),fs.createWriteStream(temporary,{flags:'wx'}),{signal:transfer.abort.signal});
    if(transfer.bytes!==size)throw new Error('Transfer ended before the whole file arrived.');
    let destination=path.join(this.directory,name);for(let i=1;fs.existsSync(destination);i++)destination=path.join(this.directory,`${path.parse(name).name} (${i})${path.extname(name)}`);
    // Link atomically refuses to overwrite a concurrent transfer's destination.
    for(let i=0;;i++){try{await fsp.link(temporary,destination);break;}catch(e){if(e.code!=='EEXIST')throw e;destination=path.join(this.directory,`${path.parse(name).name} (${crypto.randomBytes(3).toString('hex')})${path.extname(name)}`);}}
    await fsp.unlink(temporary);transfer.status='complete';transfer.path=destination;await this.onReceived(destination);this.json(res,200,{name:path.basename(destination)});
   }catch(e){transfer.status=transfer.abort.signal.aborted?'cancelled':'error';transfer.error=e.message;await fsp.rm(temporary,{force:true});if(!res.destroyed)this.json(res,400,{error:'Transfer did not finish. No partial file was kept.'});}
   this.publish();return;
  }
  if(req.method==='POST'&&url.pathname==='/disconnect'){this.devices.delete(device.token);this.publish();this.json(res,200,{ok:true});return;}
  this.json(res,404,{error:'Not found'});
 }
 beginTransfer(name,size,direction){for(const [id,t]of this.transfers)if(this.transfers.size>=30&&t.status!=='active')this.transfers.delete(id);const t={id:crypto.randomUUID(),name,size,bytes:0,status:'active',direction,abort:new AbortController()};this.transfers.set(t.id,t);this.publish();return t;}
 progress(transfer){let last=0;const host=this;return new Transform({transform(chunk,encoding,callback){transfer.bytes+=chunk.length;if(transfer.bytes>host.maxBytes||transfer.bytes>transfer.size){callback(new Error('Transfer exceeds declared size'));return;}if(host.now()-last>150){host.publish();last=host.now();}callback(null,chunk);}});}
 approve(id,allow){const p=[...this.pending.values()].find(x=>x.id===id);if(!p||p.status!=='pending'||this.now()-p.createdAt>120000)throw new Error('Pairing request expired');p.status=allow?'approved':'denied';if(allow){const token=secret();p.token=token;this.devices.set(token,{id:crypto.randomUUID(),token,name:p.name,lastSeen:this.now()});}this.publish();}
 offer(files){
  const offered=new Map();
  for(const file of files){
   if(!path.isAbsolute(file.path))throw new Error('Invalid file');
   const stat=fs.statSync(file.path);
   if(stat.isFile())offered.set(file.id,{id:file.id,path:file.path,name:safeName(file.name),size:stat.size});
  }
  this.offered=offered;
  this.publish();
 }
 revoke(id){for(const[token,d]of this.devices)if(!id||d.id===id){this.devices.delete(token);for(const t of this.transfers.values())if(t.device===token&&t.status==='active')t.abort.abort();}this.publish();}
 cancel(id){const t=this.transfers.get(id);if(t?.status==='active')t.abort.abort();}
 expire(){for(const[k,p]of this.pending)if(this.now()-p.createdAt>120000)this.pending.delete(k);for(const[k,d]of this.devices)if(this.now()-d.lastSeen>30*60000)this.devices.delete(k);for(const[k,t]of this.downloads)if(t.expires<this.now())this.downloads.delete(k);this.publish();}
 stop(){return this.schedule(()=>this.shutdown());}
 async shutdown(){clearInterval(this.timer);for(const t of this.transfers.values())if(t.status==='active')t.abort.abort();this.devices.clear();this.pending.clear();this.downloads.clear();this.offered.clear();if(this.server){this.server.closeAllConnections();await new Promise(r=>this.server.close(r));this.server=null;}this.state.enabled=false;this.state.urls=[];this.state.qr='';this.publish();}
}
module.exports={PhoneLink,safeName,localAddresses};
