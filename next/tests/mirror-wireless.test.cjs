'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), { EventEmitter } = require('node:events');
const { AndroidMirror, parseDevices, scrcpyArguments, toolEnvironment } = require('../desktop/mirror.cjs');
const { wirelessAddress, isWirelessAddress, wirelessCommand, wirelessFailure, wirelessErrorMessage } = require('../desktop/mirror-wireless.cjs');
const kit = { adb: 'C:/fixture/adb.exe', scrcpy: 'C:/fixture/scrcpy.exe', server: 'C:/fixture/scrcpy-server' };
const endpoint = '192.168.1.20:37123', pairing = '192.168.1.20:41001', secret = '654321';
const rows = `USB1 device model:Pixel_USB\n${endpoint} device model:Pixel_WiFi\n192.168.1.99:41111 device model:Other\n`;
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture(options = {}) {
  const calls = [], states = [], children = [];
  const host = new EventEmitter(); Object.assign(host, { getNativeWindowHandle: () => Buffer.alloc(8), isDestroyed: () => false, isVisible: () => true, isMinimized: () => false });
  const native = { find: () => 42n, adopt() {}, attach() {}, layout: rect => rect, hide() {}, close() {}, release() {} };
  const instance = new AndroidMirror({ tools: { inspect: async () => kit }, native, wait: async () => {}, run: async (file, args) => { calls.push([file, args]); return rows; }, wirelessRun: async (file, args, opts, input) => { calls.push([file, args, { hasSecret: input === secret, aborted: opts.signal.aborted }]); return args[0] === 'pair' ? `Enter pairing code: Successfully paired to ${args[1]} [guid=fixture]\n` : `connected to ${args[1]}\n`; }, launch: () => { const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.pid = 1; child.kill = () => { child.emit('exit', 0); children.push('killed'); }; children.push(child); return child; }, onUpdate: state => states.push(state), ...options });
  return { instance, calls, states, children, host };
}

test('wireless address accepts canonical private IPs with explicit ports and rejects unrelated targets', () => {
  assert.equal(wirelessAddress('192.168.1.20:05555'), '192.168.1.20:5555');
});

test('endpoint validation covers IPv4, private IPv6, scope and unsafe endpoint shapes', () => {
  for (const value of [endpoint, '10.0.0.2:1', '172.31.10.2:65535', '100.64.0.1:37125', '100.127.255.254:37125', '169.254.1.1:37125', '169.254.254.254:37125', '[fd00::1234]:33333', '[fe80::1234%12]:33333']) assert.equal(wirelessAddress(value), value);
  assert.equal(wirelessAddress('[FD00:0000::1234]:33333'), '[fd00::1234]:33333');
  for (const value of ['127.0.0.1:5037', '0.0.0.0:5555', '8.8.8.8:5555', '172.32.0.1:5555', '224.0.0.1:1', '100.63.255.255:37125', '100.128.0.1:37125', '169.254.0.1:37125', '169.254.255.1:37125', '[::1]:5037', '[2001:4860::1]:5555', '[::ffff:192.168.1.1]:5555', 'phone.local:37123', '--tcpip=x', '192.168.1.20', '192.168.1.20:0', '192.168.1.20:65536', '192.168.1.20:5555\n', ' 192.168.1.20:5555', '192.168.1.20:5555;whoami', '192.168.001.020:5555', null]) assert.throws(() => wirelessAddress(value));
  assert.equal(isWirelessAddress('anything'), false);
});

test('device list shows only USB and explicitly allowed Wi-Fi endpoints', () => {
  assert.deepEqual(parseDevices(rows).map(d => d.transport), ['usb']);
  const devices = parseDevices(rows, new Set([endpoint]));
  assert.deepEqual(devices.map(d => [d.id, d.transport]), [['USB1', 'usb'], [endpoint, 'wifi']]);
  assert.ok(scrcpyArguments(endpoint, 'YutaMirror-' + 'a'.repeat(32)).includes(`--serial=${endpoint}`));
});

