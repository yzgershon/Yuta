'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {NotificationPreviews}=require('../desktop/notifications.cjs');
const {providerOf,verificationCode,runAction}=require('../desktop/notification-actions.cjs');
const {readPublicClipboard}=require('../desktop/clipboard-sequence.cjs');

const phoneLink='Microsoft.YourPhone_8wekyb3d8bbwe';
function fixture(extra={}) {
  let now=1700000000000;
  const previews=new NotificationPreviews(()=>{},()=>now),calls=[];
  const item={id:'341:'+now,app:'Messages',packageFamily:phoneLink,attribution:'com.google.android.apps.messaging',createdAt:now,title:'Example',body:'Hello',...extra};
  previews.enable(true);previews.accept(item);previews.tick('show');
  const inbox={visible:true,synced:true,items:[],read:id=>calls.push(['read',id])};
  const ports={previews,inbox,allowed:true,writePrivate:async text=>calls.push(['clipboard',text]),open:async url=>calls.push(['open',url]),hasWhatsApp:()=>false};
  return {previews,ports,inbox,calls,item,later:()=>now+=10000,action:(name,args)=>runAction('notifications.'+name,{id:item.id,...args},ports)};
}

test('only a unique numeric challenge with an explicit label is copyable',()=>{
  for(const code of ['0123','012345','01234567','012 345','012-345'])
    assert.equal(verificationCode('Verification code','Your code is '+code+'.'),code.replace(/[ -]/g,''));
  assert.equal(verificationCode('Verification code 048216','Your code is 048216'), '048216');
  for(const text of ['Your balance is 190224','Code review 048216','Verification code 123456 or 234567','New message: call +12345678901'])
    assert.equal(verificationCode('',text),null);
});
test('copy is local, explicit, tied to the current unexpired preview and never sourced from a renderer argument',async()=>{
  const t=fixture({title:'Your sign-in code',body:'048216'});
  assert.deepEqual(t.calls,[]);assert.equal(t.previews.active.code,'048216');
  await t.action('copyCode',{code:'222222'});assert.deepEqual(t.calls,[['clipboard','048216']]);
  t.later();t.inbox.items.push({...t.item,title:'Verification code',body:''});
  await assert.rejects(t.action('copyCode'));assert.equal(t.calls.length,1);
});
test('trusted source identity gates app shortcuts; copied content, sender names and arbitrary URLs cannot select a destination',async()=>{
  assert.equal(providerOf({app:'WhatsApp',title:'Google Messages',attribution:'WhatsApp',packageFamily:'fixture'}),null);
  assert.equal(providerOf({app:'Phone Link',attribution:'com.samsung.android.messaging',packageFamily:phoneLink}),null);
  const t=fixture({attribution:'com.google.android.gm',body:'https://untrusted.invalid'});
  await t.action('openApp',{url:t.item.body});assert.deepEqual(t.calls,[['open','https://mail.google.com/mail/']]);
  const unknown=fixture({attribution:'Unknown'});await assert.rejects(unknown.action('openApp'));assert.deepEqual(unknown.calls,[]);
});
test('draft survives the five-second toast; its explicit handoff only copies and opens the app',async()=>{
  const t=fixture();
  await t.action('compose',{open:true});assert.equal(t.previews.active.composing,true);t.later();t.previews.tick('show');
  assert(t.previews.active);assert.deepEqual(t.calls,[]);
  await assert.rejects(t.action('continueDraft',{text:'  '}));
  await t.action('continueDraft',{text:'  Fixture draft  '});
  assert.deepEqual(t.calls,[['clipboard','Fixture draft'],['open','https://messages.google.com/web/']]);assert.equal(t.previews.active,null);
});
test('WhatsApp opens its registered app or the fixed web destination; denials and mail prevent draft writes',async()=>{
  const t=fixture({packageFamily:'5319275A.WhatsAppDesktop_cv1g1gvanyjgm'});
  t.ports.hasWhatsApp=()=>true;t.ports.open=async url=>{t.calls.push(url);if(url==='whatsapp://')throw Error();};
  await t.action('openApp');assert.deepEqual(t.calls,['whatsapp://','https://web.whatsapp.com/']);
  const mail=fixture({attribution:'Gmail'});await assert.rejects(mail.action('continueDraft',{text:'test'}));assert.deepEqual(mail.calls,[]);
  const denied=fixture({title:'Verification code',body:'048216'});denied.ports.allowed=false;
  await assert.rejects(denied.action('copyCode'));await assert.rejects(denied.action('openApp'));assert.deepEqual(denied.calls,[]);
});
test('system-marked private clipboard entries and racing reads stay out of Yuta history',async()=>{
  let sequence=1,marked=true,reads=0;
  const port={sequence:()=>sequence,isPrivate:()=>marked,read:async()=>{reads++;return 'local fixture';}};
  assert.equal(await readPublicClipboard(port),null);assert.equal(reads,0);
  marked=false;assert.equal(await readPublicClipboard(port),'local fixture');
  assert.equal(await readPublicClipboard({...port,read:async()=>{sequence++;return 'replaced entry';}}),null);
  assert.equal(await readPublicClipboard({...port,read:async()=>{marked=true;return 'private';}}),null);
});

test('copy handles contextual and grouped codes and ignores competing incidental numbers',()=>{
  for(const [subject,body,expected] of [
    ['40404','Your Instagram code is 000472.','000472'],
    ['Messages','G-098765 is your Google verification code.','098765'],
    ['Login','Your one-time code: AC25F7','AC25F7'],
    ['Bank','Use 73-15-49 to verify your account.','731549'],
    ['Message','１２３４５６ is your sign-in code.','123456'],
    ['Messages','Use 123456 to sign in. This was for the account ending in 3456.','123456'],
    ['Message','Your OTP is hidden on this device.',null],
    ['Event','The event starts in 2026.',null],
  ])assert.equal(verificationCode(subject,body),expected);
});
test('unattributed Phone Link chats require a named app on handoff and never send a message',async()=>{
  const t=fixture({app:'Phone Link',attribution:''});
  await t.action('compose',{open:true});
  await assert.rejects(t.action('continueDraft',{text:'Hi'}));
  await assert.rejects(t.action('continueDraft',{text:'Hi',destination:'https://arbitrary.invalid'}));
  await t.action('continueDraft',{text:'Hi',destination:'messages'});
  assert.deepEqual(t.calls,[['clipboard','Hi'],['open','https://messages.google.com/web/']]);
});
test('an in-place update adds the code to the visible toast without replaying a dismissed toast',()=>{
  const t=fixture({title:'Security alert',body:''});
  const expiry=t.previews.active.expires;
  t.previews.accept({...t.item,body:'Your sign-in code is 667744.'});
  assert.equal(t.previews.active.code,'667744');assert.equal(t.previews.active.expires,expiry);
  t.previews.dismiss(t.item.id);t.previews.accept(t.item);t.previews.tick('show');
  assert.equal(t.previews.active,null);assert.equal(t.previews.queue.length,0);
});
