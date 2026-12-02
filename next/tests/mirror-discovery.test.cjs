'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { parseMdns, normalizeIdentity, sameIdentity, matchesService, knownHostGuids, discoverWireless, windowsDiscovery } = require('../desktop/mirror-discovery.cjs');
const { AndroidMirror } = require('../desktop/mirror.cjs');
const kit = { adb: 'C:/fixture/adb.exe', scrcpy: 'C:/fixture/scrcpy.exe' };
const oldAddress = '192.168.1.20:37123', address = '100.78.23.41:39271';
const identity = { guid: 'adb-TEST_PHONE-a1b2c3', serial: 'TEST_PHONE', name: 'Test Phone' };
const other = { guid: 'adb-OTHER_PHONE-d4e5f6', serial: 'OTHER_PHONE', name: 'Other Phone' };
const candidate = { address, service: identity.guid, name: identity.guid.slice(4) };
const otherCandidate = { address: '192.168.1.21:41234', service: other.guid, name: other.guid.slice(4) };
function fixture(options = {}) {
  const calls = [], updates = [], online = new Set(options.online || [address, otherCandidate.address]);
  const mirror = new AndroidMirror({ tools: { inspect: async () => kit }, wait: async () => {},
    discovery: async () => [candidate], knownDiscovery: async () => [], knownHosts: async () => [identity.guid], neighbors: { learn: async () => null, recover: async () => null },
    run: async (_file, args) => {
      calls.push(args);
      if (args[0] === 'devices') return [...online].map(id => `${id} device model:Test_Phone`).join('\n') + '\nUSB1 device model:USB_Test\n';
      return args.at(-1) === 'persist.adb.wifi.guid' ? identity.guid + '\n' : identity.serial + '\n';
    }, wirelessRun: async (_file, args) => { calls.push(args); online.add(args[1]); return `connected to ${args[1]}\n`; }, onUpdate: value => updates.push(value), ...options });
  return { mirror, calls, updates };
}

test('mDNS parser keeps only advertised TLS connect services on allowed numeric local endpoints', () => {
  assert.deepEqual(parseMdns(`List of discovered mdns services\n${identity.guid} _adb-tls-connect._tcp ${address}\n${identity.guid} _adb-tls-connect._tcp ${address}\n${identity.guid} _adb-tls-pairing._tcp 192.168.1.20:40000\nadb-LEGACY _adb._tcp 192.168.1.20:5555\nadb-PUBLIC _adb-tls-connect._tcp 8.8.8.8:123\nadb-LOOP _adb-tls-connect._tcp 127.0.0.1:5037\nadb-DNS _adb-tls-connect._tcp phone.example:123\n`), [candidate]);
});

test('saved identity is bounded, sanitizes labels, and never matches merely a similar service name', () => {
  assert.deepEqual(normalizeIdentity({ ...identity, name: 'Test\0 Phone' }), identity);
  assert.equal(normalizeIdentity({ guid: '../file', serial: 'unknown' }), null);
  assert.equal(normalizeIdentity({ guid: 'not-an-adb-guid', serial: 'x;whoami' }), null);
  assert.equal(sameIdentity(identity, { ...identity }), true);
  assert.equal(sameIdentity(identity, { ...other, guid: identity.guid }), false);
  assert.equal(matchesService(identity, identity.guid + '._adb-tls-connect._tcp.local.'), true);
  assert.equal(matchesService(identity, 'adb-TEST_PHONE_EXTRA-a1b2c3'), false);
});

test('bounded ADB known-host protobuf reads identifiers without reading keys or altering files', () => {
  const field = text => { const bytes = Buffer.from(text); return Buffer.concat([Buffer.from([10, bytes.length]), bytes]); };
  const info = guid => { const bytes = field(guid); return Buffer.concat([Buffer.from([10, bytes.length]), bytes]); };
  assert.deepEqual(knownHostGuids(Buffer.concat([info(identity.guid), info(other.guid), info(identity.guid)])), [identity.guid, other.guid]);
  for (const bytes of [Buffer.from([10, 100]), Buffer.from([0]), Buffer.alloc(65537), Buffer.from([10, 3, 10, 100, 3])]) assert.deepEqual(knownHostGuids(bytes), []);
});

