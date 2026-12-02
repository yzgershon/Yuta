'use strict';

// Some Wi-Fi networks suppress multicast while Android still answers a direct
// mDNS QU request. Query only its previous verified IP or a single same-NIC
// neighbor-cache hint, UDP5353 only; never enumerate addresses/debugging ports.
const dgram = require('node:dgram'), os = require('node:os'), net = require('node:net');
const { wirelessAddress } = require('./mirror-wireless.cjs');
const { SERVICE, validIdentity, matchesService, serviceGuid, candidate, uniqueCandidates } = require('./mirror-discovery.cjs');
const QUERY = SERVICE + '.local';
const androidService = name => typeof name === 'string' && name.replace(/\.$/, '').toLowerCase().endsWith('.' + QUERY) && !!serviceGuid(name);

function readName(bytes, start) {
  let at = start, end = null; const parts = [], seen = new Set();
  for (let count = 0; count < 64; count++) {
    if (at >= bytes.length || seen.has(at)) throw new Error('Invalid DNS name'); seen.add(at);
    const size = bytes[at++];
    if ((size & 192) === 192) { if (at >= bytes.length) throw new Error('Invalid DNS pointer'); const next = ((size & 63) << 8) | bytes[at++]; end ??= at; at = next; continue; }
    if (size & 192 || at + size > bytes.length) throw new Error('Invalid DNS label');
    if (!size) { const name = parts.join('.'); if (name.length > 253) throw new Error('DNS name too long'); return { name, end: end ?? at }; }
    parts.push(bytes.toString('utf8', at, at + size)); at += size;
  }
  throw new Error('DNS name too deep');
}
function responseRecords(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12 || bytes.length > 9000 || bytes.readUInt16BE(0) !== 0) return [];
  const flags = bytes.readUInt16BE(2), questions = bytes.readUInt16BE(4), count = bytes.readUInt16BE(6) + bytes.readUInt16BE(8) + bytes.readUInt16BE(10);
  if (!(flags & 0x8000) || flags & 0x780f || questions > 8 || count > 64) return [];
  let at = 12; const rows = [];
  try {
    for (let i = 0; i < questions; i++) { at = readName(bytes, at).end + 4; if (at > bytes.length) return []; }
    for (let i = 0; i < count; i++) {
      const owner = readName(bytes, at); at = owner.end; if (at + 10 > bytes.length) return [];
      const type = bytes.readUInt16BE(at), dnsClass = bytes.readUInt16BE(at + 2) & 0x7fff, ttl = bytes.readUInt32BE(at + 4), length = bytes.readUInt16BE(at + 8), start = at + 10; at = start + length;
      if (at > bytes.length) return []; if (dnsClass !== 1 || !ttl) continue;
      if (type === 12) { const target = readName(bytes, start); if (target.end > at) return []; rows.push({ type, name: owner.name, target: target.name }); }
      else if (type === 33 && length >= 7) { const target = readName(bytes, start + 6); if (target.end > at) return []; rows.push({ type, name: owner.name, port: bytes.readUInt16BE(start + 4), target: target.name }); }
    }
  } catch { return []; }
  return rows;
}
function question(name, type) {
  if (name !== QUERY && !androidService(name) || ![12, 33].includes(type)) throw new Error('Invalid Android discovery query');
  const labels = name.split('.'); if (labels.some(label => !label.length || Buffer.byteLength(label) > 63)) throw new Error('Invalid DNS labels');
  const header = Buffer.alloc(12); header.writeUInt16BE(1, 4);
  const tail = Buffer.alloc(4); tail.writeUInt16BE(type); tail.writeUInt16BE(0x8001, 2); // QU: request a unicast response.
  return Buffer.concat([header, ...labels.flatMap(label => [Buffer.from([Buffer.byteLength(label)]), Buffer.from(label)]), Buffer.from([0]), tail]);
}
function localInterface(host, interfaces, preferredAddress) {
  if (net.isIP(host) !== 4) return null;
  const number = ip => ip.split('.').reduce((value, part) => (value * 256 + Number(part)) >>> 0, 0), target = number(host);
  const rows = Object.entries(interfaces).sort(([a], [b]) => Number(/wi-?fi|wireless/i.test(b)) - Number(/wi-?fi|wireless/i.test(a)));
  for (const [name, addresses] of rows) {
    if (/tailscale|wireguard|vpn|tun|virtual|vethernet|vmware|loopback/i.test(name)) continue;
    for (const row of addresses) if ((!preferredAddress || row.address === preferredAddress) && !row.internal && row.family === 'IPv4' && net.isIP(row.address) === 4 && net.isIP(row.netmask) === 4 && ((number(row.address) & number(row.netmask)) >>> 0) === ((target & number(row.netmask)) >>> 0)) return row.address;
  }
  return null;
}
function knownPhoneDiscovery({ address, identity, signal, interfaceAddress, timeout = 1800, interfaces = os.networkInterfaces(), createSocket = dgram.createSocket } = {}) {
  if (signal?.aborted) return Promise.reject(Object.assign(new Error('Phone discovery canceled.'), { name: 'AbortError' }));
  const saved = validIdentity(identity); if (!saved) return Promise.resolve([]);
  let host; try { const normalized = wirelessAddress(address); if (normalized.startsWith('[')) return Promise.resolve([]); host = normalized.split(':')[0]; } catch { return Promise.resolve([]); }
  const local = localInterface(host, interfaces, interfaceAddress); if (!local) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const socket = createSocket('udp4'), rows = [], sent = new Set(); let done = false, settle, timer;
    const close = () => { try { socket.close(); } catch {} };
    const finish = error => { if (done) return; done = true; clearTimeout(timer); clearTimeout(settle); signal?.removeEventListener('abort', abort); close(); error ? reject(error) : resolve(uniqueCandidates(rows)); };
    const abort = () => finish(Object.assign(new Error('Phone discovery canceled.'), { name: 'AbortError' }));
    const send = (name, type) => {
      if (done || sent.size >= 4 || sent.has(name + '|' + type)) return;
      sent.add(name + '|' + type);
      try { socket.send(question(name, type), 5353, host, error => { if (error) finish(); }); } catch { finish(); }
    };
    socket.on('error', () => finish());
    socket.on('message', (bytes, source) => {
      if (done || source.address !== host || source.port !== 5353) return;
      for (const record of responseRecords(bytes)) {
        if (record.type === 12 && record.name.toLowerCase() === QUERY && androidService(record.target) && matchesService(saved, record.target)) send(record.target.replace(/\.$/, ''), 33);
        if (record.type === 33 && androidService(record.name) && matchesService(saved, record.name)) {
          const row = candidate(record.name, host + ':' + record.port); if (row) rows.push(row);
        }
      }
      if (rows.length && !settle) settle = setTimeout(() => finish(), 60);
    });
    signal?.addEventListener('abort', abort, { once: true }); timer = setTimeout(() => finish(), Math.max(100, Math.min(timeout, 3000)));
    try { socket.bind(0, local, () => { if (done) return close(); send(QUERY, 12); if (saved.guid) send(saved.guid + '.' + QUERY, 33); }); } catch { finish(); }
    if (signal?.aborted) abort();
  });
}

module.exports = { knownPhoneDiscovery, responseRecords, question, localInterface };
