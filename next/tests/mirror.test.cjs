'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { AndroidMirror, parseDevices, usbSerial, scrcpyArguments, toolEnvironment } = require('../desktop/mirror.cjs');
const kit = { adb: 'C:/fixture/adb.exe', scrcpy: 'C:/fixture/scrcpy.exe', server: 'C:/fixture/scrcpy-server', version: '5.0.1' };
const ready = 'List of devices attached\r\nABC123 device product:foo model:Pixel_9 device:tokay transport_id:7\r\n';

class Host extends EventEmitter {
  constructor(id) { super(); this.id = id; this.visible = true; this.minimized = false; this.destroyed = false; this.webContents = { getZoomFactor: () => 1 }; }
  getNativeWindowHandle() { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(this.id)); return b; }
  isDestroyed() { return this.destroyed; } isVisible() { return this.visible; } isMinimized() { return this.minimized; }
}
function fixture(options = {}) {
  const actions = [], calls = [], children = [], states = [];
  const native = {
    found: true, visible: false,
    find: identity => { actions.push(['find', identity]); return native.found ? 42n : 0n; },
    adopt: (hwnd, identity, parent) => actions.push(['adopt', hwnd, identity, parent]),
    attach: parent => actions.push(['attach', parent]),
    layout: (bounds, opts) => { native.visible = bounds.visible && opts.visible; actions.push(['layout', bounds, opts]); return bounds; },
    hide: () => { native.visible = false; actions.push(['hide']); },
    close: () => { native.visible = false; actions.push(['close']); },
    release: () => { native.visible = false; actions.push(['release']); },
    snapshot: () => ({ visible: native.visible })
  };
  const run = async (...args) => { calls.push(args); return ready; };
  const launch = (...args) => {
    calls.push(['launch', ...args]);
    const child = new EventEmitter(); child.pid = 456 + children.length; child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
    child.kill = () => { child.killed = true; child.emit('exit', 0); return true; };
    children.push(child); return child;
  };
  const instance = new AndroidMirror({ tools: { inspect: async () => kit }, native, run, launch, wait: async () => {}, onUpdate: state => states.push(state), ...options });
  return { instance, native, actions, calls, children, states, host: new Host(100) };
}

test('device parser accepts authorized USB serials and reports unauthorized USB without exposing network devices', () => {
  const devices = parseDevices(ready + '192.168.1.6:5555 device model:Remote\nemulator-5554 device model:emulator\nadb-abc._adb-tls-connect._tcp device model:remote\nWAIT unauthorized transport_id:4\nOFF offline\n* daemon started successfully\n');
  assert.deepEqual(devices, [{ id: 'ABC123', name: 'Pixel 9', status: 'device', transport: 'usb' }, { id: 'WAIT', name: 'WAIT', status: 'unauthorized', transport: 'usb' }, { id: 'OFF', name: 'OFF', status: 'offline', transport: 'usb' }]);
  for (const value of ['--tcpip=192.168.1.1', '', 'serial with spaces', ';echo', 'abc\n', 'emulator-5554', '192.168.2.2:5555', 'foo-adb-tls-connect']) assert.equal(usbSerial(value), false);
});

test('launch arguments are fixed, USB-selected, letterboxed, quiet and do not change the phone power or clipboard', () => {
  const args = scrcpyArguments('ABC123', 'YutaMirror-' + 'a'.repeat(32));
  for (const expected of ['--serial=ABC123', '--no-audio', '--no-power-on', '--no-clipboard-autosync', '--no-mouse-hover', '--render-fit=letterbox', '--no-window-aspect-ratio-lock']) assert.ok(args.includes(expected));
  assert.ok(!args.some(a => /tcpip|kill-adb|power-off|record=|turn-screen-off|stay-awake/.test(a)));
  assert.throws(() => scrcpyArguments('x:5555', 'YutaMirror-' + 'a'.repeat(32)));
  assert.throws(() => scrcpyArguments('ABC123', 'Someone else'));
  assert.equal(toolEnvironment(kit).ADB_SERVER_SOCKET, undefined);
  assert.equal(toolEnvironment(kit).ADB, kit.adb);
});

