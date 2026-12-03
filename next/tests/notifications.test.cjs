const {test}=require('node:test'),assert=require('node:assert/strict');const {NotificationPreviews}=require('../desktop/notifications.cjs');
const {notificationDisposition}=require('../desktop/notifications.cjs');
test('existing profiles keep following Windows DND until the notch override is selected',t=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {StateStore}=require('../desktop/state.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yuta-dnd-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.writeFileSync(path.join(dir,'state.json'),JSON.stringify({settings:{notificationPreviews:true}}));
 const store=new StateStore(dir);
 assert.equal(store.data.settings.notificationsDuringDnd,false);
 store.updateSettings({notificationsDuringDnd:true});
 const restored=new StateStore(dir);
 assert.equal(restored.data.settings.notificationsDuringDnd,true);
 assert.equal(restored.data.settings.notificationPreviews,true);
 assert.throws(()=>restored.updateSettings({notificationsDuringDnd:'yes'}));
 restored.updateSettings({notificationsDuringDnd:false});
 assert.equal(new StateStore(dir).data.settings.notificationsDuringDnd,false);
});
test('notification previews are bounded, short-lived and never replay while hidden',()=>{let now=100000,current;const n=new NotificationPreviews(v=>current=v,()=>now);n.enable(true);const item=id=>({id,createdAt:now,app:'App',title:'Message',body:'Private text'});n.accept(item('one'));n.tick(true);assert.equal(current.id,'one');n.accept(item('one'));n.accept(item('two'));now+=5001;n.tick(true);assert.equal(current,null);now+=501;n.tick(true);assert.equal(current.id,'two');n.dismiss('two');n.accept(item('three'));n.tick(false);n.tick(true);assert.equal(current,null);n.accept({...item('old'),createdAt:now-21000});n.tick(true);assert.equal(current,null);});
test('revoking permission clears content, sanitizes bidi, rejects unsafe icons',()=>{let current;const n=new NotificationPreviews(v=>current=v,()=>100000);n.enable(true);n.accept({id:'x',createdAt:100000,title:'a\u202eb\n',icon:'file:///private.png'});n.tick(true);assert.equal(current.title,'ab');assert.equal(current.icon,null);n.enable(false);assert.equal(current,null);n.accept({id:'y',createdAt:100000});n.tick(true);assert.equal(current,null);});
test('open menu and brief competing surfaces defer a fresh preview until it can be read',()=>{
 let now=100000,current=null;const n=new NotificationPreviews(v=>current=v,()=>now);n.enable(true);
 n.accept({id:'new',createdAt:now,title:'Fixture'});n.tick('wait');now+=4000;n.tick('wait');assert.equal(current,null);
 n.tick('show');assert.equal(current.id,'new');assert.equal(current.expires,now+5000);
 now+=2000;n.tick('wait');assert.equal(current,null);now+=3000;n.tick('show');assert.equal(current.expires,now+3000,'Resuming keeps the unread portion of the five-second preview');
 now+=3001;n.tick('show');assert.equal(current,null);
});
test('deferred notifications stay fresh and restricted Windows state never replays them',()=>{
 let now=100000,current=null;const n=new NotificationPreviews(v=>current=v,()=>now);n.enable(true);
 n.accept({id:'stale',createdAt:now});n.tick('wait');now+=20001;n.tick('show');assert.equal(current,null);
 n.accept({id:'suppressed',createdAt:now});n.tick('wait');n.tick('suppress');n.tick('show');assert.equal(current,null);
 n.accept({id:'active',createdAt:now});n.tick('show');assert.equal(current.id,'active');n.tick('suppress');assert.equal(current,null);n.tick('show');assert.equal(current,null);
});
test('ordinary hide-until-hover permits previews while explicit and Windows suppression win',()=>{
 const base={access:{status:'allowed',enabled:true,previewAllowed:true},hidden:true,hideUntilHover:true};
 assert.equal(notificationDisposition(base),'show','Resting hidden state must not discard incoming previews');
 assert.equal(notificationDisposition({...base,surfaceAvailable:false}),'wait');
 assert.equal(notificationDisposition({...base,flowActive:true}),'wait');
 assert.equal(notificationDisposition({...base,hardSuppressed:true}),'suppress');
 assert.equal(notificationDisposition({...base,fullWindow:true}),'suppress');
 assert.equal(notificationDisposition({...base,access:{...base.access,previewAllowed:false}}),'suppress');
});