test('official ADB discovery is read-only and Windows DNS-SD fills a disabled shared server', async () => {
  const calls = [];
  const result = await discoverWireless({ tool: kit, env: { ADB_MDNS: '0' }, run: async (_file, args, opts) => { calls.push(args); assert.equal(opts.env.ADB_MDNS, '0'); return 'List of discovered mdns services\n'; }, nativeDiscovery: async () => { calls.push('native'); return [candidate]; } });
  assert.deepEqual(result, [candidate]); assert.deepEqual(calls, [['mdns', 'services'], 'native']);
  const fromAdb = await discoverWireless({ tool: kit, preferredServices: [identity.guid], run: async () => `${identity.guid} _adb-tls-connect._tcp ${address}`, nativeDiscovery: () => assert.fail('Already discovered') });
  assert.deepEqual(fromAdb, [candidate]);
});

test('discovery cancellation between ADB and Windows cannot start another query', async () => {
  const controller = new AbortController();
  await assert.rejects(discoverWireless({ tool: kit, signal: controller.signal, run: async () => { controller.abort(); return ''; }, nativeDiscovery: () => assert.fail('Canceled') }), { name: 'AbortError' });
});

test('one click resolves changed IP and port and verifies Android identity before allowing the mirror', async () => {
  const f = fixture({ restoredEndpoint: oldAddress, restoredIdentity: identity });
  const result = await f.mirror.resolveWireless();
  assert.equal(result.wireless.phase, 'connected'); assert.equal(result.wireless.address, address);
  assert.deepEqual(result.wireless.identity, identity); assert.equal(f.mirror.allowedWireless.has(address), true);
  assert.deepEqual(f.calls.filter(args => args[0] === 'connect'), [['connect', address]]);
  assert.ok(f.calls.some(args => args.join('|') === ['-s', address, 'shell', 'getprop', 'persist.adb.wifi.guid'].join('|')));
  assert.ok(!f.calls.some(args => ['kill-server', 'tcpip', 'pair'].includes(args[0])));
  await f.mirror.dispose();
});

test('known-host GUID migrates an older endpoint-only setup without entering an address again', async () => {
  const f = fixture({ restoredEndpoint: oldAddress }); const result = await f.mirror.resolveWireless();
  assert.equal(result.wireless.phase, 'connected'); assert.equal(result.wireless.address, address); assert.deepEqual(result.wireless.identity, identity);
  await f.mirror.dispose();
});

test('multiple paired phones require an explicit choice and unpaired advertisements are not dialed', async () => {
  const f = fixture({ discovery: async () => [candidate, otherCandidate, { address: '192.168.1.99:45678', service: 'adb-NOT_PAIRED-123abc' }], knownHosts: async () => [identity.guid, other.guid] });
  const choices = await f.mirror.resolveWireless(); assert.equal(choices.wireless.phase, 'choosing'); assert.equal(choices.wireless.choices.length, 2);
  assert.ok(!f.calls.some(args => args[0] === 'connect'));
  const result = await f.mirror.resolveWireless({ address }); assert.equal(result.wireless.phase, 'connected'); assert.deepEqual(result.wireless.identity, identity);
  await f.mirror.dispose();
});

test('saved identity selects only the remembered phone when other paired phones are nearby', async () => {
  const f = fixture({ restoredIdentity: identity, discovery: async () => [otherCandidate, candidate] });
  assert.equal((await f.mirror.resolveWireless()).wireless.address, address); assert.deepEqual(f.calls.filter(args => args[0] === 'connect'), [['connect', address]]);
  await f.mirror.dispose();
});