test('pairing uses separate port without auto-connect or retaining a code', async () => {
  const f = fixture(); const result = await f.instance.pairWireless({ address: pairing, code: secret });
  assert.equal(result.wireless.phase, 'paired'); assert.equal(result.wireless.address, pairing);
  assert.equal(f.calls.length, 1); assert.deepEqual(f.calls[0][1], ['pair', pairing]); assert.equal(f.calls[0][2].hasSecret, true);
  assert.equal(f.instance.allowedWireless.size, 0); assert.ok(!JSON.stringify(f.states).includes(secret));
  assert.equal(f.children.length, 0); await f.instance.dispose();
});

test('invalid pairing codes are rejected before inspection or any command', async () => {
  const f = fixture({ tools: { inspect: () => assert.fail('Must not inspect') } });
  for (const code of ['123', 123456, '123456\n', 'abcdef', '--help']) assert.throws(() => f.instance.pairWireless({ address: pairing, code }), /six-digit/);
  assert.equal(f.calls.length, 0); await f.instance.dispose();
});

test('successful explicit connect verifies the selected endpoint and enables mirror startup', async () => {
  const f = fixture(); await assert.rejects(f.instance.start({ id: endpoint, host: f.host }), /connected through Yuta/);
  const result = await f.instance.connectWireless({ address: endpoint });
  assert.equal(result.wireless.phase, 'connected'); assert.equal(result.devices.length, 2);
  assert.equal((await f.instance.start({ id: endpoint, host: f.host })).phase, 'live');
  assert.equal(f.children.length, 1); await f.instance.dispose();
});

test('restored endpoint allows existing authorized connection but never connects automatically', async () => {
  const f = fixture({ restoredEndpoint: endpoint });
  const state = await f.instance.listDevices(); assert.equal(state.devices.find(d => d.id === endpoint).transport, 'wifi');
  assert.ok(f.calls.every(call => call[1][0] === 'devices')); assert.equal(state.wireless.phase, 'idle');
  await f.instance.dispose();
});

test('stale saved endpoint and mDNS device names cannot widen allowed devices', async () => {
  const f = fixture({ restoredEndpoint: 'adb-a._adb-tls-connect._tcp' }); await f.instance.listDevices();
  assert.equal(f.instance.allowedWireless.size, 0); assert.equal(f.instance.snapshot().devices.length, 1); await f.instance.dispose();
});

test('ADB success without an online selected device stays error and removes newly admitted endpoint', async () => {
  const f = fixture({ run: async () => 'USB1 device\n' });
  const result = await f.instance.connectWireless({ address: endpoint });
  assert.equal(result.wireless.phase, 'error'); assert.equal(f.instance.allowedWireless.size, 0);
  assert.equal(f.children.length, 0); await f.instance.dispose();
});

test('command errors and output never expose pairing credentials or command diagnostics', async () => {
  const f = fixture({ wirelessRun: async () => { throw new Error(`Command failed: pair ${secret} private-guid`); } });
  const result = await f.instance.pairWireless({ address: pairing, code: secret });
  assert.equal(result.wireless.phase, 'error'); assert.ok(!JSON.stringify(f.states).includes(secret)); assert.ok(!JSON.stringify(f.states).includes('private-guid'));
  await f.instance.dispose();
});

test('wrong-target success response does not authorize pairing or mirroring', async () => {
  const f = fixture({ wirelessRun: async () => 'Successfully paired to 192.168.1.99:41001\n' });
  assert.equal((await f.instance.pairWireless({ address: pairing, code: secret })).wireless.phase, 'error');
  f.instance.wirelessRun = async () => 'connected to 192.168.1.99:37123\n';
  assert.equal((await f.instance.connectWireless({ address: endpoint })).wireless.phase, 'error');
  assert.equal(f.instance.allowedWireless.size, 0); await f.instance.dispose();
});

