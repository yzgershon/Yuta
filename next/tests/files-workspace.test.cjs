'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {FilesWorkspace}=require('../desktop/files-workspace.cjs');
const {loadFile}=require('../desktop/file-converter.cjs');
async function setup(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'yuta-folder-pair-'));
  t.after(async()=>{const resolved=await fs.realpath(root);assert.equal(path.dirname(resolved).toLowerCase(),(await fs.realpath(os.tmpdir())).toLowerCase());assert(path.basename(resolved).startsWith('yuta-folder-pair-'));await fs.rm(resolved,{recursive:true,force:true});});
  const downloads=path.join(root,'Downloads'),pictures=path.join(root,'Pictures'),folder=path.join(root,'Project');
  await Promise.all([fs.mkdir(downloads),fs.mkdir(path.join(pictures,'Camera Roll'),{recursive:true}),fs.mkdir(folder)]);
  const store={data:{shelf:[],downloads:{enabled:false,items:[]}}};
  const shell=[],nativeCalls=[];
  const windows=[{handle:'1',path:downloads,title:'Downloads'},{handle:'2',path:folder,title:'Project'}];
  let chosen=[];
  const app=new FilesWorkspace({downloads,pictures,store,native:async(name,args)=>{nativeCalls.push({name,args});return name==='explorer.windows'?windows:true;},
    thumbnail:async()=> 'data:image/png;base64,fixture',choosePhotos:async()=>({canceled:false,filePaths:chosen}),shell:{openPath:async file=>{shell.push(file);return '';},showItemInFolder:file=>shell.push(file)}});
  return {app,root,downloads,pictures,folder,shell,windows,store,nativeCalls,choose:list=>{chosen=list;}};
}
test('recent on-disk downloads and pictures go through the same selected-file converter',async t=>{
  const {app,downloads,pictures,root,choose,store}=await setup(t);
  await fs.writeFile(path.join(downloads,'first.txt'),'real generated text');
  await fs.writeFile(path.join(downloads,'incomplete.crdownload'),'waiting');await fs.mkdir(path.join(downloads,'subfolder'));
  await fs.writeFile(path.join(pictures,'Camera Roll','cam.png'),'sample thumbnail');
  const [doc]=await app.action('recent',{});assert.equal(doc.name,'first.txt');
  assert.equal((await loadFile(store.data,doc.id,app)).bytes.toString(),'real generated text');
  assert.deepEqual((await app.action('photos',{})).map(i=>i.name),['cam.png']);
  const other=path.join(root,'added.webp');await fs.writeFile(other,'selected photo');choose([other,path.join(downloads,'first.txt')]);
  const [photo]=await app.action('addPhotos',{});assert.equal((await app.action('photos',{})).length,2);
  assert.equal(await app.action('thumbnail',{id:photo}),'data:image/png;base64,fixture');
  await assert.rejects(loadFile(store.data,other,app),/unavailable/);
});
test('pairs real directory contents and copies only the explicitly chosen file with no overwrite',async t=>{
  const {app,downloads,folder,nativeCalls,windows}=await setup(t);
  await fs.writeFile(path.join(downloads,'report.txt'),'original');
  await fs.mkdir(path.join(folder,'Exports'));
  const [left,right]=await app.action('windows',{}),[report]=(await app.action('browse',{id:left.id})).items;
  const [sub]=(await app.action('browse',{id:right.id})).items;assert.equal(sub.folder,true);
  const dest=await app.action('browse',{id:sub.id});assert.equal(dest.parent,right.id);
  assert.deepEqual(await app.action('copy',{from:report.id,to:dest.id}),{name:'report.txt',folder:'Exports'});
  assert.equal(await fs.readFile(path.join(folder,'Exports','report.txt'),'utf8'),'original');
  await fs.writeFile(path.join(folder,'Exports','report.txt'),'changed in destination');
  await assert.rejects(app.action('copy',{from:report.id,to:dest.id}),/already here/);
  assert.equal(await fs.readFile(path.join(downloads,'report.txt'),'utf8'),'original');
  assert.equal(await fs.readFile(path.join(folder,'Exports','report.txt'),'utf8'),'changed in destination');
  await app.action('open',{id:right.id});assert.equal(nativeCalls.at(-1).name,'explorer.focus');
  await assert.rejects(app.action('copy',{from:report.id,to:folder}),/select an open folder/);
  windows.pop();await assert.rejects(app.action('copy',{from:report.id,to:dest.id}),/select an open folder/);
});