test('cached endpoint still works when multicast is unavailable, with identity verification', async () => {
  const f = fixture({ restoredEndpoint: oldAddress, restoredIdentity: identity, discovery: async () => { throw new Error('DNS unavailable'); } });
  const result = await f.mirror.resolveWireless(); assert.equal(result.wireless.phase, 'connected'); assert.equal(result.wireless.address, oldAddress);
  assert.deepEqual(result.wireless.identity, identity); await f.mirror.dispose();
});

test('a recycled endpoint or spoofed advertisement cannot replace the selected phone identity', async () => {
  const f = fixture({ restoredIdentity: identity, run: async (_file, args) => args[0] === 'devices' ? `${address} device model:Wrong_Phone\n` : args.at(-1) === 'persist.adb.wifi.guid' ? other.guid : other.serial });
  const result = await f.mirror.resolveWireless(); assert.equal(result.wireless.phase, 'error'); assert.match(result.wireless.error, /identity did not match/);
  assert.equal(f.mirror.allowedWireless.has(address), false); assert.deepEqual(result.wireless.identity, identity);
  await f.mirror.dispose();
});

test('failure to read identity does not admit a discovered phone, while explicit manual connect remains usable', async () => {
  const f = fixture({ run: async (_file, args) => { if (args[0] === 'devices') return `${address} device\n`; throw new Error('No getprop'); } });
  assert.equal((await f.mirror.resolveWireless()).wireless.phase, 'error'); assert.equal(f.mirror.allowedWireless.has(address), false);
  const manual = await f.mirror.connectWireless({ address }); assert.equal(manual.wireless.phase, 'connected'); assert.equal(manual.wireless.identity, null);
  await f.mirror.dispose();
});

test('cancel during discovery cannot connect, overwrite identity or affect an existing session', async () => {
  let resolve; const f = fixture({ restoredIdentity: identity, discovery: () => new Promise(done => { resolve = done; }) });
  const task = f.mirror.resolveWireless(); await new Promise(done => setImmediate(done)); f.mirror.cancelWireless(); resolve([candidate]);
  const result = await task; assert.equal(result.wireless.phase, 'idle'); assert.equal(f.calls.length, 0); assert.deepEqual(result.wireless.identity, identity);
  await f.mirror.dispose();
});

test('cancel during Android identity read cannot allow the endpoint or retain a late result', async () => {
  const resolvers = []; const f = fixture({ run: async (_file, args) => args[0] === 'devices' ? `${address} device\n` : new Promise(done => resolvers.push([args.at(-1), done])) });
  const task = f.mirror.resolveWireless(); await new Promise(done => setImmediate(done)); assert.equal(resolvers.length, 2); f.mirror.cancelWireless();
  for (const [property, done] of resolvers) done(property === 'ro.serialno' ? identity.serial : identity.guid);
  await task; assert.equal(f.mirror.allowedWireless.has(address), false); assert.equal(f.mirror.identity, null);
  await f.mirror.dispose();
});

test('expired choice, missing tools and no paired advertisements fail without dialing anything', async () => {
  const f = fixture(); assert.equal((await f.mirror.resolveWireless({ address })).wireless.phase, 'error'); assert.equal(f.calls.length, 0);
  f.mirror.tools.inspect = async () => null; assert.equal((await f.mirror.resolveWireless()).phase, 'missing'); assert.equal(f.calls.length, 0);
  f.mirror.tools.inspect = async () => kit; f.mirror.knownHosts = async () => []; assert.equal((await f.mirror.resolveWireless()).wireless.phase, 'choosing'); assert.ok(!f.calls.some(args => args[0] === 'connect'));
  await f.mirror.dispose();
});

test('disconnect retains remembered identity and returns detached snapshot copies', async () => {
  const f = fixture({ restoredIdentity: identity }); await f.mirror.resolveWireless();
  f.mirror.run = async () => ''; f.mirror.wirelessRun = async () => 'disconnected';
  const result = await f.mirror.disconnectWireless({ address }); assert.equal(result.wireless.phase, 'disconnected'); assert.deepEqual(result.wireless.identity, identity);
  result.wireless.identity.name = 'mutated'; assert.equal(f.mirror.snapshot().wireless.identity.name, identity.name); await f.mirror.dispose();
});

