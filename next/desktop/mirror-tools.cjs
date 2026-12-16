'use strict';
// Official publisher kits, pinned to a reviewed release. They are downloaded on
// explicit setup only, never redistributed in Yuta or installed globally.
// https://github.com/Genymobile/scrcpy/releases/tag/v5.0.1
// https://github.com/Genymobile/scrcpy/blob/v5.0.1/doc/windows.md
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),crypto=require('node:crypto'),https=require('node:https'),zlib=require('node:zlib');
const {pipeline}=require('node:stream/promises'),{Transform}=require('node:stream');
const ASSETS={
  "arm64": {
    "version": "5.0.1",
    "architecture": "arm64",
    "folder": "scrcpy-winarm64-v5.0.1",
    "url": "https://github.com/Genymobile/scrcpy/releases/download/v5.0.1/scrcpy-winarm64-v5.0.1.zip",
    "bytes": 9825739,
    "sha256": "16c3fc2068df64946f670e3504b4752073ebae47a416a45b46e79a5ab19c689b",
    "files": {
      "AdbWinApi.dll": {
        "bytes": 108184,
        "sha256": "c1d653030b4bde65d3e07e4d0b0979e17be56df1436cdd15528630f27808050d"
      },
      "scrcpy.exe": {
        "bytes": 342016,
        "sha256": "b30c6403389101c876c4dc7981f7d3054844cbd1761dc6366af30c357ea67557"
      },
      "AdbWinUsbApi.dll": {
        "bytes": 73368,
        "sha256": "0710e894d9b40f71a670c13c694079d564c92c1279da382cfe4850983aaebe1b"
      },
      "avutil-61.dll": {
        "bytes": 711168,
        "sha256": "41bfe3e4cb34d591c3b204ee35ad46fd885b3be418f84dc7dff0df033e80ec3f"
      },
      "scrcpy.png": {
        "bytes": 6530,
        "sha256": "8e8ca237898faa16014cdd118396af53405b423f3db0508c50cc3edce08eb313"
      },
      "open_a_terminal_here.bat": {
        "bytes": 6,
        "sha256": "ed56d9fbc5c03f6dee9455e60370ce958b3bec9437a8a2fa2a8e980f0b6362f2"
      },
      "scrcpy-server": {
        "bytes": 733930,
        "sha256": "764eb6f79811d5211fe9df341120882ba9994c7a61b897d7bf3fb662e53bc536"
      },
      "avcodec-63.dll": {
        "bytes": 5535744,
        "sha256": "e0d8e6627062afd08d92f90cacce24d34685b2530e7f3f50995b30ab51415bd8"
      },
      "avformat-63.dll": {
        "bytes": 627200,
        "sha256": "926f7b909f66452d3b7baffa9db1e80161c6d824a87fe43843c0ff3e973c77aa"
      },
      "swresample-7.dll": {
        "bytes": 90624,
        "sha256": "e1913e1aa3218c6985b7b473c41d85ef3a57fa08f494a843f6ac86b1b3ce3bff"
      },
      "disconnected.png": {
        "bytes": 4703,
        "sha256": "e394873cd3e2cc3ab0cca6212b10ed2a8a0fad11a05675c8a9fa6f26f3ae12c0"
      },
      "libusb-1.0.dll": {
        "bytes": 214528,
        "sha256": "00befbcd93b271c1b2ca109a3377ae0f7167397b1f854b2d470706e553fac313"
      },
      "SDL3.dll": {
        "bytes": 3219968,
        "sha256": "2eb2a2cd1a587a53f8acb42683c23c91ae69c60eba94680fa7df893a9bd3170b"
      },
      "LICENSE.txt": {
        "bytes": 11591,
        "sha256": "c3e9e28510432a156bd5907d4d728862237d1ac410b5266377df587b03404906"
      },
      "adb.exe": {
        "bytes": 8273560,
        "sha256": "b4a6b455702684652cccf7b46258b29e653538904359a58fd4931cf3ef286b3f"
      },
      "scrcpy-noconsole.vbs": {
        "bytes": 212,
        "sha256": "3ccda94c161f18cef07c50d4d3c4913eb883d4b0fe3b939c35fae52784fb1d2b"
      }
    }
  },
  "x64": {
    "version": "5.0.1",
    "architecture": "x64",
    "folder": "scrcpy-win64-v5.0.1",
    "url": "https://github.com/Genymobile/scrcpy/releases/download/v5.0.1/scrcpy-win64-v5.0.1.zip",
    "bytes": 11264634,
    "sha256": "b12a2c4ee8be317422451fc7dcf8ee20a71b5ea7ef9ad73ddd825a25316227a5",
    "files": {
      "AdbWinApi.dll": {
        "bytes": 108184,
        "sha256": "c1d653030b4bde65d3e07e4d0b0979e17be56df1436cdd15528630f27808050d"
      },
      "scrcpy.exe": {
        "bytes": 766717,
        "sha256": "64bcee493d9243dab1e84093928014348738e31f3225e67558210e6b6cfb9cd6"
      },
      "AdbWinUsbApi.dll": {
        "bytes": 73368,
        "sha256": "0710e894d9b40f71a670c13c694079d564c92c1279da382cfe4850983aaebe1b"
      },
      "avutil-61.dll": {
        "bytes": 1047552,
        "sha256": "52eb504ced0ea6d9e936d348df51c8aaeec1cae8fa4a7dba339fea87d7cce725"
      },
      "scrcpy.png": {
        "bytes": 6530,
        "sha256": "8e8ca237898faa16014cdd118396af53405b423f3db0508c50cc3edce08eb313"
      },
      "open_a_terminal_here.bat": {
        "bytes": 5,
        "sha256": "843758795a84d0d035a7d277ad29cc1ff1702048b4b61ae74b9e3439ae683423"
      },
      "scrcpy-server": {
        "bytes": 733930,
        "sha256": "764eb6f79811d5211fe9df341120882ba9994c7a61b897d7bf3fb662e53bc536"
      },
      "avcodec-63.dll": {
        "bytes": 8685568,
        "sha256": "159928e3bbe7beaca046ccf831fdf44f1e5559c0e63417f007889a6bb2c5de88"
      },
      "avformat-63.dll": {
        "bytes": 743424,
        "sha256": "4dbb0c1c8262f7ae45e7edc4866e26f53b358bf4fc7a0b971f15d1f2d7baf22f"
      },
      "swresample-7.dll": {
        "bytes": 139776,
        "sha256": "7b57e891bf09c43422d79f98cf9d1830c4b1d48a251423ce5fb8c2048eb8fc1e"
      },
      "disconnected.png": {
        "bytes": 4703,
        "sha256": "e394873cd3e2cc3ab0cca6212b10ed2a8a0fad11a05675c8a9fa6f26f3ae12c0"
      },
      "libusb-1.0.dll": {
        "bytes": 227005,
        "sha256": "0c82e969c046d816507a2fe1e57253a334cb203bd6ea223194ad17c007154f32"
      },
      "SDL3.dll": {
        "bytes": 5384859,
        "sha256": "288aaf5b4f246bd84c276351867e3132cfcd9b0a9d25fb679c8d94b30cdf333e"
      },
      "LICENSE.txt": {
        "bytes": 11387,
        "sha256": "01c12035bf35af37241298dc7ad538eb2a07e5c940437bc6876feeaa9d1951d0"
      },
      "adb.exe": {
        "bytes": 8273560,
        "sha256": "b4a6b455702684652cccf7b46258b29e653538904359a58fd4931cf3ef286b3f"
      },
      "scrcpy-noconsole.vbs": {
        "bytes": 212,
        "sha256": "3ccda94c161f18cef07c50d4d3c4913eb883d4b0fe3b939c35fae52784fb1d2b"
      }
    }
  }
};
function freeze(value){for(const item of Object.values(value))if(item&&typeof item==='object')freeze(item);return Object.freeze(value);}freeze(ASSETS);
const REQUIRED=['scrcpy.exe','adb.exe','scrcpy-server','LICENSE.txt'];
const digest=data=>crypto.createHash('sha256').update(data).digest('hex');
const abortError=()=>Object.assign(new Error('Phone tools setup was cancelled.'),{name:'AbortError'});
function checkAbort(signal){if(signal?.aborted)throw abortError();}
function child(root,name){const result=path.resolve(root,name);if(result===root||!result.startsWith(root+path.sep))throw new Error('Invalid tool storage path.');return result;}
function safeName(name){return typeof name==='string'&&name.length>0&&name.length<200&&!/[\\\x00-\x1f\x7f:<>"|?*]/.test(name)&&name.split('/').every(part=>part&&part!=='.'&&part!=='..'&&!/[. ]$/.test(part)&&!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part));}
function parseArchive(buffer,asset){
 if(buffer.length!==asset.bytes||digest(buffer)!==asset.sha256)throw new Error('The phone tools download failed its SHA-256 integrity check. Please retry.');
 let end=-1;for(let i=buffer.length-22;i>=Math.max(0,buffer.length-65557);i--)if(buffer.readUInt32LE(i)===0x06054b50&&i+22+buffer.readUInt16LE(i+20)===buffer.length){end=i;break;}
 if(end<0)throw new Error('The phone tools archive is incomplete.');
 const entries=buffer.readUInt16LE(end+10),size=buffer.readUInt32LE(end+12),start=buffer.readUInt32LE(end+16);
 if(buffer.readUInt16LE(end+4)||buffer.readUInt16LE(end+6)||buffer.readUInt16LE(end+8)!==entries||entries>256||entries===65535||start+size!==end)throw new Error('Unsupported phone tools archive.');
 const seen=new Set(),files=[];let cursor=start,total=0;
 for(let n=0;n<entries;n++){
  if(cursor+46>end||buffer.readUInt32LE(cursor)!==0x02014b50)throw new Error('Invalid archive directory.');
  const flags=buffer.readUInt16LE(cursor+8),method=buffer.readUInt16LE(cursor+10),crc=buffer.readUInt32LE(cursor+16),packed=buffer.readUInt32LE(cursor+20),unpacked=buffer.readUInt32LE(cursor+24),nameLength=buffer.readUInt16LE(cursor+28),extra=buffer.readUInt16LE(cursor+30),comment=buffer.readUInt16LE(cursor+32),disk=buffer.readUInt16LE(cursor+34),attributes=buffer.readUInt32LE(cursor+38),offset=buffer.readUInt32LE(cursor+42);
  if(cursor+46+nameLength+extra+comment>end)throw new Error('Truncated archive directory.');
  const full=buffer.toString('utf8',cursor+46,cursor+46+nameLength),directory=full.endsWith('/'),name=directory?full.slice(0,-1):full,mode=attributes>>>16,type=mode&0xf000;
  cursor+=46+nameLength+extra+comment;
  if(!safeName(name)||seen.has(name.toLowerCase())||disk||flags&~0x0800||![0,8].includes(method)||![0,0x4000,0x8000].includes(type)||attributes&0x400)throw new Error('Unsafe entry in the phone tools archive.');
  seen.add(name.toLowerCase());
  if(directory){if(name!==asset.folder||packed||unpacked)throw new Error('Unexpected archive directory.');continue;}
  if(!full.startsWith(asset.folder+'/'))throw new Error('The archive contains an unexpected root folder.');
  const relative=full.slice(asset.folder.length+1),expected=asset.files[relative];
  if(!expected||!safeName(relative)||relative.includes('/')||unpacked!==expected.bytes||unpacked>32*1024*1024||(total+=unpacked)>128*1024*1024)throw new Error('The archive contains an unexpected tool file.');
  if(offset+30>start||buffer.readUInt32LE(offset)!==0x04034b50||buffer.readUInt16LE(offset+6)!==flags||buffer.readUInt16LE(offset+8)!==method||buffer.readUInt32LE(offset+14)!==crc||buffer.readUInt32LE(offset+18)!==packed||buffer.readUInt32LE(offset+22)!==unpacked)throw new Error('Invalid archive file header.');
  const localName=buffer.readUInt16LE(offset+26),localExtra=buffer.readUInt16LE(offset+28),dataStart=offset+30+localName+localExtra;
  if(buffer.toString('utf8',offset+30,offset+30+localName)!==full||dataStart+packed>start)throw new Error('Invalid archive file path.');
  files.push({name:relative,method,crc,packed,unpacked,dataStart});
 }
 if(cursor!==end||files.length!==Object.keys(asset.files).length||REQUIRED.some(name=>!files.some(f=>f.name===name)))throw new Error('The archive is missing required phone tools.');
 return files;
}
async function extractArchive(buffer,directory,asset,{signal,onProgress=()=>{}}={}){
 const files=parseArchive(buffer,asset);let completed=0;
 // Validate the whole directory before any file is written; never delegate ZIP
 // extraction to a shell, and never follow links or overwrite existing files.
 await fsp.mkdir(directory,{recursive:false});
 for(const entry of files){
  checkAbort(signal);const compressed=buffer.subarray(entry.dataStart,entry.dataStart+entry.packed),data=entry.method===0?compressed:zlib.inflateRawSync(compressed,{maxOutputLength:entry.unpacked+1});
  if(data.length!==entry.unpacked||zlib.crc32(data)!==entry.crc||digest(data)!==asset.files[entry.name].sha256)throw new Error('A phone tool failed its integrity check.');
  await fsp.writeFile(child(directory,entry.name),data,{flag:'wx'});onProgress(++completed/files.length);await new Promise(resolve=>setImmediate(resolve));
 }
}
function checkedUrl(value){const url=new URL(value);if(url.protocol!=='https:'||url.username||url.password||url.port&&!['443'].includes(url.port)||!['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(url.hostname))throw new Error('The phone tools download redirected outside its official host.');return url;}
function responseFor(value,signal,redirects=0){
 return new Promise((resolve,reject)=>{
  checkAbort(signal);const url=checkedUrl(value);const request=https.get(url,{signal,headers:{'User-Agent':'Yuta-phone-tools','Accept-Encoding':'identity'}},response=>{
   if([301,302,303,307,308].includes(response.statusCode)){response.resume();if(redirects>=4||!response.headers.location)return reject(new Error('Too many phone tools download redirects.'));let next;try{next=checkedUrl(new URL(response.headers.location,url).href);}catch(e){return reject(e);}responseFor(next,signal,redirects+1).then(resolve,reject);return;}
   if(response.statusCode!==200){response.resume();reject(new Error(`Phone tools download returned HTTP ${response.statusCode}. Try again later.`));return;}resolve(response);
  });request.setTimeout(30000,()=>request.destroy(new Error('Phone tools download timed out. Check your connection and retry.')));request.on('error',reject);
 });
}
function electronResponseFor(value,signal,electron){
 return new Promise((resolve,reject)=>{
  checkAbort(signal);const url=checkedUrl(value);
  const session=electron.session.fromPartition('yuta-phone-tools',{cache:false});
  const request=electron.net.request({url:url.href,session,redirect:'manual',credentials:'omit',cache:'no-store',bypassCustomProtocolHandlers:true,headers:{'User-Agent':'Yuta-phone-tools','Accept-Encoding':'identity'}});
  let redirects=0,responded=false,finished=false,failure=null,finishDrain,incoming=null;
  const drained=new Promise(done=>{finishDrain=done;});
  const finish=error=>{if(finished)return;finished=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);finishDrain();if(!responded)reject(error||new Error('The phone tools connection closed before a response.'));};
  const fail=error=>{if(finished)return;failure??=error;finish(failure);request.abort();incoming?.destroy(failure);};
  const abort=()=>fail(abortError());
  const timer=setTimeout(()=>fail(new Error('Phone tools download timed out. Check your connection and retry.')),180000);timer.unref?.();
  signal?.addEventListener('abort',abort,{once:true});
  request.on('redirect',(_status,_method,next)=>{
   try{if(++redirects>4)throw new Error('Too many phone tools download redirects.');checkedUrl(next);checkAbort(signal);request.followRedirect();}
   catch(error){fail(error);}
  });
  request.on('response',response=>{
   if(finished){response.destroy();return;}
   if(response.statusCode!==200){response.resume();fail(new Error(`Phone tools download returned HTTP ${response.statusCode}. Try again later.`));return;}
   responded=true;incoming=response;response.drained=drained;
   response.on('aborted',()=>fail(failure||abortError()));
   response.on('error',error=>finish(error)); // Pipeline also observes it; prevent a response/abort microtask race.
   response.once('end',()=>finish());
   response.once('close',()=>{request.abort();finish();});
   resolve(response);
  });
  request.on('error',error=>fail(error));
  request.on('abort',()=>finish(failure||abortError()));
  // Electron 45 may emit Writable 'close' after request.finish, before DNS or
  // response. Completion is the response end/error or explicit cancellation.
  request.end();
 });
}
async function downloadPinned(asset,destination,{signal,onProgress=()=>{},electron}={}){
 // Chromium owns DNS, proxy and cancellation inside Electron. An isolated
 // memory-only session sends no cookies and bypasses app HTTPS handlers. Its
 // manual redirect event validates every destination before following it.
 electron??=process.versions.electron?require('electron'):null;
 const response=electron?await electronResponseFor(asset.url,signal,electron):await responseFor(asset.url,signal);
 try{
  const length=response.headers['content-length'];
  if(length&&Number(length)!==asset.bytes){response.destroy();throw new Error('The phone tools download has an unexpected size.');}
  let bytes=0;const hash=crypto.createHash('sha256');const count=new Transform({transform(chunk,encoding,done){bytes+=chunk.length;if(bytes>asset.bytes)return done(new Error('Phone tools download exceeded its expected size.'));hash.update(chunk);onProgress(bytes,asset.bytes);done(null,chunk);}});
  await pipeline(response,count,fs.createWriteStream(destination,{flags:'wx'}),{signal});
  if(bytes!==asset.bytes||hash.digest('hex')!==asset.sha256)throw new Error('The phone tools download failed its SHA-256 integrity check. Please retry.');
 }finally{await response.drained;}
}
async function regularFile(file,options){const stat=await fsp.lstat(file,options);if(!stat.isFile()||stat.isSymbolicLink())throw new Error('Phone tools contain an unsupported file link.');return stat;}
function fileIdentity(stat){return[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String).join(':');}
class MirrorTools{
 constructor({directory,onUpdate=()=>{},architecture=process.arch},{assets=ASSETS,download=downloadPinned,platform=process.platform}={}){
  if(typeof directory!=='string'||!path.isAbsolute(directory)||path.parse(directory).root===path.resolve(directory))throw new Error('Choose a private folder for phone tools.');
  this.root=path.resolve(directory);this.asset=assets[architecture];this.download=download;this.onUpdate=onUpdate;this.platform=platform;this.pending=null;this.controller=null;this.verifiedFiles=new Map();
  this.state={status:'missing',progress:0,bytes:0,total:this.asset?.bytes||0,version:this.asset?.version||'5.0.1',architecture,error:''};
 }
 publish(changes){this.state={...this.state,...changes};try{this.onUpdate({...this.state});}catch{/* A closing renderer must not interrupt a committed setup or its cleanup. */}}
 target(){if(this.platform!=='win32'||!this.asset)throw new Error('Phone mirroring tools support Windows ARM64 and x64.');return child(this.root,`scrcpy-${this.asset.version}-${this.asset.architecture}`);}
 async rootReady(){await fsp.mkdir(this.root,{recursive:true});const stat=await fsp.lstat(this.root);if(!stat.isDirectory()||stat.isSymbolicLink())throw new Error('The phone tools folder must be a regular private directory.');}
 async inspectDirectory(directory,{force=false}={}){
  const stat=await fsp.lstat(directory);if(!stat.isDirectory()||stat.isSymbolicLink())return null;
  const entries=await fsp.readdir(directory);if(entries.some(name=>name!=='kit.json'&&!Object.hasOwn(this.asset.files,name)))return null;
  const canonical=await fsp.realpath(directory);
  for(const [name,expected]of Object.entries(this.asset.files)){
   const file=child(directory,name),stat=await regularFile(file,{bigint:true}),identity=fileIdentity(stat);
   const key=child(canonical,name),cached=this.verifiedFiles.get(key);
   if(stat.size!==BigInt(expected.bytes)){this.verifiedFiles.delete(key);return null;}
   // Device scans can repeat while this panel is open. Metadata is cheap;
   // read bytes only on first use or change. Session startup and provisioning
   // explicitly force full hashes rather than relying on this in-memory cache.
   if(!force&&cached?.identity===identity&&cached.sha256===expected.sha256)continue;
   this.verifiedFiles.delete(key);
   // A newly extracted file can still share a Windows timestamp tick with
   // a subsequent write of equal length. Let that tick finish before the
   // first hash, so a concurrent write cannot reuse the verified identity.
   // Older files and the normal cached device scan take no delay.
   const changed=Number((stat.ctimeNs>stat.mtimeNs?stat.ctimeNs:stat.mtimeNs)/1000000n);
   const age=Date.now()-changed;
   if(process.platform==='win32'&&age>=-16&&age<20)
    await new Promise(resolve=>setTimeout(resolve,Math.max(16,24-age)));
   if(digest(await fsp.readFile(file))!==expected.sha256)return null;
   const after=await regularFile(file,{bigint:true});
   if(fileIdentity(after)!==identity)return null;
   this.verifiedFiles.set(key,{identity,sha256:expected.sha256});
   if(this.verifiedFiles.size>128)this.verifiedFiles.delete(this.verifiedFiles.keys().next().value);
  }
  return{scrcpy:child(directory,'scrcpy.exe'),adb:child(directory,'adb.exe'),server:child(directory,'scrcpy-server'),directory,version:this.asset.version,architecture:this.asset.architecture,adbArchitecture:'ia32'};
 }
 // Use force:true immediately before launching a mirror session. Ordinary
 // inspection is for repeated device scans and never downloads or executes.
 async inspect({force=false}={}){try{return await this.inspectDirectory(this.target(),{force});}catch(e){if(['ENOENT','ENOTDIR'].includes(e.code)||/unsupported file link/.test(e.message))return null;throw e;}}
 cancel(){this.controller?.abort();}
 ensure({signal}={}){
  checkAbort(signal);if(this.pending)return this.pending;
  this.controller=new AbortController();const relay=()=>this.controller?.abort();signal?.addEventListener('abort',relay,{once:true});const timeout=setTimeout(()=>this.controller?.abort(),180000);timeout.unref?.();
  this.pending=this.prepare(this.controller.signal).finally(()=>{clearTimeout(timeout);signal?.removeEventListener('abort',relay);this.controller=null;this.pending=null;});return this.pending;
 }
 async prepare(signal){
  let target,stage=null,lock=null,backup=null,promoted=false;
  try{
   target=this.target();
   this.publish({status:'checking',progress:0,error:''});checkAbort(signal);await this.rootReady();const current=await this.inspect({force:true});if(current){this.publish({status:'ready',progress:1,bytes:this.asset.bytes});return current;}
   const lockPath=child(this.root,'setup.lock');
   try{lock=await fsp.open(lockPath,'wx');}catch(e){
    if(e.code!=='EEXIST')throw e;const stat=await fsp.lstat(lockPath);if(!stat.isFile()||stat.isSymbolicLink())throw new Error('An invalid phone tools setup lock needs to be removed.');
    let stale=false;try{const record=JSON.parse(await fsp.readFile(lockPath,'utf8'));if(Number.isInteger(record.pid)&&record.pid>0){try{process.kill(record.pid,0);}catch(p){stale=p.code==='ESRCH';}}else stale=stat.mtimeMs<Date.now()-10*60000;}catch{stale=stat.mtimeMs<Date.now()-10*60000;}
    if(!stale)throw new Error('Another Yuta window is preparing phone tools. Wait for it to finish.');await fsp.unlink(lockPath);lock=await fsp.open(lockPath,'wx');
   }
   await lock.writeFile(JSON.stringify({pid:process.pid,startedAt:Date.now()}));checkAbort(signal);
   // The exclusive lock makes earlier staging directories abandoned. Never
   // remove recovery backups until a replacement has actually been promoted.
   const names=await fsp.readdir(this.root);
   for(const name of names.filter(name=>/^\.prepare-[a-z0-9]{6}$/i.test(name)))await fsp.rm(child(this.root,name),{recursive:true,force:true});
   if(!fs.existsSync(target))for(const name of names.filter(name=>/^\.previous-[a-f0-9-]{36}$/i.test(name))){const prior=child(this.root,name);let recovered=null;try{recovered=await this.inspectDirectory(prior,{force:true});}catch{}if(recovered){await fsp.rename(prior,target);this.publish({status:'ready',progress:1,bytes:this.asset.bytes,error:''});return{...recovered,directory:target,scrcpy:child(target,'scrcpy.exe'),adb:child(target,'adb.exe'),server:child(target,'scrcpy-server')};}}

   stage=await fsp.mkdtemp(child(this.root,'.prepare-'));const archive=child(stage,'download.zip'),unpacked=child(stage,'kit');let lastProgress=0;
   this.publish({status:'downloading',progress:0,bytes:0,total:this.asset.bytes});
   await this.download(this.asset,archive,{signal,onProgress:(bytes,total)=>{if(Date.now()-lastProgress>100||bytes===total){lastProgress=Date.now();this.publish({bytes,total,progress:bytes/total*.75});}}});
   checkAbort(signal);this.publish({status:'verifying',progress:.76});await regularFile(archive);const buffer=await fsp.readFile(archive);
   this.publish({status:'extracting',progress:.8});await extractArchive(buffer,unpacked,this.asset,{signal,onProgress:value=>this.publish({progress:.8+value*.18})});
   const installed=await this.inspectDirectory(unpacked,{force:true});if(!installed)throw new Error('Phone tools could not be verified after extraction.');checkAbort(signal);
   await fsp.writeFile(child(unpacked,'kit.json'),JSON.stringify({format:'yuta-mirror-tools',version:this.asset.version,architecture:this.asset.architecture,source:this.asset.url,sha256:this.asset.sha256,installedAt:new Date().toISOString()},null,2),{flag:'wx'});
   try{await fsp.lstat(target);backup=child(this.root,'.previous-'+crypto.randomUUID());await fsp.rename(target,backup);}catch(e){if(e.code!=='ENOENT')throw e;}
   try{await fsp.rename(unpacked,target);promoted=true;}catch(e){if(backup){await fsp.rename(backup,target);backup=null;}throw e;}
   const result={...installed,directory:target,scrcpy:child(target,'scrcpy.exe'),adb:child(target,'adb.exe'),server:child(target,'scrcpy-server')};
   this.publish({status:'ready',progress:1,bytes:this.asset.bytes,error:''});return result;
  }catch(e){const message=signal.aborted?'Phone tools setup was cancelled.':e.code==='ENOSPC'?'There is not enough free space for phone tools.':e.code==='EACCES'||e.code==='EPERM'?'Close any phone mirror windows, then retry setting up phone tools.':e.message;this.publish({status:signal.aborted?'missing':'error',error:message,progress:0});throw Object.assign(new Error(message),{name:signal.aborted?'AbortError':e.name});}
  finally{
   for(const folder of [stage,promoted?backup:null])if(folder){const checked=child(this.root,path.basename(folder));if(checked!==folder||!/^\.(prepare|previous)-[a-z0-9-]+$/i.test(path.basename(folder)))continue;try{await fsp.rm(checked,{recursive:true,force:true});}catch{/* Keep bounded recovery files if Windows still has a handle. */}}
   if(lock){await lock.close().catch(()=>{});await fsp.unlink(child(this.root,'setup.lock')).catch(()=>{});}
  }
 }
}
module.exports={MirrorTools,ASSETS,parseArchive,extractArchive,downloadPinned};
