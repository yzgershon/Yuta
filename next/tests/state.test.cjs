const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const {StateStore,validSettings,pruneClipboard}=require('../desktop/state.cjs');
function make(t){const p=fs.mkdtempSync(path.join(os.tmpdir(),'notch-state-'));t.after(()=>fs.rmSync(p,{recursive:true,force:true}));return new StateStore(p);}
test('a paired phone identity survives restart in the main process only',t=>{
  const s=make(t), identity={guid:'adb-unit123-service',serial:'unit123',name:'My phone'};
  s.mirrorIdentity=identity;s.save();
  const loaded=new StateStore(path.dirname(s.file));
  assert.deepEqual(loaded.mirrorIdentity,identity);
  assert.ok(!JSON.stringify(loaded.data).includes('unit123'));
  const saved=JSON.parse(fs.readFileSync(s.file,'utf8'));
  saved.mirrorIdentity={guid:'invalid',serial:'<bad>'};saved.settings.scale=1.2;
  fs.writeFileSync(s.file,JSON.stringify(saved));
  const repaired=new StateStore(path.dirname(s.file));
  assert.equal(repaired.mirrorIdentity,null);
  assert.equal(repaired.data.settings.scale,1.2);
});
test('older profiles enable smooth Wi-Fi video and remember a later opt-out',t=>{
  const store=make(t), directory=path.dirname(store.file);
  store.save();
  const saved=JSON.parse(fs.readFileSync(store.file,'utf8'));
  delete saved.settings.smoothWifiVideo;
  fs.writeFileSync(store.file,JSON.stringify(saved));
  const upgraded=new StateStore(directory);
  assert.equal(upgraded.data.settings.smoothWifiVideo,true);
  upgraded.updateSettings({smoothWifiVideo:false});
  assert.equal(new StateStore(directory).data.settings.smoothWifiVideo,false);
  assert.throws(()=>upgraded.updateSettings({smoothWifiVideo:'false'}),/Invalid/);
});

test('only the saved wireless connection endpoint survives restarting Yuta',t=>{
  const s=make(t), endpoint='192.168.0.21:37005';
  s.data.mirrorEndpoint=endpoint;
  s.data.mirror={wireless:{phase:'paired',address:'192.168.0.21:42002'}};
  s.save();
  const disk=JSON.parse(fs.readFileSync(s.file,'utf8'));
  assert.equal(disk.mirror,undefined);
  assert.equal(new StateStore(path.dirname(s.file)).data.mirrorEndpoint,endpoint);
  disk.mirrorEndpoint='untrusted.example:37005';
  disk.settings.scale=1.2;
  fs.writeFileSync(s.file,JSON.stringify(disk));
  const restored=new StateStore(path.dirname(s.file));
  assert.equal(restored.data.mirrorEndpoint,undefined);
  assert.equal(restored.data.settings.scale,1.2);
});
test('timer uses elapsed wall time across sparse updates and pauses without drift',t=>{const s=make(t);s.timer('timer.configure',{focusMinutes:1});s.timer('timer.toggle',{},1000);s.tick(19000);assert.equal(s.data.timer.remaining,42);s.timer('timer.toggle',{},21500);assert.equal(s.data.timer.remaining,40);s.tick(50000);assert.equal(s.data.timer.remaining,40);s.timer('timer.toggle',{},50000);assert.equal(s.data.timer.deadline,90000);assert.equal(s.tick(90001),true);assert.equal(s.data.timer.remaining,0);assert.equal(s.tick(91000),false);});
test('timer completion and tasks persist independently of renderer',t=>{const s=make(t);s.task('task.add',{text:'First'});s.task('task.add',{text:'Second'});const ids=s.data.timer.tasks.map(x=>x.id);s.task('task.reorder',{ids:ids.toReversed()});s.task('task.toggle',{id:ids[0]});s.task('task.clearCompleted');const loaded=new StateStore(path.dirname(s.file));assert.deepEqual(loaded.data.timer.tasks.map(x=>x.text),['Second']);});
test('malformed or foreign settings cannot become launch instructions',()=>{assert.throws(()=>validSettings({startup:'yes'}));assert.throws(()=>validSettings({shape:'remote'}));assert.throws(()=>validSettings({command:'powershell'}));assert.throws(()=>validSettings({accent:'url(http://x)'}));assert.equal(validSettings({scale:8}).scale,1.3);assert.deepEqual(validSettings({hiddenTabs:['media','media']}),{hiddenTabs:['media']});});
test('clipboard retention retains pins, expires unpinned content, and bounds capacity',()=>{const now=90000000;const items=[{id:'pin',pinned:true,createdAt:0},{id:'expired',pinned:false,createdAt:0},...Array.from({length:70},(_,i)=>({id:String(i),pinned:false,createdAt:now-i}))];const kept=pruneClipboard(items,now);assert.equal(kept.length,50);assert.ok(kept.some(x=>x.id==='pin'));assert.ok(!kept.some(x=>x.id==='expired'));});
test('invalid reordering cannot delete or duplicate tasks',t=>{const s=make(t);s.task('task.add',{text:'Keep'});const before=structuredClone(s.data.timer.tasks);assert.throws(()=>s.task('task.reorder',{ids:['foreign']}));assert.deepEqual(s.data.timer.tasks,before);});
test('corrupted persisted state falls back without crashing the timer',t=>{const s=make(t);fs.writeFileSync(s.file,JSON.stringify({settings:{scale:1.2},timer:{mode:'focus',remaining:'broken',tasks:null}}));const loaded=new StateStore(path.dirname(s.file));assert.equal(loaded.data.settings.scale,1);assert.equal(loaded.data.timer.remaining,1500);assert.ok(loaded.data.errors.storage);assert.doesNotThrow(()=>loaded.tick());});
