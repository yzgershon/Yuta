'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {ShortcutManager,SHORTCUT_DEFAULTS,hotkeyId}=require('../desktop/hotkey.cjs');
const {StateStore,validSettings}=require('../desktop/state.cjs');
const {ShortcutRecording}=require('../desktop/shortcut-recording.cjs');
const {EventEmitter}=require('node:events');

function fixture(options={}){
 const active=new Map(),attempts=[],released=[],calls=[],callbacks=[];
 const registry={register(value,callback){attempts.push(value);callbacks.push(callback);if(options.fail?.(value))return false;const id=hotkeyId(value);if(active.has(id))throw Error('Duplicate OS registration');active.set(id,callback);return true;},unregister(value){released.push(value);active.delete(hotkeyId(value));}};
 const manager=new ShortcutManager(registry,{hotkey:()=>calls.push('yuta'),clipboardHotkey:()=>calls.push('clipboard')},{reserved:options.reserved});
 return{manager,active,attempts,released,calls,callbacks,press(value){active.get(hotkeyId(value))?.();}};
}

test('the two defaults open their own surfaces and preserve Windows/plain-text paste',()=>{
 const f=fixture();f.manager.set(SHORTCUT_DEFAULTS);
 f.press('Alt+Space');f.press('Alt+Shift+V');f.press('Super+V');f.press('Control+Shift+V');
 assert.deepEqual(f.calls,['yuta','clipboard']);
 assert.deepEqual(f.attempts,['Alt+Space','Alt+Shift+V']);
 f.manager.close();assert.equal(f.active.size,0);
});

test('conflicts are canonical, including reordered modifiers and Flow display names',()=>{
 const f=fixture({reserved:()=>[{value:'Ctrl + Alt + Q',name:'Flow'}]});f.manager.set(SHORTCUT_DEFAULTS);
 for(const value of ['Space','Shift+V','Control+Space','Control+Alt+H','Alt+Control+Q','Alt+Space'])assert.throws(()=>f.manager.set({clipboardHotkey:value}));
 assert.throws(()=>f.manager.set({hotkey:'Shift+Alt+V'}),/different shortcuts/);
 assert.equal(f.attempts.length,2);assert.deepEqual(f.manager.values,SHORTCUT_DEFAULTS);
 f.press('Alt+Shift+V');assert.deepEqual(f.calls,['clipboard']);
});

test('OS registration failure rolls back every new binding before persistence',()=>{
 let fail=false,persisted=false;
 const f=fixture({fail:value=>fail&&value==='Control+Alt+P'});f.manager.set(SHORTCUT_DEFAULTS);fail=true;
 assert.throws(()=>f.manager.set({hotkey:'Control+Alt+O',clipboardHotkey:'Control+Alt+P'},()=>{persisted=true;}),/Windows or another app/);
 assert.equal(persisted,false);assert.deepEqual(f.manager.values,SHORTCUT_DEFAULTS);
 assert.deepEqual([...f.active.keys()],['Alt+SPACE','Alt+Shift+V']);
 // A queued callback from a rolled-back candidate must not invoke either action.
 f.callbacks[2]();f.callbacks[3]();assert.deepEqual(f.calls,[]);
 f.press('Alt+Space');f.press('Alt+Shift+V');assert.deepEqual(f.calls,['yuta','clipboard']);
});

test('registration exceptions and failed persistence also preserve old routing',()=>{
 const f=fixture({fail:value=>{if(value==='Control+E')throw Error('Native registration failed');return false;}});f.manager.set(SHORTCUT_DEFAULTS);
 assert.throws(()=>f.manager.set({hotkey:'Control+O',clipboardHotkey:'Control+E'}),/Native registration failed/);
 assert.throws(()=>f.manager.set({clipboardHotkey:'Control+Alt+V'},()=>{throw Error('Disk full');}),/Disk full/);
 assert.equal(f.active.size,2);assert.deepEqual(f.manager.values,SHORTCUT_DEFAULTS);
 f.press('Alt+Space');f.press('Alt+Shift+V');assert.deepEqual(f.calls,['yuta','clipboard']);
});