test('a still-authorized saved endpoint reconnects immediately without mDNS or dialing', async () => {
  const f = fixture({ online: [oldAddress], restoredEndpoint: oldAddress, restoredIdentity: identity, discovery: () => assert.fail('No discovery needed') });
  const result = await f.mirror.resolveWireless(); assert.equal(result.wireless.phase, 'connected'); assert.equal(result.wireless.address, oldAddress);
  assert.ok(f.calls.some(args => args.at(-1) === 'ro.serialno')); assert.ok(!f.calls.some(args => args[0] === 'connect')); await f.mirror.dispose();
});

test('one unknown advertisement is offered once for explicit choice and cancel clears it', async () => {
  const f = fixture({ knownHosts: async () => [] });
  const result = await f.mirror.resolveWireless(); assert.equal(result.wireless.phase, 'choosing'); assert.equal(result.wireless.choices.length, 1);
  assert.ok(!f.calls.some(args => args[0] === 'connect'));
  const canceled = f.mirror.cancelWireless(); assert.equal(canceled.wireless.phase, 'idle'); assert.deepEqual(canceled.wireless.choices, []); assert.deepEqual(f.mirror.wirelessChoices, []);
  await f.mirror.resolveWireless(); assert.equal((await f.mirror.resolveWireless({ address })).wireless.phase, 'connected'); await f.mirror.dispose();
});

test('the actively selected authorized USB phone bootstraps wireless identity without a known-host file', async () => {
  const f = fixture({ knownHosts: async () => [] }); f.mirror.state.activeDevice = 'USB1';
  const result = await f.mirror.resolveWireless(); assert.equal(result.wireless.phase, 'connected'); assert.equal(result.wireless.address, address);
  assert.ok(f.calls.some(args => args[0] === '-s' && args[1] === 'USB1')); await f.mirror.dispose();
});

test('authorized ADB mDNS alias bootstraps identity and remains the actual selected transport', async () => {
  const alias = identity.guid + '._adb-tls-connect._tcp', calls = [];
  const f = fixture({ knownHosts: async () => [], run: async (_file, args) => { calls.push(args); return args[0] === 'devices' ? `${alias} device model:Test_Phone\n` : args.at(-1) === 'persist.adb.wifi.guid' ? identity.guid : identity.serial; } });
  const result = await f.mirror.resolveWireless(); assert.equal(result.wireless.phase, 'connected'); assert.equal(result.devices[0].id, address); assert.equal(result.devices[0].adbSerial, alias);
  assert.equal((await f.mirror.listDevices()).devices[0].id, address); assert.ok(calls.some(args => args[1] === alias));
  await assert.rejects(f.mirror.start({ id: alias }), /authorized Android device/); await f.mirror.dispose();
});

test('vetted Android serial can verify its advertised GUID when the GUID property is unavailable', async () => {
  const f = fixture({ restoredIdentity: { ...identity, guid: '' }, run: async (_file, args) => args[0] === 'devices' ? `${address} device model:Test_Phone\n` : args.at(-1) === 'persist.adb.wifi.guid' ? '' : identity.serial });
  const result = await f.mirror.resolveWireless(); assert.equal(result.wireless.phase, 'connected'); assert.equal(result.wireless.identity.serial, identity.serial); assert.equal(result.wireless.identity.guid, identity.guid);
  f.mirror.discovery = () => assert.fail('Already connected'); assert.equal((await f.mirror.resolveWireless()).wireless.identity.guid, identity.guid); await f.mirror.dispose();
});

