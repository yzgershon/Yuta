'use strict';

// Android's TLS debugging advertisement is a hint, never authorization. The
// caller must complete ADB's paired TLS handshake and read Android identity.
const { wirelessAddress } = require('./mirror-wireless.cjs');
const { normalizeNeighbor } = require('./mirror-neighbor.cjs');
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const SERVICE = '_adb-tls-connect._tcp';
function serviceGuid(value) {
  if (typeof value !== 'string' || value.length > 250) return null;
  const guid = value.replace(/\._adb-tls-connect\._tcp(?:\.local)?\.?$/i, '');
  return /^adb-[A-Za-z0-9][A-Za-z0-9_-]{1,190}$/.test(guid) ? guid : null;
}
function serviceAlias(value) { return typeof value === 'string' && /\._adb-tls-connect\._tcp(?:\.local)?\.?$/i.test(value) && !!serviceGuid(value); }
function validIdentity(value) {
  if (!value || typeof value !== 'object') return null;
  const guid = serviceGuid(value.guid), serial = typeof value.serial === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value.serial) && !/^(unknown|unidentified|null)$/i.test(value.serial) ? value.serial : '';
  if (!guid && !serial) return null;
  const name = typeof value.name === 'string' ? value.name.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 100) : 'Android phone';
  const neighbor = normalizeNeighbor(value.neighbor);
  return { guid: guid || '', serial, name: name || 'Android phone', ...(neighbor ? { neighbor } : {}) };
}
function sameIdentity(expected, actual) {
  const a = validIdentity(expected), b = validIdentity(actual);
  if (!a || !b) return false;
  if (a.serial && b.serial) return a.serial === b.serial && (!a.guid || !b.guid || a.guid === b.guid);
  return !!a.guid && a.guid === b.guid;
}
function matchesService(identity, service) {
  const saved = validIdentity(identity), guid = serviceGuid(service);
  return !!saved && !!guid && (saved.guid === guid || !!saved.serial && guid.startsWith('adb-' + saved.serial + '-'));
}
function candidate(service, address) {
  const guid = serviceGuid(service); if (!guid) return null;
  try { return { address: wirelessAddress(address), service: guid, name: guid.replace(/^adb-/, '') }; } catch { return null; }
}
function uniqueCandidates(values) {
  const rows = new Map();
  for (const value of values || []) { const row = candidate(value?.service, value?.address); if (row) rows.set(row.service + '|' + row.address, row); if (rows.size >= 32) break; }
  return [...rows.values()].sort((a, b) => a.service.localeCompare(b.service) || a.address.localeCompare(b.address));
}
function parseMdns(output) {
  const rows = [];
  for (const line of String(output).slice(0, 65536).split(/\r?\n/)) {
    const match = /^(\S+)\s+_adb-tls-connect\._tcp\.?\s+(\S+)\s*$/.exec(line.trim());
    if (match) { const row = candidate(match[1], match[2]); if (row) rows.push(row); }
  }
  return uniqueCandidates(rows);
}
function abortError() { return Object.assign(new Error('Phone discovery canceled.'), { name: 'AbortError' }); }

// AOSP adb_known_hosts.proto: repeated HostInfo host_infos=1; HostInfo.guid=1.
// These are paired-device identifiers, not host keys. Read-only, bounded, and
// tolerant of future protobuf fields. Never repair or delete ADB's own file.
function knownHostGuids(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > 65536) return [];
  const guids = new Set();
  const fields = (data, visit) => {
    let at = 0;
    const integer = () => { let value = 0, power = 1; for (let i = 0; i < 5 && at < data.length; i++) { const byte = data[at++]; value += (byte & 127) * power; if (!(byte & 128)) return value; power *= 128; } throw new Error('Invalid protobuf'); };
    while (at < data.length) {
      const tag = integer(), field = Math.floor(tag / 8), wire = tag & 7; if (!field) throw new Error('Invalid protobuf');
      if (wire === 2) { const length = integer(), end = at + length; if (end > data.length) throw new Error('Invalid protobuf'); visit(field, data.subarray(at, end)); at = end; }
      else if (wire === 0) integer();
      else if (wire === 1 || wire === 5) { at += wire === 1 ? 8 : 4; if (at > data.length) throw new Error('Invalid protobuf'); }
      else throw new Error('Invalid protobuf');
    }
  };
  try { fields(bytes, (field, info) => { if (field === 1) fields(info, (key, value) => { if (key === 1) { const guid = serviceGuid(value.toString('utf8')); if (guid && guids.size < 128) guids.add(guid); } }); }); } catch { return []; }
  return [...guids];
}
async function readKnownHosts({ env = process.env, directory = env.ANDROID_USER_HOME || path.join(os.homedir(), '.android') } = {}) {
  try { const file = path.join(directory, 'adb_known_hosts.pb'), stat = await fs.stat(file); return stat.isFile() && stat.size <= 65536 ? knownHostGuids(await fs.readFile(file)) : []; } catch { return []; }
}

