'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {MirrorRouter,commands} = require('../desktop/mirror-router.cjs');

function fixture(options = {}) {
  const island = {};
  const published = [];
  let restriction = null;
  const router = new MirrorRouter({
    directory: __dirname, getIsland: () => island, widgets: {windows: () => []},
    captureRestriction: () => restriction, publish: state => published.push(state), ...options
  });
  return {router, island, published, protect: reason => { restriction = reason; }};
}

const discovered = '192.168.1.27:41230';
function quickFixture(options = {}) {
  const events = [];
  const f = fixture({reveal:()=>events.push('reveal'),ui:type=>events.push(type),...options});
  f.router.host.views.set(f.island,{present:false});
  f.router.host.start = async (window,id) => { events.push(['start',window,id]); };
  f.router.mirror.resolveWireless = async ({address}) => {
    events.push(['resolve',address]);
    return {wireless:{phase:'connected',address:discovered}};
  };
  return {...f,events};
}

test('phone button opens the surface first, then starts one verified connection without a manual scan', async () => {
  const {router,island,events} = quickFixture();
  router.mirror.listDevices = () => assert.fail('competing scan');
  await router.command('mirror.quickOpen',{},island);
  assert.equal(router.state.wireless.phase,'discovering');
  await router.command('mirror.scan',{},island);
  await router.command('mirror.quickOpen',{},island);
  assert.deepEqual(events,['reveal','openMirror','reveal','openMirror']);
  await router.command('mirror.present',{value:true},island);
  await router.command('mirror.present',{value:true},island);
  assert.deepEqual(events.slice(4),[['resolve',undefined],['start',island,discovered]]);
});

test('the detached mirror is raised and reused by the header while a stream is live', async () => {
  const widget={widgetView:'mirror',show(){},focus(){}};
  const {router,island,events} = quickFixture({widgets:{windows:()=>[widget]}});
  router.state.phase='live';
  await router.command('mirror.quickOpen',{},island);
  assert.deepEqual(events,[]);
  assert.equal(router.quick,undefined);
});

test('leaving, quitting or enabling protection during discovery prevents a late screen from opening', async () => {
  for (const cause of ['leave','dispose','protect']) {
    const {router,island,events,protect} = quickFixture();
    let found;
    router.mirror.resolveWireless=()=>new Promise(resolve=>{found=resolve;});
    await router.command('mirror.quickOpen',{},island);
    const finding=router.command('mirror.present',{value:true},island);
    assert.equal(typeof found,'function');
    if(cause==='leave')await router.command('mirror.present',{value:false},island);
    if(cause==='dispose')await router.dispose();
    if(cause==='protect')protect('Hide Notch is on');
    found({wireless:{phase:'connected',address:discovered}});
    await finding;
    assert.deepEqual(events,['reveal','openMirror']);
    if(cause==='protect')assert.equal(router.state.wireless.error,'Hide Notch is on');
  }
});

test('the chooser accepts only a current candidate in its visible phone panel', async () => {
  const {router,island,events}=quickFixture();
  const choice={address:discovered,name:'Android phone'};
  router.update({...router.state,wireless:{phase:'choosing',address:null,error:'',choices:[choice]}});
  await assert.rejects(router.command('mirror.quickSelect',choice,island),/current list/);
  await router.command('mirror.present',{value:true},island);
  await assert.rejects(router.command('mirror.quickSelect',{address:'192.168.1.3:40211'},island),/current list/);
  await router.command('mirror.quickSelect',choice,island);
  assert.deepEqual(events,[['resolve',discovered],['start',island,discovered]]);
});

test('the same endpoint can acquire an identity on upgrade without exposing the serial to renderer subscribers', () => {
  const saved=[],identity={guid:'adb-unit123-one',serial:'unit123',name:'Test phone'};
  const {router,published}=fixture({restoredEndpoint:discovered,rememberEndpoint:(...values)=>saved.push(values)});
  for (let i=0;i<2;i++)router.update({...router.state,wireless:{phase:'connected',address:discovered,identity}});
  assert.deepEqual(saved,[[discovered,identity]]);
  assert.ok(published.every(state=>!JSON.stringify(state).includes('unit123')));
});

test('private neighbor changes are saved without exposing MAC or interface details to renderer subscribers', () => {
  const saved = [], identity = { guid: 'adb-unit123-one', serial: 'unit123', name: 'Test phone' };
  const neighbor = { mac: '02:11:22:33:44:55', interfaceGuid: '1234567890abcdef1234567890abcdef', learnedAt: Date.now() };
  const f = fixture({ restoredEndpoint: discovered, restoredIdentity: identity, rememberEndpoint: (...values) => saved.push(values) });
  const publish = value => f.router.update({ ...f.router.state, wireless: { phase: 'connected', address: discovered, identity: value } });
  publish({ ...identity, neighbor }); publish({ ...identity, neighbor });
  const renewed = { ...identity, neighbor: { ...neighbor, learnedAt: neighbor.learnedAt + 1 } }; publish(renewed);
  assert.deepEqual(saved, [[discovered, { ...identity, neighbor }], [discovered, renewed]]);
  for (const state of f.published) { assert.ok(!JSON.stringify(state).includes(neighbor.mac)); assert.ok(!JSON.stringify(state).includes(neighbor.interfaceGuid)); assert.equal(state.wireless?.identity, undefined); }
});