test('unreachable advertised address retries only another address of the same paired phone', async () => {
  const dialed = []; const f = fixture({ restoredIdentity: identity, discovery: async () => [candidate, { ...candidate, address: oldAddress }, otherCandidate],
    run: async (_file, args) => args[0] === 'devices' ? `${oldAddress} device model:Test_Phone\n` : args.at(-1) === 'persist.adb.wifi.guid' ? identity.guid : identity.serial,
    wirelessRun: async (_file, args) => { dialed.push(args[1]); if (args[1] === address) throw Object.assign(new Error('Unreachable'), { wirelessReason: 'unreachable' }); return `connected to ${args[1]}\n`; } });
  assert.equal((await f.mirror.resolveWireless()).wireless.phase, 'connected'); assert.deepEqual(dialed, [address, oldAddress]); await f.mirror.dispose();
});

test('authentication failure does not try other endpoints or request a pairing secret implicitly', async () => {
  const dialed = []; const f = fixture({ restoredIdentity: identity, discovery: async () => [candidate, { ...candidate, address: oldAddress }], wirelessRun: async (_file, args) => { dialed.push(args); throw Object.assign(new Error('Unpaired'), { wirelessReason: 'authentication' }); } });
  const result = await f.mirror.resolveWireless(); assert.equal(result.wireless.phase, 'error'); assert.match(result.wireless.error, /Pair it first/); assert.deepEqual(dialed, [['connect', address]]); await f.mirror.dispose();
});

test('Windows discovery fills a missing preferred service even when ADB lists an unrelated phone', async () => {
  const result = await discoverWireless({ tool: kit, preferredServices: [identity.guid], run: async () => `${other.guid} _adb-tls-connect._tcp ${otherCandidate.address}`, nativeDiscovery: async ({ preferredServices }) => { assert.deepEqual(preferredServices, [identity.guid]); return [candidate]; } });
  assert.equal(result.length, 2); assert.ok(result.some(row => row.service === identity.guid));
});

function fakeDns({ resolveNever = false, cancelHasCallback = true } = {}) {
  const encoded = new WeakMap(), callbacks = new Map(), pending = new Set(), calls = [], released = [], allocations = new Set(), operations = [], requestByCancel = new WeakMap(); let id = 1, insideCallback = false;
  const native = { pending, Request: 'request', Record: 'record', Instance: 'instance', Callback: 'callback' };
  native.koffi = { sizeof: () => 40, offsetof: () => 32, pointer: value => value,
    alloc: (type, count) => { const buffer = Buffer.alloc(type === 'char16_t' ? count * 2 : type === 'request' ? 40 : 8); allocations.add(buffer); return buffer; }, free: buffer => assert.equal(allocations.delete(buffer), true, 'allocation is freed exactly once'),
    register: callback => { const pointer = id++; callbacks.set(pointer, callback); return pointer; }, unregister: pointer => { released.push(pointer); callbacks.delete(pointer); },
    encode: (buffer, type, value) => { if (type === 'char16_t') value.forEach((unit, i) => buffer.writeUInt16LE(unit, i * 2)); else encoded.set(buffer, value); }, decode: (value, type, length) => typeof type === 'number' ? value.target : type === 'uint8' ? value : value };
  const fire = (request, status, pointer) => { insideCallback = true; try { callbacks.get(request.callback)(status, request.context, pointer); } finally { insideCallback = false; } };
  const begin = (mode, data, cancel) => {
    assert.equal(insideCallback, false, 'no dnsapi operation starts synchronously inside a callback');
    const request = encoded.get(data); requestByCancel.set(cancel, request); calls.push([mode, request.query.toString('utf16le').replace(/\0$/, '')]);
    operations.push({ mode, request });
    if (mode === 'browse') setImmediate(() => fire(request, 0, { type: 12, ttl: 120, length: 0, target: identity.guid + '._adb-tls-connect._tcp.local.', next: null }));
    else if (!resolveNever) setImmediate(() => fire(request, 0, { name: identity.guid + '._adb-tls-connect._tcp.local', ipv4: [100, 78, 23, 41], ipv6: null, port: 39271 }));
    return 9506;
  };
  native.browse = (data, cancel) => begin('browse', data, cancel); native.resolve = (data, cancel) => begin('resolve', data, cancel);
  const cancelFn = mode => ({ async: (cancel, complete) => { const request = requestByCancel.get(cancel); calls.push(['cancel', mode]); setImmediate(() => { if (mode === 'browse' && cancelHasCallback) fire(request, 1223, null); complete(null, 0); }); } });
  native.cancelBrowse = cancelFn('browse'); native.cancelResolve = cancelFn('resolve');
  native.freeRecords = () => calls.push(['freeRecords']); native.freeInstance = () => calls.push(['freeInstance']);
  return { native, calls, released, callbacks, allocations, operations, fire };
}