test('missing tools provide setup guidance without provisioning or connecting', async () => {
  const f = fixture({ tools: { inspect: async () => null } });
  assert.match((await f.instance.connectWireless({ address: endpoint })).wireless.error, /Install the Android mirror tools/);
  assert.equal(f.calls.length, 0); await f.instance.dispose();
});

test('cancel during tool verification never runs pairing and leaves USB mirror alive', async () => {
  const f = fixture(); await f.instance.start({ id: 'USB1', host: f.host });
  let resolve; f.instance.tools.inspect = () => new Promise(done => { resolve = done; });
  const pairingOperation = f.instance.pairWireless({ address: pairing, code: secret });
  f.instance.cancelWireless(); resolve(kit); await pairingOperation;
  assert.equal(f.instance.snapshot().phase, 'live'); assert.equal(f.instance.snapshot().wireless.phase, 'idle');
  assert.equal(f.children.length, 1); assert.ok(!f.calls.some(call => call[1][0] === 'pair')); await f.instance.dispose();
});

test('in-flight cancellation aborts only owned wireless client and ignores late success', async () => {
  let signal, resolve; const f = fixture({ wirelessRun: (file, args, opts) => { signal = opts.signal; return new Promise(done => { resolve = done; }); } });
  const first = f.instance.connectWireless({ address: endpoint }); await tick();
  await assert.rejects(f.instance.connectWireless({ address: '192.168.1.21:37124' }), /current wireless/);
  f.instance.cancelWireless(); assert.equal(signal.aborted, true); resolve(`connected to ${endpoint}\n`); await first;
  assert.equal(f.instance.snapshot().wireless.phase, 'idle'); assert.equal(f.instance.allowedWireless.size, 0); await f.instance.dispose();
});

test('dispose cancels pending pair and prevents late state publication', async () => {
  let resolve; const f = fixture({ wirelessRun: () => new Promise(done => { resolve = done; }) });
  const pending = f.instance.pairWireless({ address: pairing, code: secret }); await tick(); await f.instance.dispose();
  const count = f.states.length; resolve(`Successfully paired to ${pairing}`); await pending;
  assert.equal(f.states.length, count); assert.equal(f.instance.snapshot().wireless.phase, 'idle');
});

test('explicit Wi-Fi disconnect stops only matching mirror and never all ADB devices', async () => {
  let connected = true;
  const f = fixture({ restoredEndpoint: endpoint, run: async () => connected ? rows : 'USB1 device\n', wirelessRun: async (file, args) => { assert.deepEqual(args, ['disconnect', endpoint]); connected = false; return `disconnected ${endpoint}`; } });
  await f.instance.start({ id: endpoint, host: f.host });
  const state = await f.instance.disconnectWireless({ address: endpoint });
  assert.equal(state.phase, 'idle'); assert.equal(state.wireless.phase, 'disconnected'); assert.equal(f.instance.allowedWireless.size, 0);
  assert.equal(f.children.at(-1), 'killed'); await f.instance.dispose();
});

test('disconnecting Wi-Fi preserves a different active USB mirror', async () => {
  let connected = true;
  const f = fixture({ restoredEndpoint: endpoint, run: async () => connected ? rows : 'USB1 device\n', wirelessRun: async () => { connected = false; return 'disconnected'; } });
  await f.instance.start({ id: 'USB1', host: f.host }); await f.instance.disconnectWireless({ address: endpoint });
  assert.equal(f.instance.snapshot().phase, 'live'); assert.equal(f.children.length, 1); await f.instance.dispose();
});

test('unapproved endpoint disconnect cannot affect a shared ADB connection', async () => {
  const f = fixture(); assert.throws(() => f.instance.disconnectWireless({ address: endpoint }), /connected through Yuta/);
  assert.equal(f.calls.length, 0); await f.instance.dispose();
});