test('Wi-Fi endpoints and discovered aliases use the smaller stream while USB retains full detail', () => {
  const title = 'YutaMirror-' + 'a'.repeat(32);
  for (const [device, size, bitrate, smooth, buffer] of [
    ['ABC123', 1600, '8M', true, 0],
    ['192.168.1.7:42100', 1024, '2500K', true, 32],
    ['192.168.1.7:42100', 1024, '2500K', false, 0],
    ['100.78.1.3:43000', 1024, '2500K', true, 32],
    ['adb-ABC123-abcdef._adb-tls-connect._tcp', 1024, '2500K', true, 32]
  ]) {
    const args = scrcpyArguments(device, title, smooth);
    for (const value of [`--serial=${device}`, `--max-size=${size}`, `--video-bit-rate=${bitrate}`, '--max-fps=60', `--video-buffer=${buffer}`]) {
      assert.deepEqual(args.filter(arg => arg.split('=')[0] === value.split('=')[0]), [value]);
    }
  }
});

test('ADB uses its default local server and strips inherited remote endpoints and executable overrides', () => {
  const env = toolEnvironment(kit, { PATH: 'fixture', ADB_SERVER_SOCKET: 'tcp:example.invalid:5037', android_adb_server_port: '5038', ANDROID_ADB_SERVER_ADDRESS: 'example.invalid', ANDROID_SERIAL: '192.168.0.1:5555', Adb: 'wrong.exe', adb_mdns: '1', Adb_Mdns_Auto_Connect: 'all', SCRCPY_SERVER_PATH: 'wrong-server' });
  assert.equal(env.PATH, 'fixture'); assert.equal(env.ADB, kit.adb); assert.equal(env.SCRCPY_SERVER_PATH, kit.server);
  assert.equal(env.ADB_MDNS_AUTO_CONNECT, '0');
  assert.equal(env.ADB_MDNS, '0');
  for (const key of ['ADB_SERVER_SOCKET', 'android_adb_server_port', 'ANDROID_ADB_SERVER_ADDRESS', 'ANDROID_SERIAL', 'Adb', 'adb_mdns', 'Adb_Mdns_Auto_Connect']) assert.equal(env[key], undefined);
});

test('missing tools stay missing and do not invoke ADB or provisioning', async () => {
  const f = fixture({ tools: { inspect: async () => null, ensure: () => assert.fail('No implicit install') } });
  assert.equal((await f.instance.listDevices()).phase, 'missing');
  assert.equal((await f.instance.start({ id: 'ABC123', host: f.host })).phase, 'missing');
  assert.equal(f.calls.length, 0); await f.instance.dispose();
});

test('start rechecks authorization and never launches unauthorized or absent devices', async () => {
  const f = fixture({ run: async () => 'ABC123 unauthorized\n' });
  const state = await f.instance.start({ id: 'ABC123', host: f.host });
  assert.equal(state.phase, 'error'); assert.match(state.error, /Authorize USB debugging/); assert.equal(f.children.length, 0);
  await f.instance.dispose();
});

test('live session is matched by PID and random title; viewport, hide and host transfer preserve the same child', async () => {
  const f = fixture();
  f.instance.setBounds({ x: 20, y: 60, width: 200, height: 270, visible: true });
  const state = await f.instance.start({ id: 'ABC123', host: f.host });
  assert.equal(state.phase, 'live'); assert.equal(state.activeDevice, 'ABC123');
  const identity = f.actions.find(a => a[0] === 'find')[1];
  assert.equal(identity.pid, 456); assert.match(identity.title, /^YutaMirror-[a-f0-9]{32}$/);
  assert.equal(f.native.visible, true);
  f.host.visible = false; f.host.emit('hide'); assert.equal(f.native.visible, false);
  f.host.visible = true; f.host.emit('show'); assert.equal(f.native.visible, true);
  const next = new Host(200); f.instance.attach(next); assert.equal(f.native.visible, false); assert.equal(f.host.listenerCount('closed'), 0);
  f.instance.setBounds({ x: 8, y: 30, width: 350, height: 500, visible: true });
  assert.equal(f.native.visible, true); assert.equal(f.children.length, 1);
  next.destroyed = true; next.emit('closed'); await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.children[0].killed, true); assert.equal(f.instance.snapshot().phase, 'idle'); assert.equal(next.listenerCount('resize'), 0);
  await f.instance.dispose();
});

