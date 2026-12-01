'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { MirrorNative, viewportBounds, handle, windowsApi } = require('../desktop/mirror-native.cjs');

test('viewport converts DIP exactly once and clips negative or overflowing bounds', () => {
  assert.deepEqual(viewportBounds({ x: 10.5, y: 20, width: 100, height: 180, visible: true }, { width: 900, height: 600 }, 2), { x: 21, y: 40, width: 200, height: 360, visible: true });
  assert.deepEqual(viewportBounds({ x: -10, y: 20, width: 100, height: 800, visible: true }, { width: 180, height: 300 }, 2), { x: 0, y: 40, width: 180, height: 260, visible: true });
  assert.equal(viewportBounds({ x: 1000, y: 0, width: 30, height: 30, visible: true }, { width: 200, height: 200 }, 1).visible, false);
  assert.throws(() => viewportBounds({ x: 0, y: 0, width: -1, height: 5 }, { width: 200, height: 200 }), /Invalid/);
  const b = Buffer.alloc(8); b.writeBigUInt64LE(42n); assert.equal(handle(b), 42n);
});

// No desktop control, screen input, physical device, visible window or ADB. Two
// hidden STATIC hosts and an owned hidden test window exercise real user32 calls.
test('Win32 owned popup preserves top-level rendering, clip, hidden input, transfer and cleanup', { skip: process.platform !== 'win32' }, () => {
  const api = windowsApi(), title = 'YutaMirror-' + require('node:crypto').randomBytes(16).toString('hex');
  const create = (name, width, height) => handle(api.create(0, 'STATIC', name, 0x80000000, -30000, -30000, width, height, 0, 0, 0, null));
  const first = create('Yuta mirror hidden test host A', 900, 600), second = create('Yuta mirror hidden test host B', 600, 800), child = create(title, 320, 480);
  assert.ok(first && second && child);
  const native = new MirrorNative();
  try {
    assert.equal(native.find({ pid: process.pid + 100000, title }), 0n);
    assert.equal(native.find({ pid: process.pid, title }), child);
    assert.throws(() => native.adopt(child, { pid: process.pid + 100000, title }, first), /identity/);
    native.adopt(child, { pid: process.pid, title }, first);
    assert.equal(handle(api.getParent(child)), first);
    assert.equal(handle(api.getWindow(child, 4)), first);
    assert.equal(BigInt(api.getLong(child, -16)) & 0x40000000n, 0n, 'SDL must not be a child of a layered Chromium window');
    assert.equal(BigInt(api.getLong(child, -16)) & 0x80000000n, 0x80000000n);
    assert.equal(native.snapshot().mode, 'owned-popup');
    const scale = api.dpi(first) / 96;
    const bounds = native.layout({ x: 20, y: 40, width: 180, height: 250, visible: true });
    assert.equal(bounds.visible, false); assert.equal(api.visible(child), false);
    assert.equal(api.enabled(child), false);
    const r = {}; api.client(child, r); assert.equal(r.right, Math.round(180 * scale)); assert.equal(r.bottom, Math.round(250 * scale));
    const clip = api.rectRegion(0, 0, 0, 0), clipRect = {};
    try { assert.notEqual(api.readRegion(child, clip), 0); api.regionBox(clip, clipRect); assert.deepEqual(clipRect, { left: 0, top: 0, right: r.right, bottom: r.bottom }); } finally { api.deleteObject(clip); }
    // Simulate a client-driven rotation resize; host rectangle must be restored.
    api.position(child, 0, 0, 0, 400, 200, 0x0014);
    native.layout({ x: 20, y: 40, width: 180, height: 250, visible: true }); api.client(child, r);
    assert.equal(r.right, Math.round(180 * scale)); assert.equal(r.bottom, Math.round(250 * scale));
    native.attach(second); assert.equal(handle(api.getParent(child)), second); assert.equal(api.visible(child), false);
    native.layout({ x: 5000, y: 5000, width: 300, height: 300, visible: true }); assert.equal(native.snapshot().bounds.visible, false);
    native.release(); assert.equal(native.snapshot(), null);
  } finally { for (const hwnd of [child, first, second]) if (api.valid(hwnd)) api.destroy(hwnd); }
  assert.equal(api.valid(child), false); assert.equal(api.valid(first), false); assert.equal(api.valid(second), false);
});