test('device disappearance reports disconnected without reconnecting', async () => {
  const f = fixture(); await f.instance.connectWireless({ address: endpoint }); f.instance.run = async () => 'USB1 device\n';
  await f.instance.listDevices(); assert.equal(f.instance.snapshot().wireless.phase, 'disconnected');
  assert.equal(f.calls.filter(call => call[1][0] === 'connect').length, 1); await f.instance.dispose();
});

test('stdin runner sends code only to pipe and emits bounded sanitized errors', async () => {
  let launched, input;
  const launch = (file, args, options) => { launched = { file, args, options }; const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.stdin = new EventEmitter(); child.stdin.end = data => { input = data; queueMicrotask(() => { child.stdout.emit('data', Buffer.from('Successfully paired')); child.emit('close', 0); }); }; child.kill = () => {}; return child; };
  const result = await wirelessCommand(kit.adb, ['pair', pairing], { timeout: 1000, env: {} }, secret, launch);
  assert.equal(input, secret + '\n'); assert.equal(result, 'Successfully paired'); assert.ok(!JSON.stringify(launched).includes(secret));
  assert.equal(launched.options.windowsHide, true); assert.equal(launched.options.shell, undefined);
  const env = toolEnvironment(kit, { ADB_TRACE: 'all', adb_trace: 'sockets', PATH: 'safe' }); assert.equal(env.ADB_TRACE, undefined); assert.equal(env.adb_trace, undefined);
});

test('stdin runner abort kills only its child and never includes code in failure', async () => {
  const controller = new AbortController(); let killed = 0;
  const launch = () => { const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.stdin = new EventEmitter(); child.stdin.end = () => {}; child.kill = () => { killed++; }; return child; };
  const pending = wirelessCommand(kit.adb, ['pair', pairing], { signal: controller.signal, timeout: 1000 }, secret, launch);
  controller.abort(); await assert.rejects(pending, error => error.name === 'AbortError' && !error.message.includes(secret)); assert.equal(killed, 1);
});

test('stdin runner bounds an unexpectedly large response without echoing it', async () => {
  let killed = 0;
  const launch = () => { const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.stdin = new EventEmitter(); child.stdin.end = () => queueMicrotask(() => child.stdout.emit('data', Buffer.from(secret.repeat(3000)))); child.kill = () => { killed++; }; return child; };
  await assert.rejects(wirelessCommand(kit.adb, ['pair', pairing], { timeout: 1000 }, secret, launch), error => /Unexpected response/.test(error.message) && !error.message.includes(secret));
  assert.equal(killed, 1);
});

test('new operation can follow canceled request while late old completion cannot overwrite it', async () => {
  let resolve; const f = fixture({ wirelessRun: () => new Promise(done => { resolve = done; }) });
  const old = f.instance.pairWireless({ address: pairing, code: secret }); await tick();
  f.instance.cancelWireless(); f.instance.wirelessRun = async () => `connected to ${endpoint}\n`;
  await f.instance.connectWireless({ address: endpoint }); resolve(`Successfully paired to ${pairing}`); await old;
  assert.equal(f.instance.snapshot().wireless.phase, 'connected'); assert.equal(f.instance.snapshot().wireless.address, endpoint); await f.instance.dispose();
});

test('cancel or dispose during candidate validation cannot admit the endpoint', async () => {
  for (const dispose of [false, true]) {
    let resolve; const f = fixture({ run: () => new Promise(done => { resolve = done; }) });
    const pending = f.instance.connectWireless({ address: endpoint }); await tick();
    assert.equal(f.instance.allowedWireless.has(endpoint), false);
    if (dispose) await f.instance.dispose(); else f.instance.cancelWireless();
    resolve(rows); await pending;
    assert.equal(f.instance.allowedWireless.has(endpoint), false);
    assert.ok(!f.instance.snapshot().devices.some(device => device.id === endpoint));
    if (!dispose) await f.instance.dispose();
  }
});