let api;
function dnsApi() {
  if (api) return api;
  if (process.platform !== 'win32') throw new Error('Windows DNS-SD is unavailable');
  const koffi = require('koffi'), kernel = koffi.load('kernel32.dll');
  const directory = Buffer.alloc(2048), length = kernel.func('uint32 __stdcall GetSystemDirectoryW(void*, uint32)')(directory, 1024);
  if (!length || length >= 1024) throw new Error('Windows system directory is unavailable');
  const dll = koffi.load(path.join(directory.subarray(0, length * 2).toString('utf16le'), 'dnsapi.dll'));
  const Request = koffi.struct({ version: 'uint32', interfaceIndex: 'uint32', query: 'void*', callback: 'void*', context: 'void*' });
  const Record = koffi.struct({ next: 'void*', name: 'void*', type: 'uint16', length: 'uint16', flags: 'uint32', ttl: 'uint32', reserved: 'uint32', target: 'void*' });
  const Instance = koffi.struct({ name: 'char16_t*', host: 'char16_t*', ipv4: 'void*', ipv6: 'void*', port: 'uint16', priority: 'uint16', weight: 'uint16', count: 'uint32', keys: 'void*', values: 'void*', interfaceIndex: 'uint32' });
  const Callback = koffi.proto('void __stdcall YutaDnsServiceCallback(uint32, void*, void*)');
  api = { koffi, Request, Record, Instance, Callback,
    browse: dll.func('uint32 __stdcall DnsServiceBrowse(void*, void*)'),
    cancelBrowse: dll.func('uint32 __stdcall DnsServiceBrowseCancel(void*)'),
    resolve: dll.func('uint32 __stdcall DnsServiceResolve(void*, void*)'),
    cancelResolve: dll.func('uint32 __stdcall DnsServiceResolveCancel(void*)'),
    freeRecords: dll.func('void __stdcall DnsRecordListFree(void*, int32)'),
    freeInstance: dll.func('void __stdcall DnsServiceFreeInstance(void*)'),
    pending: new Set() };
  return api;
}

// Windows can issue repeated resolve results and callbacks after cancellation.
// Keep just two trampolines for the module lifetime. Integer contexts route
// results without dereferencing request memory; late/unknown results are freed.
function callbackRouter(native) {
  if (native.callbacks) return native.callbacks;
  native.requests = new Map(); native.nextContext = 1n;
  const register = resolveMode => native.koffi.register((status, context, pointer) => {
    const request = native.requests.get(String(context || 0));
    try { if (request && !request.cancelled && status === 0 && pointer) request.receive(pointer); }
    catch { /* Ignore malformed/unusable service records. */ }
    finally {
      if (pointer) { if (resolveMode) native.freeInstance(pointer); else native.freeRecords(pointer, 1); }
      if (request && status === 1223 && !request.cancelled) {
        native.pending.delete(request);
        // Never free Windows-owned memory while inside its relayed callback.
        setImmediate(request.cleanup);
      }
    }
  }, native.koffi.pointer(native.Callback));
  native.callbacks = { browse: register(false), resolve: register(true) };
  return native.callbacks;
}