test('Windows DNS-SD defers advertised PTR resolution and frees native storage while retaining lifetime callbacks', async () => {
  const f = fakeDns(); const result = await windowsDiscovery({ native: f.native, timeout: 100 });
  assert.deepEqual(result, [candidate]); assert.deepEqual(f.calls.filter(call => ['browse', 'resolve'].includes(call[0])), [['browse', '_adb-tls-connect._tcp.local'], ['resolve', identity.guid + '._adb-tls-connect._tcp.local']]);
  await new Promise(done => setImmediate(() => setImmediate(done)));
  assert.equal(f.native.pending.size, 0); assert.equal(f.native.requests.size, 0); assert.equal(f.callbacks.size, 2); assert.equal(f.released.length, 0); assert.equal(f.allocations.size, 0);
  assert.equal(f.calls.filter(call => call[0] === 'freeRecords').length, 1); assert.equal(f.calls.filter(call => call[0] === 'freeInstance').length, 1);
});

test('Windows DNS-SD abort frees its own native storage after the cancellation call returns', async () => {
  const f = fakeDns(), controller = new AbortController();
  const promise = windowsDiscovery({ native: f.native, signal: controller.signal, timeout: 2000 }); controller.abort();
  await assert.rejects(promise, { name: 'AbortError' }); assert.equal(f.native.pending.size, 0);
  await new Promise(done => setImmediate(() => setImmediate(done)));
  assert.equal(f.native.pending.size, 0); assert.equal(f.native.requests.size, 0); assert.equal(f.callbacks.size, 2); assert.equal(f.allocations.size, 0); assert.equal(f.calls.filter(call => call[0] === 'resolve').length, 0);
});

test('repeated resolve results and late callbacks keep valid lifetime trampolines and free every result', async () => {
  const f = fakeDns({ resolveNever: true }), response = port => ({ name: identity.guid + '._adb-tls-connect._tcp.local', ipv4: [100, 78, 23, 41], ipv6: null, port });
  const task = windowsDiscovery({ native: f.native, timeout: 100 });
  await new Promise(done => setImmediate(() => setImmediate(done)));
  const request = f.operations.find(op => op.mode === 'resolve').request;
  f.fire(request, 0, response(39271)); f.fire(request, 0, response(39272));
  const result = await task; assert.equal(result.length, 2);
  await new Promise(done => setImmediate(() => setImmediate(done)));
  f.fire(request, 0, response(39273)); f.fire(request, 1223, null);
  assert.equal(f.calls.filter(call => call[0] === 'freeInstance').length, 3);
  assert.equal(f.native.requests.size, 0); assert.equal(f.callbacks.size, 2); assert.equal(f.allocations.size, 0);
});

test('forty unanswered resolves cancel without any final native callback and never exhaust discovery', async () => {
  const f = fakeDns({ resolveNever: true, cancelHasCallback: false });
  for (let i = 0; i < 40; i++) {
    const controller = new AbortController(), task = windowsDiscovery({ native: f.native, signal: controller.signal, timeout: 5000 });
    await new Promise(done => setImmediate(() => setImmediate(done))); controller.abort();
    await assert.rejects(task, { name: 'AbortError' }); await new Promise(done => setImmediate(() => setImmediate(done)));
    assert.equal(f.native.pending.size, 0); assert.equal(f.native.requests.size, 0); assert.equal(f.allocations.size, 0);
  }
  assert.equal(f.operations.filter(op => op.mode === 'resolve').length, 40); assert.equal(f.callbacks.size, 2); assert.equal(f.released.length, 0);
});