test('stop during tool inspection cancels startup before any device command', async () => {
  let inspected; const pending = new Promise(resolve => { inspected = resolve; });
  const f = fixture({ tools: { inspect: () => pending } });
  const starting = f.instance.start({ id: 'ABC123', host: f.host }); await Promise.resolve();
  await f.instance.stop(); inspected(kit); await starting;
  assert.equal(f.calls.length, 0); assert.equal(f.instance.snapshot().phase, 'idle'); await f.instance.dispose();
});

test('stop immediately after start invalidates startup synchronously', async () => {
  const f = fixture(); const starting = f.instance.start({ id: 'ABC123', host: f.host }); await f.instance.stop(); await starting;
  assert.equal(f.children.length, 0); assert.equal(f.instance.snapshot().phase, 'idle'); await f.instance.dispose();
});

test('a late missing-tools result cannot overwrite stopped or disposed state', async () => {
  let resolve; const pending = new Promise(done => { resolve = done; });
  const f = fixture({ tools: { inspect: () => pending } }); const checking = f.instance.listDevices();
  await f.instance.dispose(); resolve(null); await checking;
  assert.equal(f.instance.snapshot().phase, 'idle'); assert.equal(f.calls.length, 0);
});

test('moving to a different host during tool inspection keeps the new host through launch', async () => {
  let resolve; const pending = new Promise(done => { resolve = done; });
  const f = fixture({ tools: { inspect: () => pending } }); const next = new Host(999);
  const starting = f.instance.start({ id: 'ABC123', host: f.host }); await Promise.resolve();
  f.instance.attach(next); f.instance.setBounds({ x: 1, y: 2, width: 150, height: 250, visible: true }); resolve(kit);
  await starting; assert.equal(f.instance.host, next);
  assert.equal(f.actions.find(a => a[0] === 'adopt')[3].readBigUInt64LE(), 999n);
  f.host.destroyed = true; f.host.emit('closed'); assert.equal(f.instance.snapshot().phase, 'live');
  await f.instance.dispose();
});

test('immediate host transfer before startup awaits and a close during device scan remain race-safe', async () => {
  let devices; const pending = new Promise(done => { devices = done; });
  const f = fixture({ run: () => pending }), next = new Host(998);
  const starting = f.instance.start({ id: 'ABC123', host: f.host }); f.instance.attach(next);
  await Promise.resolve(); await Promise.resolve(); assert.equal(f.instance.host, next);
  next.destroyed = true; next.emit('closed'); devices(ready); await starting;
  assert.equal(f.children.length, 0); assert.equal(f.instance.snapshot().phase, 'idle'); await f.instance.dispose();
});

test('native window disappearance stops the owned process even before it emits exit', async () => {
  const f = fixture(); await f.instance.start({ id: 'ABC123', host: f.host });
  f.native.layout = () => null; f.instance.sync(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.children[0].killed, true); assert.equal(f.instance.snapshot().phase, 'error'); assert.equal(f.instance.timer, null);
  await f.instance.dispose();
});

test('timeout terminates only the owned process and returns an actionable error', async () => {
  let tick = 0; const f = fixture({ now: () => tick += 20, startupTimeout: 60 }); f.native.found = false;
  const state = await f.instance.start({ id: 'ABC123', host: f.host });
  assert.equal(state.phase, 'error'); assert.match(state.error, /Timed out/); assert.equal(f.children[0].killed, true);
  assert.ok(!f.calls.some(c => JSON.stringify(c).includes('kill-server'))); await f.instance.dispose();
});

test('a disconnect closes native ownership and does not restart the device', async () => {
  const f = fixture(); await f.instance.start({ id: 'ABC123', host: f.host });
  f.children[0].emit('exit', 1); await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.instance.snapshot().phase, 'error'); assert.equal(f.instance.snapshot().activeDevice, null);
  assert.equal(f.children.length, 1); assert.equal(f.instance.timer, null); await f.instance.dispose();
});

test('malformed geometry and destroyed hosts fail before launching', async () => {
  const f = fixture(); assert.throws(() => f.instance.setBounds({ x: NaN, y: 0, width: 20, height: 20 }), /Invalid/);
  f.host.destroyed = true; await assert.rejects(f.instance.start({ id: 'ABC123', host: f.host }), /host/);
  assert.equal(f.children.length, 0); await f.instance.dispose();
});