test('synthetic RFC6598 endpoint pairs, validates, mirrors and restores without automatic connection', async () => {
  // TEST DATA only: never use a personal phone address or pairing credential.
  const shared = '100.78.23.41:37125', sharedPair = '100.78.23.41:41001';
  const sharedRows = `USB1 device model:Fixture_USB\n${shared} device model:Fixture_Shared\n`;
  assert.equal(wirelessAddress('100.78.23.41:03712'), '100.78.23.41:3712');
  const f = fixture({ run: async () => sharedRows });
  assert.equal((await f.instance.pairWireless({ address: sharedPair, code: secret })).wireless.phase, 'paired');
  assert.equal((await f.instance.connectWireless({ address: shared })).wireless.phase, 'connected');
  assert.equal(f.instance.snapshot().devices.find(d => d.id === shared).transport, 'wifi');
  assert.equal((await f.instance.start({ id: shared, host: f.host })).phase, 'live');
  await f.instance.dispose();
  const restored = fixture({ restoredEndpoint: shared, run: async () => sharedRows });
  assert.equal((await restored.instance.listDevices()).devices.find(d => d.id === shared).transport, 'wifi');
  assert.equal((await restored.instance.start({ id: shared, host: restored.host })).phase, 'live');
  assert.ok(!restored.calls.some(call => call[1][0] === 'pair' || call[1][0] === 'connect')); await restored.instance.dispose();
});

test('network failures retain actionable categories while hiding native details and pairing secrets', async () => {
  const cases = [
    ['cannot connect: actively refused it. (10061)', 'refused', /not accepting connections/],
    ['cannot connect: No route to host (10065)', 'unreachable', /unreachable from this PC/],
    ['cannot connect: connection timed out (10060)', 'timeout', /did not respond in time/],
    ['failed to authenticate to phone', 'authentication', /did not authorize/],
    ['Wrong password', 'code', /rejected the pairing code/],
    ['protocol fault: connection reset (10054)', 'interrupted', /closed before it completed/]
  ];
  for (const [native, reason, pattern] of cases) {
    const error = wirelessFailure(`${native}\n${secret} private-guid`, 'connect');
    assert.equal(error.wirelessReason, reason); assert.match(error.message, pattern); assert.ok(!error.message.includes(secret)); assert.ok(!error.message.includes('private-guid'));
    const f = fixture({ wirelessRun: async () => { throw error; } });
    const state = await f.instance.connectWireless({ address: endpoint }); assert.match(state.wireless.error, pattern); await f.instance.dispose();
  }
  assert.match(wirelessErrorMessage({ code: 'ETIMEDOUT' }, 'connect'), /did not respond in time/);
  assert.doesNotMatch(wirelessErrorMessage({ wirelessReason: 'unreachable' }, 'pair'), /pairing code|six-digit/);
});

test('ADB exit-zero connection refusal is classified rather than blamed on pairing', async () => {
  const f = fixture({ wirelessRun: async () => `cannot connect to ${endpoint}: target actively refused it (10061)` });
  const state = await f.instance.connectWireless({ address: endpoint }); assert.match(state.wireless.error, /not accepting connections at that port/);
  assert.equal(f.instance.allowedWireless.has(endpoint), false); await f.instance.dispose();
});

test('stdin runner classifies bounded stderr without returning raw secrets', async () => {
  const launch = () => { const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.stdin = new EventEmitter(); child.stdin.end = () => queueMicrotask(() => { child.stderr.emit('data', Buffer.from(`Connection refused (10061) ${secret}`)); child.emit('close', 1); }); child.kill = () => {}; return child; };
  await assert.rejects(wirelessCommand(kit.adb, ['pair', pairing], { timeout: 1000 }, secret, launch), error => error.wirelessReason === 'refused' && !error.message.includes(secret));
});
