const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {prepareShelfFiles}=require('../desktop/shelf-files.cjs');
test('pocket validates the whole drop before adding files and never removes originals',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yuta-pocket-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'test.txt');fs.writeFileSync(file,'original');const existing=[];
 assert.throws(()=>prepareShelfFiles(existing,[file,dir]),/Folders/);assert.deepEqual(existing,[]);
 assert.throws(()=>prepareShelfFiles(existing,[file,'']),/files on disk/);assert.deepEqual(existing,[]);
 const added=prepareShelfFiles(existing,[file,file]);assert.equal(added.length,1);
 assert.equal(prepareShelfFiles(added,[file]).length,0);assert.equal(fs.readFileSync(file,'utf8'),'original');
 assert.throws(()=>prepareShelfFiles(Array.from({length:500},(_,i)=>({path:path.join(dir,String(i))})),[file]),/500/);
});