test('stale cached endpoint fallback has a five-second connection deadline', async () => {
  let timeout; const f = fixture({ restoredEndpoint: oldAddress, restoredIdentity: identity, discovery: async () => [], wirelessRun: async (_file, _args, options) => { timeout = options.timeout; throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }); } });
  const result = await f.mirror.resolveWireless();
  assert.equal(result.wireless.phase, 'error'); assert.equal(timeout, 5000);
  assert.match(result.wireless.error, /Already paired/);
  assert.equal(f.mirror.lastWirelessAddress, oldAddress);
  assert.equal(f.mirror.identity.serial, identity.serial);
  await f.mirror.dispose();
});

test('a verified direct QU result skips unavailable multicast and still verifies Android identity', async () => {
  const f = fixture({ restoredEndpoint: oldAddress, restoredIdentity: identity, knownDiscovery: async options => { assert.equal(options.address, oldAddress); assert.deepEqual(options.identity, identity); return [candidate]; }, discovery: () => assert.fail('Known phone already resolved') });
  const result = await f.mirror.resolveWireless(); assert.equal(result.wireless.phase, 'connected'); assert.equal(result.wireless.address, address); assert.deepEqual(result.wireless.identity, identity); await f.mirror.dispose();
});

test('cancel during known-phone QU cannot dial its late result', async () => {
  let finish; const f = fixture({ restoredEndpoint: oldAddress, restoredIdentity: identity, knownDiscovery: () => new Promise(resolve => { finish = resolve; }) });
  const task = f.mirror.resolveWireless(); await new Promise(done => setImmediate(done)); f.mirror.cancelWireless(); finish([candidate]);
  const result = await task; assert.equal(result.wireless.phase, 'idle'); assert.ok(!f.calls.some(args => args[0] === 'connect')); assert.equal(f.mirror.allowedWireless.has(address), false); await f.mirror.dispose();
});

const neighbor = { mac: '02:11:22:33:44:55', interfaceGuid: '1234567890abcdef1234567890abcdef', learnedAt: Date.now() };

test('a stale tailnet endpoint recovers only its cached physical Wi-Fi peer, then authenticates it', async () => {
  const stale = '100.78.23.99:37125', changed = '192.168.1.26:39271', hintAddress = '192.168.1.26:1', queries = [], nextHint = { ...neighbor, learnedAt: neighbor.learnedAt + 1 };
  const saved = { ...identity, neighbor };
  const f = fixture({ online: [changed], restoredEndpoint: stale, restoredIdentity: saved,
    neighbors: { recover: async (value, previous) => { assert.deepEqual(value, neighbor); assert.equal(previous, stale); return { address: hintAddress, interfaceAddress: '192.168.1.100' }; }, learn: async endpoint => { assert.equal(endpoint, changed); return nextHint; } },
    knownDiscovery: async ({ address: endpoint, interfaceAddress }) => { queries.push(endpoint); if (endpoint !== hintAddress) return []; assert.equal(interfaceAddress, '192.168.1.100'); return [{ ...candidate, address: changed }]; },
    discovery: () => assert.fail('Recovered phone needs no multicast') });
  const result = await f.mirror.resolveWireless();
  assert.deepEqual(queries, [stale, hintAddress]); assert.equal(result.wireless.phase, 'connected'); assert.equal(result.wireless.address, changed);
  assert.deepEqual(result.wireless.identity, { ...identity, neighbor: nextHint });
  assert.deepEqual(f.calls.filter(args => args[0] === 'connect'), [['connect', changed]]);
  assert.ok(f.calls.some(args => args[1] === changed && args.at(-1) === 'ro.serialno'));
  result.wireless.identity.neighbor.mac = '02:ff:ff:ff:ff:ff'; assert.equal(f.mirror.snapshot().wireless.identity.neighbor.mac, neighbor.mac);
  await f.mirror.dispose();
});