test('swapping bindings is atomic and disabling clipboard leaves Open Yuta intact',()=>{
 const f=fixture();f.manager.set(SHORTCUT_DEFAULTS);
 f.manager.set({hotkey:'Alt+Shift+V',clipboardHotkey:'Alt+Space'});
 assert.equal(f.attempts.length,2);assert.equal(f.released.length,0);
 f.press('Alt+Space');f.press('Alt+Shift+V');assert.deepEqual(f.calls,['clipboard','yuta']);
 f.manager.set({clipboardHotkey:''});f.press('Alt+Space');f.press('Alt+Shift+V');
 assert.deepEqual(f.calls,['clipboard','yuta','yuta']);assert.equal(f.active.size,1);
 assert.throws(()=>f.manager.set({hotkey:''}));
});

test('a later Flow shortcut change relinquishes only its conflicting binding',()=>{
 let flow='Ctrl + Space';const f=fixture({reserved:()=>[{value:flow,name:'Flow'}]});f.manager.set(SHORTCUT_DEFAULTS);
 flow='Alt + Shift + V';const released=f.manager.releaseReserved();
 assert.equal(released.length,1);assert.equal(released[0][0],'clipboardHotkey');assert.match(released[0][1],/Flow/);
 assert.equal(f.active.size,1);f.press('Alt+Space');f.press('Alt+Shift+V');assert.deepEqual(f.calls,['yuta']);
 assert.deepEqual(f.manager.releaseReserved(),[]);
 f.manager.set({clipboardHotkey:'Control+Alt+V'});f.press('Control+Alt+V');assert.deepEqual(f.calls,['yuta','clipboard']);
});

test('an unavailable clipboard default at startup does not remove the main shortcut',()=>{
 const f=fixture({fail:value=>value===SHORTCUT_DEFAULTS.clipboardHotkey});
 f.manager.set({hotkey:SHORTCUT_DEFAULTS.hotkey});assert.throws(()=>f.manager.set({clipboardHotkey:SHORTCUT_DEFAULTS.clipboardHotkey}),/already in use/);
 f.press('Alt+Space');assert.deepEqual(f.calls,['yuta']);assert.equal(f.active.size,1);
 f.manager.set({clipboardHotkey:''});assert.deepEqual(f.manager.values,{hotkey:'Alt+Space',clipboardHotkey:''});
});

test('older settings gain the clipboard default while customized and disabled values persist',t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'yuta-shortcut-'));
 t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const initial=new StateStore(directory);initial.data.settings.hotkey='Control+Alt+Y';delete initial.data.settings.clipboardHotkey;initial.save();
 const loaded=new StateStore(directory);assert.equal(loaded.data.settings.hotkey,'Control+Alt+Y');assert.equal(loaded.data.settings.clipboardHotkey,'Alt+Shift+V');
 loaded.updateSettings({clipboardHotkey:'Control+Alt+V'});assert.equal(new StateStore(directory).data.settings.clipboardHotkey,'Control+Alt+V');
 loaded.updateSettings({clipboardHotkey:''});assert.equal(new StateStore(directory).data.settings.clipboardHotkey,'');
 for(const value of ['V','Shift+V','Control+Space',false,null])assert.throws(()=>validSettings({clipboardHotkey:value}));
});

test('a settings write failure restores memory as well as registered bindings',t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'yuta-shortcut-save-'));
 t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const store=new StateStore(directory);store.save();const disk=fs.readFileSync(store.file,'utf8'),before=store.data.settings;
 const f=fixture();f.manager.set(SHORTCUT_DEFAULTS);store.save=()=>{throw Error('Storage unavailable');};
 assert.throws(()=>f.manager.set({clipboardHotkey:'Control+Alt+V'},()=>store.updateSettings({clipboardHotkey:'Control+Alt+V'})),/Storage unavailable/);
 assert.equal(store.data.settings,before);assert.equal(fs.readFileSync(store.file,'utf8'),disk);
 assert.deepEqual(f.manager.values,SHORTCUT_DEFAULTS);assert.equal(f.active.size,2);
});

