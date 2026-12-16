'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {loadFile,saveOutput,validOutput}=require('../desktop/file-converter.cjs');

test('the converter reads selected saved files and completed tracked downloads only',async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'yuta-converter-'));
  const file=path.join(directory,'draft.txt'),item={id:'a',name:'draft.txt',path:file};
  try{
    await fs.writeFile(file,'A real conversion fixture');
    const state={shelf:[item],downloads:{enabled:true,items:[{...item,status:'active'}]}};
    assert.equal((await loadFile(state,'saved:a')).bytes.toString(),'A real conversion fixture');
    await assert.rejects(loadFile(state,'saved:'+file));
    await assert.rejects(loadFile(state,'download:a'));
    state.downloads.items[0].status='complete';
    assert.equal((await loadFile(state,'download:a')).type,'text/plain');
    state.downloads.enabled=false;await assert.rejects(loadFile(state,'download:a'));
    await fs.truncate(file,129*1024);await assert.rejects(loadFile(state,'saved:a'),/128 KB/);
  }finally{await fs.unlink(file).catch(()=>{});await fs.rmdir(directory);}
});

test('native save checks type and original path, handles cancellation and commits complete output',async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'yuta-converter-'));
  const file=path.join(directory,'original.png'),dest=path.join(directory,'export.png');
  const data=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO0DiXgAAAAASUVORK5CYII=','base64'),state={shelf:[{id:'test',name:'original.png',path:file}]};
  const args={meta:{format:'PNG',id:'saved:test',name:'x.png'},data,state,directory};
  try{
    await fs.writeFile(file,'untouched');
    assert.equal(validOutput(data,'PNG'),true);
    await assert.rejects(saveOutput({...args,data:new Uint8Array(8),showSaveDialog:()=>{throw Error('unexpected dialog');}}),/incomplete/);
    assert.deepEqual(await saveOutput({...args,showSaveDialog:async()=>({canceled:true})}),{saved:false});
    await assert.rejects(saveOutput({...args,showSaveDialog:async()=>({filePath:file})}),/keep the original/);
    await assert.rejects(saveOutput({...args,showSaveDialog:async()=>({filePath:dest+'.html'})}),/ending in/);
    assert.deepEqual(await saveOutput({...args,showSaveDialog:async opts=>{
      assert.equal(path.basename(opts.defaultPath),'original converted.png');return {filePath:dest};
    }}),{saved:true,name:'export.png'});
    assert.deepEqual(await fs.readFile(dest),Buffer.from(data));
    assert.equal(await fs.readFile(file,'utf8'),'untouched');
  }finally{await fs.unlink(file).catch(()=>{});await fs.unlink(dest).catch(()=>{});await fs.rmdir(directory);}
});