// Request/query/cancel storage is allocated outside the moving JS heap. A
// cancellation is complete when its native call returns; ResolveCancel does not
// promise a final callback, so waiting for one would leak every stale service.
function windowsDiscovery({ signal, timeout = 4500, preferredServices = [], native = dnsApi() } = {}) {
  if (signal?.aborted) return Promise.reject(abortError());
  const { koffi, Request, Record, Instance } = native, callbacks = callbackRouter(native);
  if (native.pending.size >= 32) return Promise.reject(new Error('Windows phone discovery is still stopping. Try again shortly.'));
  return new Promise((resolve, reject) => {
    let done = false, timer, early;
    const preferred = new Set(preferredServices.map(serviceGuid).filter(Boolean));
    const rows = [], requests = new Set(), names = new Set();
    const cancel = request => {
      if (request.released || request.cancelled) return;
      request.cancelled = true; native.pending.delete(request);
      // Use the async binding: dnsapi may wait for an in-flight callback, which
      // Koffi relays to this event loop. A synchronous cancel can deadlock it.
      request.cancelFn.async(request.cancel, () => setImmediate(request.cleanup));
    };
    const finish = error => { if (done) return; done = true; clearTimeout(timer); clearTimeout(early); signal?.removeEventListener('abort', aborted); for (const request of requests) cancel(request); error ? reject(error) : resolve(uniqueCandidates(rows)); };
    const aborted = () => finish(abortError());
    const begin = (name, resolveMode, receive) => {
      if (done || native.pending.size >= 32) return;
      const context = native.nextContext++, request = { query: koffi.alloc('char16_t', name.length + 1), data: koffi.alloc(Request, 1), cancel: koffi.alloc('void*', 1), cancelFn: resolveMode ? native.cancelResolve : native.cancelBrowse, released: false, cancelled: false, receive: pointer => { if (!done) receive(pointer); } };
      request.cleanup = () => {
        if (request.released) return; request.released = true;
        native.requests.delete(String(context)); native.pending.delete(request); requests.delete(request);
        koffi.free(request.query); koffi.free(request.data); koffi.free(request.cancel);
      };
      const units = Array.from(name, letter => letter.charCodeAt(0)).concat(0);
      koffi.encode(request.query, 'char16_t', units, units.length); koffi.encode(request.cancel, 'void*', null);
      koffi.encode(request.data, Request, { version: 1, interfaceIndex: 0, query: request.query, callback: resolveMode ? callbacks.resolve : callbacks.browse, context });
      native.requests.set(String(context), request);
      requests.add(request); native.pending.add(request);
      const status = (resolveMode ? native.resolve : native.browse)(request.data, request.cancel);
      if (status !== 9506) { request.cleanup(); if (!resolveMode) finish(new Error('Windows could not discover nearby phones. Check Wireless debugging and the local network.')); }
      return request;
    };
    const resolveName = name => {
      if (names.has(name) || names.size >= 24 || !serviceGuid(name)) return;
      names.add(name);
      begin(name, true, pointer => {
        const instance = koffi.decode(pointer, Instance), service = serviceGuid(instance.name);
        if (!service || service !== serviceGuid(name)) return;
        if (instance.ipv4) {
          const bytes = koffi.decode(instance.ipv4, 'uint8', 4);
          const row = candidate(service, [...bytes].join('.') + ':' + instance.port); if (row) rows.push(row);
        }
        if (instance.ipv6) {
          const bytes = [...koffi.decode(instance.ipv6, 'uint8', 16)];
          const groups = Array.from({ length: 8 }, (_, i) => ((bytes[i * 2] << 8) | bytes[i * 2 + 1]).toString(16)).join(':');
          const scope = /^fe[89ab]/i.test(groups) && instance.interfaceIndex ? '%' + instance.interfaceIndex : '';
          const row = candidate(service, '[' + groups + scope + ']:' + instance.port); if (row) rows.push(row);
        }
        // A brief settle collects other addresses for the same saved phone,
        // without making every reconnect wait the full browse deadline.
        if (!early && rows.some(row => preferred.has(row.service))) early = setTimeout(() => finish(), 250);
      });
    };
    signal?.addEventListener('abort', aborted, { once: true });
    timer = setTimeout(() => finish(), Math.max(100, Math.min(timeout, 10000)));
    try {
      begin(SERVICE + '.local', false, pointer => {
        for (let current = pointer, count = 0; current && count++ < 128;) {
          const record = koffi.decode(current, Record);
          // The DNS_RECORD data union is not always a pointer (A/AAAA contain
          // address bytes). Decode a UTF-16 target only after the PTR tag check.
          if (record.type === 12 && record.ttl > 0 && record.target) {
            const target = koffi.decode(current, koffi.offsetof(Record, 'target'), 'char16_t*');
            // Copy only the name now. Starting another dnsapi operation while
            // Windows is blocked in this callback could deadlock its DNS lock.
            if (serviceGuid(target)) setImmediate(() => { if (!done) resolveName(target.replace(/\.$/, '')); });
          }
          current = record.next;
        }
      });
      if (signal?.aborted) aborted();
    } catch (error) { finish(error); }
  });
}

async function discoverWireless({ tool, run, env, signal, preferredServices = [], nativeDiscovery = windowsDiscovery }) {
  if (signal?.aborted) throw abortError();
  let rows = [];
  try { rows = parseMdns(await run(tool.adb, ['mdns', 'services'], { windowsHide: true, timeout: 2500, maxBuffer: 65536, encoding: 'utf8', env, signal })); } catch { /* Existing shared server may have mDNS disabled. */ }
  if (signal?.aborted) throw abortError();
  const preferred = new Set(preferredServices.map(serviceGuid).filter(Boolean));
  // ADB may have cached unrelated phones while the selected one's service was
  // missed. Native DNS-SD must still run unless a preferred service was found.
  if (!rows.some(row => preferred.has(row.service))) {
    try { rows.push(...await nativeDiscovery({ signal, preferredServices: [...preferred] })); } catch (error) { if (!rows.length) throw error; }
  }
  if (signal?.aborted) throw abortError();
  return uniqueCandidates(rows);
}

module.exports = { SERVICE, serviceGuid, serviceAlias, validIdentity, normalizeIdentity: validIdentity, sameIdentity, matchesService, candidate, uniqueCandidates, parseMdns, knownHostGuids, readKnownHosts, windowsDiscovery, discoverWireless };
