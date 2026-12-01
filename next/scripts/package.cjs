'use strict';
// Build a curated runtime. Nothing is copied from a user's profile or reference/.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {execFile}=require('node:child_process'),{promisify}=require('node:util');const exec=promisify(execFile);
const root=path.resolve(__dirname,'..'),arch=process.argv[2]||process.arch;
if(!['arm64','x64'].includes(arch))throw new Error('Choose arm64 or x64');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
async function files(dir){const out=[];for(const e of await fs.readdir(dir,{withFileTypes:true})){if(e.isSymbolicLink())throw new Error('Symlinks are not allowed in the release payload');const file=path.join(dir,e.name);if(e.isDirectory())out.push(...await files(file));else out.push(file);}return out;}
async function main(){
 const {packager}=await import('@electron/packager');const pkg=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));
 const version=process.env.YUTA_BUILD_VERSION||'0.5.0-preview.1';if(!/^\d+\.\d+\.\d+(?:-[a-z0-9.]+)?$/.test(version))throw new Error('Invalid version');
 const job=path.join(root,'artifacts/packages',`${version}-${arch}-${Date.now()}`),stage=path.join(job,'stage'),runtime=path.join(job,'native');await fs.mkdir(stage,{recursive:true});await fs.mkdir(runtime,{recursive:true});
 for(const folder of ['dist','desktop'])await fs.cp(path.join(root,folder),path.join(stage,folder),{recursive:true});
 for(const file of ['LICENSE','THIRD-PARTY-NOTICES.md'])await fs.copyFile(path.join(root,file),path.join(stage,file));
 await fs.mkdir(path.join(stage,'licenses'),{recursive:true});
 for(const name of Object.keys(pkg.dependencies)){
  const folder=path.join(root,'node_modules',name),names=await fs.readdir(folder);
  for(const file of names.filter(n=>/^(LICENSE|LICENCE|COPYING)(\.|$)/i.test(n)))await fs.copyFile(path.join(folder,file),path.join(stage,'licenses',name.replaceAll('/','-')+'-'+file));
 }
 const runtimeDeps=Object.fromEntries(['koffi','qrcode','systeminformation'].map(name=>[name,pkg.dependencies[name]]));runtimeDeps[`@koromix/koffi-win32-${arch}`]=pkg.dependencies.koffi;
 await fs.writeFile(path.join(stage,'package.json'),JSON.stringify({name:'yuta',productName:'Yuta',version,private:true,description:'A personal Windows notch',main:'desktop/main.cjs',dependencies:runtimeDeps},null,2));
 // Install only the three unbundled desktop dependencies, with no lifecycle scripts.
 await exec(process.env.ComSpec||'cmd.exe',['/d','/s','/c',`npm.cmd install --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund${arch!==process.arch?' --force':''}`],{cwd:stage,windowsHide:true,maxBuffer:2e6});
 for(const helper of ['native','darch','hook','flow']){
  const folder=path.join(root,'artifacts/payload',`win-${arch}`,helper);
  for(const source of await files(folder)){
   const relative=path.relative(folder,source);if(/\.pdb$/i.test(relative))continue;
   const target=path.join(runtime,relative),data=await fs.readFile(source);await fs.mkdir(path.dirname(target),{recursive:true});
   try{const existing=await fs.readFile(target);if(digest(existing)!==digest(data))throw new Error(`Conflicting runtime dependency: ${relative}`);}catch(e){if(e.code!=='ENOENT')throw e;await fs.writeFile(target,data);}
  }
 }
 await fs.copyFile(path.join(root,'vendor/GatedVoice/LICENSE'),path.join(runtime,'GatedVoice-LICENSE.txt'));
 const output=await packager({dir:stage,out:path.join(job,'app'),name:'Yuta',executableName:'Yuta',platform:'win32',arch,electronVersion:pkg.devDependencies.electron,appVersion:version,buildVersion:version.split('-')[0],asar:{unpack:'**/*.node'},prune:false,extraResource:[runtime,path.join(root,'packaging/yuta.ico')],overwrite:false,icon:path.join(root,'packaging/yuta.ico'),win32metadata:{CompanyName:'Yuta',FileDescription:'Yuta desktop notch',ProductName:'Yuta',LegalCopyright:'All rights reserved'}});
 const folder=output[0],manifest=[];await fs.writeFile(path.join(folder,'release-info.json'),JSON.stringify({version,runtime:'win-'+arch,electron:pkg.devDependencies.electron,sourceCommit:/^[a-f0-9]{40}$/i.test(process.env.YUTA_SOURCE_COMMIT||process.env.GITHUB_SHA||'')?(process.env.YUTA_SOURCE_COMMIT||process.env.GITHUB_SHA):null,channel:'preview',installed:false},null,2));for(const file of await files(folder)){const bytes=await fs.readFile(file);manifest.push({file:path.relative(folder,file).replace(/\\/g,'/'),bytes:bytes.length,sha256:digest(bytes)});}
 const receipt={at:new Date().toISOString(),version,architecture:arch,folder,bytes:manifest.reduce((n,f)=>n+f.bytes,0),manifest};await fs.writeFile(path.join(job,'package-receipt.json'),JSON.stringify(receipt,null,2));
 console.log(JSON.stringify({version,architecture:arch,folder,receipt:path.join(job,'package-receipt.json'),bytes:receipt.bytes}));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