test('cache hints do not bypass Android identity even if a host advertises the expected service', async () => {
  const changed = '192.168.1.26:39271';
  const f = fixture({ restoredEndpoint: oldAddress, restoredIdentity: { ...identity, neighbor },
    neighbors: { recover: async () => ({ address: '192.168.1.26:1', interfaceAddress: '192.168.1.100' }), learn: () => assert.fail('Unverified phone must not teach a hint') },
    knownDiscovery: async ({ address: endpoint }) => endpoint.endsWith(':1') ? [{ ...candidate, address: changed }] : [],
    run: async (_file, args) => args[0] === 'devices' ? `${changed} device model:Other_Phone\n` : args.at(-1) === 'ro.serialno' ? other.serial : other.guid });
  const result = await f.mirror.resolveWireless(); assert.equal(result.wireless.phase, 'error'); assert.match(result.wireless.error, /identity did not match/);
  assert.equal(f.mirror.allowedWireless.has(changed), false); assert.deepEqual(f.mirror.identity, { ...identity, neighbor }); await f.mirror.dispose();
});

test('cancel while reading the cache prevents a late hint from starting another phone query', async () => {
  let finish; const queries = [];
  const f = fixture({ restoredEndpoint: oldAddress, restoredIdentity: { ...identity, neighbor },
    neighbors: { learn: async () => null, recover: () => new Promise(done => { finish = done; }) },
    knownDiscovery: async ({ address: endpoint }) => { queries.push(endpoint); return []; } });
  const task = f.mirror.resolveWireless(); await new Promise(done => setImmediate(done)); assert.equal(typeof finish, 'function');
  f.mirror.cancelWireless(); finish({ address: '192.168.1.26:1', interfaceAddress: '192.168.1.100' }); const result = await task;
  assert.equal(result.wireless.phase, 'idle'); assert.deepEqual(queries, [oldAddress]); assert.ok(!f.calls.some(args => args[0] === 'connect')); await f.mirror.dispose();
});

test('cancel during post-authentication hint learning cannot admit a new endpoint or replace saved metadata', async () => {
  let finish; const saved = { ...identity, neighbor };
  const f = fixture({ restoredEndpoint: oldAddress, restoredIdentity: saved, neighbors: { recover: async () => null, learn: () => new Promise(done => { finish = done; }) } });
  const task = f.mirror.resolveWireless(); await new Promise(done => setImmediate(done)); assert.equal(typeof finish, 'function');
  f.mirror.cancelWireless(); finish({ ...neighbor, mac: '02:aa:bb:cc:dd:ee' }); const result = await task;
  assert.equal(result.wireless.phase, 'idle'); assert.equal(f.mirror.allowedWireless.has(address), false); assert.equal(f.mirror.lastWirelessAddress, oldAddress); assert.deepEqual(f.mirror.identity, saved); await f.mirror.dispose();
});

test('hint metadata is retained only for the same authenticated phone and replaced for a new explicit selection', async () => {
  const f = fixture({ restoredIdentity: { ...identity, neighbor } });
  assert.deepEqual((await f.mirror.connectWireless({ address })).wireless.identity.neighbor, neighbor);
  f.mirror.run = async (_file, args) => args[0] === 'devices' ? `${otherCandidate.address} device model:Other_Phone\n` : args.at(-1) === 'ro.serialno' ? other.serial : other.guid;
  const result = await f.mirror.connectWireless({ address: otherCandidate.address }); assert.equal(result.wireless.phase, 'connected'); assert.deepEqual(result.wireless.identity, other);
  await f.mirror.dispose();
});

test('saved identity normalizes private cache hints without accepting arbitrary nested metadata', () => {
  assert.deepEqual(normalizeIdentity({ ...identity, neighbor: { ...neighbor, address: 'do-not-store', token: 'do-not-store' } }), { ...identity, neighbor });
  assert.deepEqual(normalizeIdentity({ ...identity, neighbor: { ...neighbor, learnedAt: 1 } }), identity);
});
