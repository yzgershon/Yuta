'use strict';

// Offline ABI/lifetime regression: real Koffi allocation, marshalling and native
// callback trampolines, with a fake DNS API. No DLL discovery, sockets or phone.
const test = require('node:test'), assert = require('node:assert/strict');
const koffi = require('koffi');
const { windowsDiscovery } = require('../desktop/mirror-discovery.cjs');
const Request = koffi.struct({ version: 'uint32', interfaceIndex: 'uint32', query: 'void*', callback: 'void*', context: 'void*' });
const Record = koffi.struct({ next: 'void*', name: 'void*', type: 'uint16', length: 'uint16', flags: 'uint32', ttl: 'uint32', reserved: 'uint32', target: 'void*' });
const Instance = koffi.struct({ name: 'char16_t*', host: 'char16_t*', ipv4: 'void*', ipv6: 'void*', port: 'uint16', priority: 'uint16', weight: 'uint16', count: 'uint32', keys: 'void*', values: 'void*', interfaceIndex: 'uint32' });
const Callback = koffi.proto('void __stdcall YutaOfflineDnsCallback(uint32, void*, void*)');
const full = 'adb-OFFLINE_TEST-ab1234._adb-tls-connect._tcp.local';
const tick = () => new Promise(done => setImmediate(done));

function fixture({ silentResolve = false } = {}) {
  const memory = new Map(), responses = new Map(), operations = [], byCancel = new Map(), counts = { records: 0, instances: 0, callbacks: 0, unregisters: 0 };
  let callbackDepth = 0;
  const instrumented = { ...koffi,
    alloc: (type, count) => { const ptr = koffi.alloc(type, count); memory.set(String(koffi.address(ptr)), ptr); return ptr; },
    free: ptr => { assert.equal(memory.delete(String(koffi.address(ptr))), true, 'owned memory freed once'); koffi.free(ptr); },
    register: (...args) => { counts.callbacks++; return koffi.register(...args); },
    unregister: ptr => { counts.unregisters++; return koffi.unregister(ptr); } };
  const response = (mode, port) => {
    const owned = [], allocate = (type, count) => { const p = koffi.alloc(type, count); owned.push(p); return koffi.address(p); };
    const text = allocate('char16_t', full.length + 1); koffi.encode(text, 'char16_t', [...full].map(c => c.charCodeAt(0)).concat(0), full.length + 1);
    let pointer;
    if (mode === 'browse') {
      pointer = allocate(Record, 1); koffi.encode(pointer, Record, { next: null, name: null, type: 12, length: 0, flags: 0, ttl: 120, reserved: 0, target: text });
    } else {
      const ip = allocate('uint8', 4); koffi.encode(ip, 'uint8', [192, 168, 1, 24], 4);
      pointer = allocate(Instance, 1); koffi.encode(pointer, Instance, { name: null, host: null, ipv4: ip, ipv6: null, port, priority: 0, weight: 0, count: 0, keys: null, values: null, interfaceIndex: 0 }); koffi.encode(pointer, 0, 'void*', text);
    }
    responses.set(String(pointer), owned); return pointer;
  };
  const freeResponse = (pointer, mode) => { const owned = responses.get(String(pointer)); assert.ok(owned, 'response freed exactly once'); responses.delete(String(pointer)); owned.forEach(koffi.free); counts[mode]++; };
  const fire = (operation, status, pointer) => { callbackDepth++; try { koffi.call(operation.callback, Callback, status, operation.context, pointer); } finally { callbackDepth--; } };
  const begin = mode => (data, cancel) => {
    assert.equal(callbackDepth, 0, 'native operation deferred outside native callback');
    const decoded = koffi.decode(data, Request), name = koffi.decode(decoded.query, 'char16_t', -1);
    assert.equal(decoded.version, 1); assert.equal(decoded.interfaceIndex, 0); assert.ok(decoded.context);
    assert.equal(name, mode === 'browse' ? '_adb-tls-connect._tcp.local' : full);
    const operation = { mode, callback: decoded.callback, context: decoded.context }; operations.push(operation); byCancel.set(String(koffi.address(cancel)), operation);
    if (mode === 'browse') setImmediate(() => fire(operation, 0, response(mode)));
    else if (!silentResolve) setImmediate(() => { fire(operation, 0, response(mode, 39001)); fire(operation, 0, response(mode, 39002)); });
    return 9506;
  };
  const cancel = { async: (pointer, done) => { assert.ok(byCancel.has(String(koffi.address(pointer)))); setImmediate(() => done(null, 0)); } };
  const native = { koffi: instrumented, Request, Record, Instance, Callback, pending: new Set(), browse: begin('browse'), resolve: begin('resolve'), cancelBrowse: cancel, cancelResolve: cancel,
    freeRecords: pointer => freeResponse(pointer, 'records'), freeInstance: pointer => freeResponse(pointer, 'instances') };
  return { native, memory, responses, operations, counts, fire, response };
}

test('real Koffi handles repeated and late native results after request storage is freed', async () => {
  const f = fixture(), result = await windowsDiscovery({ native: f.native, timeout: 100 });
  assert.equal(result.length, 2); await tick(); await tick();
  assert.equal(f.memory.size, 0); assert.equal(f.native.requests.size, 0); assert.equal(f.native.pending.size, 0);
  const old = f.operations.find(item => item.mode === 'resolve');
  f.fire(old, 0, f.response('resolve', 39003)); f.fire(old, 1223, null);
  assert.equal(f.responses.size, 0); assert.equal(f.counts.instances, 3); assert.equal(f.counts.callbacks, 2); assert.equal(f.counts.unregisters, 0);
});

test('real Koffi survives forty cancellations without a final Windows callback', async () => {
  const f = fixture({ silentResolve: true });
  for (let i = 0; i < 40; i++) {
    const controller = new AbortController(), task = windowsDiscovery({ native: f.native, signal: controller.signal, timeout: 1000 });
    await tick(); await tick(); controller.abort(); await assert.rejects(task, { name: 'AbortError' }); await tick(); await tick();
    assert.equal(f.memory.size, 0); assert.equal(f.native.requests.size, 0); assert.equal(f.native.pending.size, 0);
  }
  assert.equal(f.counts.callbacks, 2); assert.equal(f.counts.unregisters, 0); assert.equal(f.operations.filter(item => item.mode === 'resolve').length, 40);
  f.fire(f.operations[1], 0, f.response('resolve', 39004)); assert.equal(f.responses.size, 0);
});