test('a capture-protected host never starts a native phone screen', async () => {
  const f = fixture();
  f.protect('Capture protection is active.');
  let starts = 0;
  f.router.host.start = async () => { starts++; };
  await assert.rejects(f.router.command('mirror.start', {id:'phone'}, f.island), /protection/);
  assert.equal(starts, 0);
  f.protect(null);
  await f.router.command('mirror.start', {id:'phone'}, f.island);
  assert.equal(starts, 1);
});

test('Wi-Fi actions require the visible phone panel and its current top-level host', async () => {
  const widget = {widgetView:'mirror'};
  const f = fixture({widgets:{windows:()=>[widget]}});
  const pairing = {address:'192.168.1.42:37117',code:'034562'};
  const endpoint = {address:'192.168.1.42:41231'};
  const calls = [];
  const phases={pairWireless:'paired',connectWireless:'connected',cancelWireless:'idle',disconnectWireless:'disconnected'};
  for (const [method,phase] of Object.entries(phases))
    f.router.mirror[method] = async args => { calls.push([method,args]); return {wireless:{phase},privateResult:pairing}; };
  for (const name of ['mirror.pair','mirror.connect','mirror.cancel','mirror.disconnect']) assert.ok(commands.includes(name));
  await assert.rejects(f.router.command('mirror.pair',pairing,{}),/Open Phone mirror/);
  await assert.rejects(f.router.command('mirror.pair',pairing,f.island),/open phone widget/);
  await assert.rejects(f.router.command('mirror.connect',endpoint,widget),/Open Phone mirror/);
  assert.equal(calls.length,0);
  f.router.host.views.set(widget,{present:true});
  assert.equal(await f.router.command('mirror.pair',pairing,widget),undefined);
  await f.router.command('mirror.connect',endpoint,widget);
  await f.router.command('mirror.disconnect',endpoint,widget);
  assert.deepEqual(calls,[['pairWireless',pairing],['connectWireless',endpoint],['disconnectWireless',endpoint]]);
  assert.ok(!JSON.stringify(f.published).includes(pairing.code));
});

test('leaving during Wi-Fi pairing cancels that operation and releases the panel', async () => {
  const f = fixture(), view = {present:true};
  f.router.host.views.set(f.island,view);
  let finish;
  f.router.mirror.pairWireless = () => new Promise(resolve => {finish = resolve;});
  f.router.mirror.cancelWireless = () => finish({wireless:{phase:'idle'}});
  const pending = f.router.command('mirror.pair',{address:'192.168.1.42:42001',code:'073221'},f.island);
  await assert.rejects(f.router.command('mirror.connect',{address:'192.168.1.42:42002'},f.island),/cancel the current/);
  await f.router.command('mirror.present',{value:false},f.island);
  await assert.rejects(pending,/canceled/);
  assert.equal(view.present,false);
  assert.equal(f.router.wirelessOwner,null);
});

test('a declined Android pairing request stays on the pairing step',async()=>{
  const f=fixture();
  f.router.host.views.set(f.island,{present:true});
  f.router.mirror.pairWireless=async()=>({wireless:{phase:'error',error:'Pairing failed. Check the pairing code.'}});
  await assert.rejects(f.router.command('mirror.pair',{address:'192.168.1.8:42001',code:'721804'},f.island),/Pairing failed/);
  assert.equal(f.router.state.lastWirelessAddress,undefined);
});

test('only confirmed connection addresses are remembered for the next launch', () => {
  const remembered=[], previous='192.168.0.9:40555', pair='192.168.0.10:40556', address='192.168.0.10:41127';
  const f=fixture({restoredEndpoint:previous,rememberEndpoint:value=>remembered.push(value)});
  const update=(phase,address)=>f.router.update({...f.router.state,wireless:{phase,address,error:''}});
  for (const phase of ['pairing','paired','error']) update(phase,pair);
  assert.equal(f.router.state.lastWirelessAddress,previous);
  update('connecting',address);
  update('connected',address);
  update('connected',address);
  assert.equal(f.router.state.lastWirelessAddress,address);
  assert.deepEqual(remembered,[address]);
});

test('enabling capture protection hides video before stopping and explains the interruption', async () => {
  const f = fixture(), events = [];
  f.router.host.owner = f.island;
  f.router.mirror.native = {hide: () => events.push('hidden')};
  f.router.host.stop = async () => { events.push('stop'); f.router.host.owner = null; };
  f.protect('Capture protection is active.');
  f.router.protect();
  assert.deepEqual(events, ['hidden','stop']);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.router.state.error, 'Capture protection is active.');
});

test('quit waits for setup to drain and never scans or publishes after disposal', async () => {
  const f = fixture();
  let release;
  const events = [];
  f.router.tools.ensure = () => new Promise(resolve => { release = resolve; });
  f.router.tools.cancel = () => events.push('cancel');
  f.router.mirror.dispose = async () => events.push('dispose');
  f.router.mirror.listDevices = async () => events.push('scan');
  const first = f.router.install();
  assert.equal(f.router.install(), first);
  const count = f.published.length;
  const closing = f.router.dispose().then(() => events.push('done'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['cancel','dispose']);
  release();
  await closing;
  assert.deepEqual(events, ['cancel','dispose','done']);
  assert.equal(f.published.length, count);
});