function recorderFixture(options={}){
 const f=fixture(options);f.manager.set(SHORTCUT_DEFAULTS);
 const owner=Object.assign(new EventEmitter(),{webContents:new EventEmitter(),isDestroyed:()=>false,isFocused:()=>true});
 let expiry;const ended=[],errors=[];
 const recorder=new ShortcutRecording(f.manager,{setTimer(fn,ms){assert.equal(ms,30000);expiry=fn;return 1;},clearTimer(){},onEnd:(window,id)=>ended.push({window,id}),onError:(key,message)=>errors.push({key,message})});
 return{...f,owner,recorder,ended,errors,expire:()=>expiry()};
}
test('recording lets an owned chord reach the picker and restores on cancel',()=>{
 const f=recorderFixture(),queued=f.callbacks[0];
 f.recorder.command(f.owner,{recording:true,id:'record-0001'});
 assert.equal(f.active.size,0);queued();assert.deepEqual(f.calls,[]);
 assert.throws(()=>f.manager.set({clipboardHotkey:'Alt+Space'}),/different shortcuts/);
 assert.equal(f.active.size,0);
 f.recorder.command(f.owner,{recording:false,id:'record-0001'});
 assert.equal(f.active.size,2);f.press('Alt+Space');f.press('Alt+Shift+V');assert.deepEqual(f.calls,['yuta','clipboard']);
 assert.equal(f.owner.listenerCount('blur'),0);assert.equal(f.owner.webContents.listenerCount('destroyed'),0);
});
test('successful recording installs the committed chord and preserves it at restoration',()=>{
 const f=recorderFixture();f.recorder.command(f.owner,{recording:true,id:'record-0002'});
 f.manager.set({clipboardHotkey:'Control+Alt+V'});
 const attempts=f.attempts.length;f.recorder.command(f.owner,{recording:false,id:'record-0002'});
 assert.equal(f.attempts.length,attempts);f.press('Control+Alt+V');f.press('Alt+Shift+V');assert.deepEqual(f.calls,['clipboard']);
});
test('blur, close, renderer crash, navigation and timeout independently restore bindings',()=>{
 for(const reason of ['blur','closed','destroyed','did-start-navigation','timeout','dispose']){
  const f=recorderFixture();f.recorder.command(f.owner,{recording:true,id:'record-0003'});
  if(reason==='timeout')f.expire();else if(reason==='dispose')f.recorder.dispose();else(reason==='destroyed'||reason==='did-start-navigation'?f.owner.webContents:f.owner).emit(reason);
  assert.equal(f.active.size,2,reason);assert.equal(f.ended.length,1,reason);assert.equal(f.owner.listenerCount('blur'),0,reason);
 }
});
test('late cancel from another picker/window cannot end the current recording',()=>{
 const f=recorderFixture();f.recorder.command(f.owner,{recording:true,id:'record-0004'});
 f.recorder.command(f.owner,{recording:true,id:'record-0005'});
 f.recorder.command(f.owner,{recording:false,id:'record-0004'});
 f.recorder.command({}, {recording:false,id:'record-0005'});
 assert.equal(f.active.size,0);assert.equal(f.recorder.current.id,'record-0005');
 f.recorder.command(f.owner,{recording:false,id:'record-0005'});assert.equal(f.active.size,2);
});
test('recording requires a focused window and a bounded valid request',()=>{
 const f=recorderFixture();
 assert.throws(()=>f.recorder.command({...f.owner,isFocused:()=>false},{recording:true,id:'record-0006'}),/Focus/);
 for(const args of [{recording:'true',id:'record-0006'},{recording:true,id:''},{recording:true,id:'x'.repeat(81)},null])assert.throws(()=>f.recorder.command(f.owner,args),/Invalid/);
 assert.equal(f.active.size,2);
});
test('one failed restoration does not disable the other shortcut, and errors surface',()=>{
 let fail=false;const f=recorderFixture({fail:value=>fail&&value==='Alt+Shift+V'});
 f.recorder.command(f.owner,{recording:true,id:'record-0007'});fail=true;f.expire();
 assert.equal(f.active.size,1);f.press('Alt+Space');assert.deepEqual(f.calls,['yuta']);
 assert.equal(f.errors.length,1);assert.equal(f.errors[0].key,'clipboardHotkey');assert.match(f.errors[0].message,/already in use/);
});
