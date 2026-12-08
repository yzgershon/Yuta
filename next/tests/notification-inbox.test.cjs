'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const {NotificationInbox,sourceOf} = require('../desktop/notification-inbox.cjs');

const allowed = {enabled:true,status:'allowed',previewAllowed:true};
const date = 1770000000000;
const notice = (id,createdAt=date,extra={}) => ({id:`${id}:${createdAt}`,createdAt,app:'Calendar',title:'New plan',body:'Meet at the east entrance',...extra});
function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'yuta-inbox-'));
  t.after(() => fs.rmSync(directory,{recursive:true,force:true}));
  const key = crypto.randomBytes(32);
  const state = {now:date,writes:0,available:true,errors:[],value:null};
  const protection = {
    isEncryptionAvailable:()=>state.available,
    encryptString(value) {
      state.writes++;
      const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm',key,iv);
      const ciphertext = Buffer.concat([cipher.update(value,'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
    },
    decryptString(bytes) {
      const cipher = crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
      cipher.setAuthTag(bytes.subarray(12,28));
      return Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString('utf8');
    }
  };
  const make = () => new NotificationInbox({directory,protection,onUpdate:value=>state.value=value,onError:text=>state.errors.push(text),now:()=>state.now});
  return {make,state,inbox:make(),file:path.join(directory,'notification-inbox.bin'),protection};
}
const snapshot = (items, active=items) => ({items,activeIds:active.map(item=>item.id)});

test('removals retire unread status while preserving history; timeouts and inaccessible snapshots do not',t=>{
  const {inbox,state} = fixture(t);
  const a = notice(1), b = notice(2);
  inbox.access(true,allowed);inbox.sync(snapshot([a,b]));
  assert.equal(state.value.unread,2);
  inbox.sync(snapshot([a,b]));inbox.sync(snapshot([],[a,b]));
  assert.equal(state.writes,1,'An unchanged inventory made no disk writes');
  state.now+=20000;inbox.sync(snapshot([],[a,b]));assert.equal(state.value.unread,2);
  inbox.access(true,{...allowed,previewAllowed:false});inbox.sync(snapshot([]));
  assert.deepEqual(state.value,{items:[],unread:0});
  inbox.access(true,allowed);
  assert.deepEqual(state.value,{items:[],unread:0},'Reconnection waits for a full inventory');
  inbox.sync(snapshot([],[a]));
  assert.equal(state.value.unread,1);
  assert.equal(state.value.items.find(item=>item.id===b.id).read,true);
  assert.equal(state.value.items.find(item=>item.id===a.id).read,false);
  assert.equal(state.value.items.length,2);
});

test('read status and ordinary text survive restart; verification codes stay out of history',t=>{
  const {inbox,state,make,file,protection}=fixture(t);
  const regular=notice(3), otp=notice(4,date,{title:'Code 001 234',body:'Your one-time password is 001234.'});
  const numbers=notice(5,date,{title:'Sender',body:'Ваш номер 990011.'});
  inbox.access(true,allowed);inbox.sync(snapshot([regular,otp,numbers]));
  inbox.read(regular.id);inbox.read(regular.id);assert.equal(state.value.unread,2);
  const bytes=fs.readFileSync(file);
  assert(!bytes.includes(Buffer.from(regular.body)));
  const stored=protection.decryptString(bytes);
  assert(!/001234|001 234|990011/.test(stored));assert(stored.includes(regular.body));
  const restarted=make();restarted.access(true,allowed);restarted.sync(snapshot([regular,otp,numbers]));
  assert.equal(state.value.unread,2);assert.equal(state.value.items.find(row=>row.id===regular.id).read,true);
  restarted.read();assert.equal(state.value.unread,0);
  const replacement=notice(3,date+1000);state.now+=1000;
  restarted.sync(snapshot([replacement],[otp,numbers,replacement]));
  assert.equal(state.value.unread,1);assert.equal(state.value.items.length,4,'Reusing a Windows ID with a new creation time creates another row');
  assert.throws(()=>restarted.read('made-up'));
  restarted.access(true,{...allowed,status:'denied'});assert(!fs.existsSync(file));assert.equal(state.value.items.length,0);
});

test('old, forged and excess items are dropped; encryption errors never cause plaintext fallback',t=>{
  const {inbox,state,file}=fixture(t);
  const many=Array.from({length:115},(_,i)=>notice(i,date-i));
  inbox.access(true,allowed);
  inbox.sync({...snapshot(many),items:[...many,notice(200,date-8*86400000),notice(201,date+3000),{...notice(202),id:'invalid'}]});
  assert.equal(state.value.items.length,100);assert.equal(state.value.items.at(-1).id,many[99].id);
  state.now+=8*86400000;inbox.sync(snapshot([]));
  assert.equal(state.value.items.length,0);
  inbox.access(false,allowed);state.available=false;inbox.access(true,allowed);
  inbox.sync(snapshot([notice(700,state.now)]));
  assert.equal(state.value.unread,1);assert.equal(state.errors.length,1);assert(!fs.existsSync(file));
});

test('Duet, Messages, and WhatsApp use source identity; arbitrary content and GatedDuet do not impersonate providers',()=>{
  const link={app:'Phone Link',packageFamily:'Microsoft.YourPhone_8wekyb3d8bbwe'};
  for(const attribution of ['Claude Duet','com.anthropic.aibo'])assert.equal(sourceOf({...link,attribution}).source,'claude-duet');
  for(const [attribution,label] of [['Messages','Messages'],['com.google.android.apps.messaging','Messages'],['com.whatsapp','WhatsApp'],['com.google.android.gm','Gmail']]){
    assert.deepEqual(sourceOf({...link,attribution}),{source:'phone-link',app:label});
  }
  assert.equal(sourceOf({app:'Claude Duet'}).source,'claude-duet');
  assert.equal(sourceOf({...link,title:'Claude Duet',body:'Claude Duet says hello'}).app,'Phone Link');
  assert.equal(sourceOf({app:'GatedDuet',attribution:'Claude Duet'}).source,'windows');
  assert.equal(sourceOf({app:'Claude'}).source,'windows');
});

test('app shortcuts survive an encrypted restart and remain derived from attributed source metadata',t=>{
  const {inbox,state,make}=fixture(t);
  const mail=notice(23,date,{app:'Phone Link',attribution:'Gmail',packageFamily:'Microsoft.YourPhone_8wekyb3d8bbwe'});
  const other=notice(24,date,{app:'Gmail',provider:'gmail',title:'Gmail',body:'https://mail.google.com.fake.test'});
  inbox.access(true,allowed);inbox.sync(snapshot([mail,other]));
  assert.equal(state.value.items.find(row=>row.id===mail.id).provider,'gmail');
  assert.equal(state.value.items.find(row=>row.id===other.id).provider,undefined);
  const restored=make();restored.access(true,allowed);restored.sync(snapshot([],[mail,other]));
  assert.equal(state.value.items.find(row=>row.id===mail.id).provider,'gmail');
  assert.equal(state.value.items.find(row=>row.id===other.id).provider,undefined);
});

test('each current code remains independently copyable from its inbox row after previews end',async t=>{
  const {inbox,state,make,file,protection}=fixture(t);
  const {runAction}=require('../desktop/notification-actions.cjs');
  const first=notice(1,date,{title:'Example Bank',body:'Your verification code is 003456.'});
  const second=notice(2,date,{title:'Messages',body:'G-982137 is your Google verification code.'});
  const third=notice(3,date,{title:'Sign in',body:'Use 73-15-49 to verify your account.'});
  const all=[first,second,third];
  const copy=(box,id)=>runAction('notifications.copyCode',{id},{previews:{active:null},inbox:box,allowed:true,writePrivate:async value=>value});
  inbox.access(true,allowed);inbox.sync(snapshot(all));
  for(const [i,code] of ['003456','982137','731549'].entries()){
    assert.equal(await copy(inbox,all[i].id),code);
    assert(state.value.items.find(x=>x.id===all[i].id).canCopyCode);
    assert(!JSON.stringify(state.value).includes(code));
    assert(!protection.decryptString(fs.readFileSync(file)).includes(code));
  }
  const restarted=make();restarted.access(true,allowed);restarted.sync(snapshot(all));
  assert.equal(await copy(restarted,first.id),'003456');
  restarted.sync(snapshot([],[second,third]));
  await assert.rejects(copy(restarted,first.id));assert.equal(await copy(restarted,third.id),'731549');
  restarted.access(true,{...allowed,previewAllowed:false});assert.equal(restarted.codeFor(third.id),null);
});
test('an updated Windows item replaces its content and preserves read state',t=>{
  const {state,inbox}=fixture(t);const item=notice(8,date,{title:'Phone Link',body:''});
  inbox.access(true,allowed);inbox.sync(snapshot([item]));inbox.read(item.id);
  const full='First line\nSecond line. '+ 'Longer message. '.repeat(35);
  inbox.sync(snapshot([{...item,title:'Maya',body:full}]));
  assert.equal(state.value.items.length,1);assert.equal(state.value.items[0].body,full.trim());assert(state.value.items[0].read);
});
