'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {MirrorRouter} = require('../desktop/mirror-router.cjs');

function fixture() {
  const island = {};
  const published = [];
  let restriction = null;
  const router = new MirrorRouter({
    directory: __dirname, getIsland: () => island, widgets: {windows: () => []},
    captureRestriction: () => restriction, publish: state => published.push(state)
  });
  return {router, island, published, protect: reason => { restriction = reason; }};
}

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