test('Win32 owned popup stays immediately above its host and below unrelated covering windows', { skip: process.platform !== 'win32' }, () => {
  const api = windowsApi(), title = 'YutaMirror-' + require('node:crypto').randomBytes(16).toString('hex');
  const create = name => handle(api.create(0, 'STATIC', name, 0x80000000, -30000, -30000, 800, 600, 0, 0, 0, null));
  const owner = create('Yuta hidden stacking host'), other = create('Yuta hidden stacking cover'), video = create(title), native = new MirrorNative();
  try {
    native.adopt(video, { pid: process.pid, title }, owner);
    api.position(other, 0, 0, 0, 0, 0, 0x0013);
    api.position(owner, other, 0, 0, 0, 0, 0x0013);
    api.position(video, 0, 0, 0, 0, 0, 0x0213);
    native.layout({ x: 12, y: 24, width: 300, height: 200, visible: false });
    assert.equal(handle(api.getWindow(owner, 3)), video);
    let cursor = video, coverAbove = false;
    for (let count = 0; count < 1000 && cursor; count++) { cursor = handle(api.getWindow(cursor, 3)); if (cursor === other) { coverAbove = true; break; } }
    assert.equal(coverAbove, true, 'Covering windows must remain above the owned video');
    assert.equal(api.visible(video), false); assert.equal(api.enabled(video), false);
    native.release();
  } finally { for (const hwnd of [video, other, owner]) if (api.valid(hwnd)) api.destroy(hwnd); }
});

test('Win32 adopts and transfers a hidden window from a separate owned process', { skip: process.platform !== 'win32', timeout: 15000 }, async () => {
  const { spawn } = require('node:child_process');
  const api = windowsApi(), title = 'YutaMirror-' + require('node:crypto').randomBytes(16).toString('hex');
  const code = `
    const {windowsApi,handle}=require(${JSON.stringify(require.resolve('../desktop/mirror-native.cjs'))});
    const api=windowsApi(), k=require('koffi'), u=k.load('user32.dll');
    const peek=u.func('bool __stdcall PeekMessageW(void*,uintptr_t,uint32,uint32,uint32)');
    const translate=u.func('bool __stdcall TranslateMessage(void*)');
    const dispatch=u.func('intptr_t __stdcall DispatchMessageW(void*)');
    const hwnd=handle(api.create(0,'STATIC',process.env.YUTA_TEST_WINDOW_TITLE,0x80000000,-30000,-30000,320,480,0,0,0,null));
    if(!hwnd)process.exit(2);
    const message=Buffer.alloc(64), timer=setInterval(()=>{let count=0;while(count++<100&&peek(message,0,0,0,1)){translate(message);dispatch(message);}},5);
    process.stdin.resume();process.stdin.on('end',()=>{clearInterval(timer);api.destroy(hwnd);process.exit(0);});
    process.stdout.write(JSON.stringify({handle:String(hwnd),pid:process.pid})+'\\n');
  `;
  const child = spawn(process.execPath, ['-e', code], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, YUTA_TEST_WINDOW_TITLE: title } });
  const first = handle(api.create(0, 'STATIC', 'Yuta hidden cross-process host A', 0x80000000, -30000, -30000, 1000, 800, 0, 0, 0, null));
  const second = handle(api.create(0, 'STATIC', 'Yuta hidden cross-process host B', 0x80000000, -30000, -30000, 800, 1000, 0, 0, 0, null));
  const native = new MirrorNative(); let ready, exited = false;
  child.once('exit', () => { exited = true; });
  try {
    ready = await new Promise((resolve, reject) => {
      let output = '', stderr = ''; const deadline = setTimeout(() => reject(new Error('Hidden child window timed out: ' + stderr)), 8000);
      child.stderr.on('data', chunk => { stderr += chunk; });
      child.once('error', error => { clearTimeout(deadline); reject(error); });
      child.once('exit', code => { clearTimeout(deadline); if (!output.includes('\n')) reject(new Error('Hidden child exited ' + code + ': ' + stderr)); });
      child.stdout.on('data', chunk => { output += chunk; if (output.includes('\n')) { clearTimeout(deadline); resolve(JSON.parse(output.split('\n')[0])); } });
    });
    const hwnd = native.find({ pid: child.pid, title }); assert.equal(String(hwnd), ready.handle);
    native.adopt(hwnd, { pid: child.pid, title }, first);
    native.layout({ x: 30, y: 50, width: 240, height: 360, visible: true });
    assert.equal(handle(api.getParent(hwnd)), first); assert.equal(api.visible(hwnd), false);
    native.attach(second); native.layout({ x: 12, y: 24, width: 300, height: 180, visible: true });
    assert.equal(handle(api.getParent(hwnd)), second); assert.equal(api.visible(hwnd), false);
    const rect = {}; api.client(hwnd, rect);
    assert.equal(rect.right, Math.round(300 * api.dpi(second) / 96)); assert.equal(rect.bottom, Math.round(180 * api.dpi(second) / 96));
    native.release();
  } finally {
    child.stdin.end();
    if (!exited) await Promise.race([new Promise(resolve => child.once('exit', resolve)), new Promise(resolve => setTimeout(resolve, 1500))]);
    if (!exited) child.kill();
    for (const hwnd of [first, second]) if (api.valid(hwnd)) api.destroy(hwnd);
  }
  if (ready) assert.equal(api.valid(BigInt(ready.handle)), false);
});
