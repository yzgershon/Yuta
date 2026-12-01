'use strict';
// The mirror publishes only the decoded video size that scrcpy logs (`INFO: Texture: WxH`), so the notch and widget can
// frame the native view at the phone's real aspect ratio and follow rotation. No other output is read or relayed.
const test = require('node:test'), assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { AndroidMirror, textureSize } = require('../desktop/mirror.cjs');
const kit = { adb: 'C:/fixture/adb.exe', scrcpy: 'C:/fixture/scrcpy.exe', server: 'C:/fixture/scrcpy-server', version: '5.0.1' };
const ready = 'List of devices attached\r\nABC123 device product:foo model:Pixel_9 device:tokay transport_id:7\r\n';

class Host extends EventEmitter {
  constructor(id) { super(); this.id = id; this.visible = true; this.minimized = false; this.destroyed = false; this.webContents = { getZoomFactor: () => 1 }; }
  getNativeWindowHandle() { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(this.id)); return b; }
  isDestroyed() { return this.destroyed; } isVisible() { return this.visible; } isMinimized() { return this.minimized; }
}
function fixture(options = {}) {
  const children = [], states = [];
  const native = {
    found: true, visible: false,
    find: () => native.found ? 42n : 0n, adopt() {}, attach() {},
    layout: (bounds, opts) => { native.visible = bounds.visible && opts.visible; return bounds; },
    hide: () => { native.visible = false; }, close: () => { native.visible = false; }, release: () => { native.visible = false; },
    snapshot: () => ({ visible: native.visible })
  };
  const launch = () => {
    const child = new EventEmitter(); child.pid = 456 + children.length; child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
    child.kill = () => { child.killed = true; child.emit('exit', 0); return true; };
    children.push(child); return child;
  };
  const instance = new AndroidMirror({ tools: { inspect: async () => kit }, native, run: async () => ready, launch, wait: async () => {}, onUpdate: state => states.push(state), ...options });
  return { instance, native, children, states, host: new Host(100) };
}

test('texture lines from both renderers parse; anything else, or implausible sizes, is ignored', () => {
  assert.deepEqual(textureSize('INFO: Texture: 1080x2340'), { width: 1080, height: 2340 });
  assert.deepEqual(textureSize('INFO: Texture (D3D11VA): 240x400\r'), { width: 240, height: 400 });
  assert.deepEqual(textureSize('  Texture: 1600x736  '), { width: 1600, height: 736 });
  for (const line of ['', 'INFO: Renderer: direct3d', 'INFO: Device: [Google] Pixel 9', 'WARN: Texture: 100x200', 'INFO: Texture: 0x0',
    'INFO: Texture: 8x400', 'INFO: Texture: 2000x100', 'INFO: Texture: 99999x99999', 'INFO: Texture (two words): 100x200',
    'INFO: Texture: 100x200 extra', 'INFO: Texture: -100x200', 'INFO: Texture: 1e3x2e3', 'prefix INFO: Texture: 100x200'])
    assert.equal(textureSize(line), null, line);
});

test('the size is published while starting, survives going live, follows rotation once each, and clears when stopped', async () => {
  const f = fixture();
  f.native.found = false;
  let polls = 0;
  f.instance.wait = async () => {
    const child = f.children[0];
    if (child && polls++ === 0) {
      // Split across chunks and CRLF, interleaved with unrelated INFO lines.
      child.stderr.emit('data', Buffer.from('INFO: Renderer: direct3d\r\nINFO: Textu'));
      child.stderr.emit('data', Buffer.from('re (D3D11VA): 1080x2340\r\nINFO: other\r\n'));
      assert.equal(f.instance.snapshot().phase, 'starting');
      assert.deepEqual(f.instance.snapshot().video, { width: 1080, height: 2340 });
      f.native.found = true;
    }
  };
  const live = await f.instance.start({ id: 'ABC123', host: f.host });
  assert.equal(live.phase, 'live'); assert.deepEqual(live.video, { width: 1080, height: 2340 });

  const before = f.states.length;
  f.children[0].stdout.emit('data', 'INFO: Texture: 2340x1080\n');
  assert.deepEqual(f.instance.snapshot().video, { width: 2340, height: 1080 });
  assert.equal(f.states.length, before + 1);
  f.children[0].stdout.emit('data', 'INFO: Texture: 2340x1080\n');
  assert.equal(f.states.length, before + 1, 'an unchanged size is not re-published');

  const published = f.instance.snapshot(); published.video.width = 1;
  assert.equal(f.instance.snapshot().video.width, 2340, 'snapshots are copies');

  await f.instance.stop();
  assert.equal(f.instance.snapshot().phase, 'idle'); assert.equal(f.instance.snapshot().video, null);
  const after = f.states.length;
  f.children[0].stderr.emit('data', 'INFO: Texture: 736x1600\n');
  assert.equal(f.instance.snapshot().video, null, 'a stopped session cannot publish');
  assert.equal(f.states.length, after);
  await f.instance.dispose();
});

test('a new start clears the previous size, and a disconnect error does not keep it', async () => {
  const f = fixture();
  await f.instance.start({ id: 'ABC123', host: f.host });
  f.children[0].stderr.emit('data', 'INFO: Texture: 736x1600\n');
  assert.deepEqual(f.instance.snapshot().video, { width: 736, height: 1600 });
  f.children[0].emit('exit', 1); await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.instance.snapshot().phase, 'error'); assert.equal(f.instance.snapshot().video, null);

  let sawStartingWithoutVideo = false;
  const onUpdate = f.instance.onUpdate;
  f.instance.onUpdate = state => { if (state.phase === 'starting') sawStartingWithoutVideo ||= state.video === null; onUpdate(state); };
  await f.instance.start({ id: 'ABC123', host: f.host });
  assert.equal(sawStartingWithoutVideo, true); assert.equal(f.instance.snapshot().video, null);
  await f.instance.dispose();
});

test('unterminated output is bounded and cannot glue onto the next texture line', async () => {
  const f = fixture();
  await f.instance.start({ id: 'ABC123', host: f.host });
  const session = f.instance.session;
  f.children[0].stdout.emit('data', 'x'.repeat(20000));
  assert.ok(session.partial.stdout.length <= 512);
  f.children[0].stdout.emit('data', 'INFO: Texture: 736x1600\n');
  assert.equal(f.instance.snapshot().video, null, 'the glued line is not a texture line');
  f.children[0].stdout.emit('data', 'INFO: Texture: 736x1600\n');
  assert.deepEqual(f.instance.snapshot().video, { width: 736, height: 1600 });
  assert.ok(session.log.length <= 4096);
  await f.instance.dispose();
});
