'use strict';

// Read Windows' existing IPv4 neighbor cache only. These APIs never send ARP,
// change an interface, or probe a range. A MAC is a discovery hint, not identity:
// the eventual ADB connection must still authenticate and match Android.
const path = require('node:path'), os = require('node:os'), net = require('node:net');
const { wirelessAddress } = require('./mirror-wireless.cjs');
const MAX_AGE = 30 * 24 * 60 * 60 * 1000;
function normalizeNeighbor(value, now = Date.now()) {
  if (!value || typeof value !== 'object' || typeof value.mac !== 'string' || !/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(value.mac) || typeof value.interfaceGuid !== 'string' || !/^[0-9a-f]{32}$/.test(value.interfaceGuid)) return null;
  if (parseInt(value.mac.slice(0, 2), 16) & 1 || /^00(?::00){5}$/.test(value.mac) || /^0{32}$/.test(value.interfaceGuid) || !Number.isSafeInteger(value.learnedAt) || value.learnedAt > now + 60000 || value.learnedAt < now - MAX_AGE) return null;
  return { mac: value.mac, interfaceGuid: value.interfaceGuid, learnedAt: value.learnedAt };
}
function ipv4(address) { try { const endpoint = wirelessAddress(address); return endpoint.startsWith('[') ? null : endpoint.split(':')[0]; } catch { return null; } }
function sourceAddress(host, nic, interfaces) {
  if (net.isIP(host) !== 4 || !nic?.physical || !nic.up || ![6, 71].includes(nic.type) || /virtual|vethernet|hyper-v|tailscale|wireguard|vpn|tunnel/i.test(nic.alias || '')) return null;
  const number = value => value.split('.').reduce((sum, part) => (sum * 256 + Number(part)) >>> 0, 0);
  return (interfaces[nic.alias] || []).find(row => !row.internal && row.family === 'IPv4' && net.isIP(row.address) === 4 && net.isIP(row.netmask) === 4 && ((number(row.address) & number(row.netmask)) >>> 0) === ((number(host) & number(row.netmask)) >>> 0))?.address || null;
}
let api;
function windowsApi() {
  if (api) return api;
  if (process.platform !== 'win32') throw new Error('Windows neighbor cache is unavailable');
  const koffi = require('koffi'), kernel = koffi.load('kernel32.dll'), directory = Buffer.alloc(2048);
  const length = kernel.func('uint32 __stdcall GetSystemDirectoryW(void*, uint32)')(directory, 1024); if (!length || length >= 1024) throw new Error('System directory unavailable');
  const dll = koffi.load(path.join(directory.subarray(0, length * 2).toString('utf16le'), 'iphlpapi.dll'));
  const Row = koffi.struct({ address: koffi.array('uint8', 28), index: 'uint32', luid: 'uint64', physicalAddress: koffi.array('uint8', 32), physicalLength: 'uint32', state: 'uint32', flags: 'uint8', reachable: 'uint32' });
  const Interface = koffi.struct({ luid: 'uint64', index: 'uint32', guid: koffi.array('uint8', 16), alias: koffi.array('uint16', 257), description: koffi.array('uint16', 257), physicalLength: 'uint32', physicalAddress: koffi.array('uint8', 32), permanentAddress: koffi.array('uint8', 32), mtu: 'uint32', type: 'uint32', tunnel: 'uint32', media: 'uint32', physicalMedium: 'uint32', access: 'uint32', direction: 'uint32', flags: 'uint8', status: 'uint32' });
  api = { koffi, Row, Interface, table: dll.func('uint32 __stdcall GetIpNetTable2(uint16, void*)'), interface: dll.func('uint32 __stdcall GetIfEntry2(void*)'), free: dll.func('void __stdcall FreeMibTable(void*)') };
  return api;
}
function readWindowsNeighbors() {
  const n = windowsApi(), pointer = Buffer.alloc(n.koffi.sizeof('void*'));
  if (n.table(2, pointer) !== 0) return [];
  const table = n.koffi.decode(pointer, 'void*'); if (!table) return [];
  try {
    const count = n.koffi.decode(table, 'uint32'); if (count > 4096) return [];
    const result = [], adapters = new Map();
    for (let index = 0; index < count; index++) {
      const row = n.koffi.decode(table, 8 + index * n.koffi.sizeof(n.Row), n.Row);
      if (row.address[0] !== 2 || row.address[1] !== 0 || row.physicalLength !== 6 || row.flags & 3 || ![2, 3, 4, 5].includes(row.state)) continue;
      if (!adapters.has(row.index)) {
        // GetIfEntry2 is synchronous; this generously sized local output buffer
        // remains valid for the complete call (MIB_IF_ROW2 is 1352 bytes).
        const data = Buffer.alloc(2048); data.writeUInt32LE(row.index, 8);
        if (n.interface(data) !== 0) adapters.set(row.index, null);
        else {
          const nic = n.koffi.decode(data, n.Interface), alias = String.fromCharCode(...nic.alias).split('\0')[0];
          adapters.set(row.index, { guid: Buffer.from(nic.guid).toString('hex'), alias, type: nic.type, up: nic.status === 1, physical: !!(nic.flags & 1) && !(nic.flags & 0x82) && nic.tunnel === 0 });
        }
      }
      const nic = adapters.get(row.index); if (!nic) continue;
      result.push({ host: [...row.address].slice(4, 8).join('.'), mac: [...row.physicalAddress].slice(0, 6).map(byte => byte.toString(16).padStart(2, '0')).join(':'), state: row.state, nic });
    }
    return result;
  } finally { n.free(table); }
}
class NeighborHints {
  constructor({ read = readWindowsNeighbors, interfaces = os.networkInterfaces, now = Date.now } = {}) { Object.assign(this, { read, interfaces, now }); }
  async learn(address) {
    const host = ipv4(address); if (!host) return null;
    try {
      const interfaces = this.interfaces(), rows = (await this.read()).filter(row => row.host === host && [2, 3, 4, 5].includes(row.state) && sourceAddress(host, row.nic, interfaces));
      const matches = new Map();
      for (const row of rows) { const hint = normalizeNeighbor({ mac: row.mac, interfaceGuid: row.nic.guid, learnedAt: this.now() }, this.now()); if (hint) matches.set(hint.mac + '|' + hint.interfaceGuid, hint); }
      return matches.size === 1 ? [...matches.values()][0] : null;
    } catch { return null; }
  }
  async recover(value, oldAddress) {
    const hint = normalizeNeighbor(value, this.now()), previous = ipv4(oldAddress); if (!hint || !previous) return null;
    try {
      const interfaces = this.interfaces(), reachable = new Map(), stale = new Map();
      for (const row of await this.read()) {
        // Windows ages idle entries to Stale. One unambiguous dynamic row is
        // still a useful hint, never authentication. Prefer Reachable, exclude
        // the address that already failed, and never walk possible addresses.
        if (![4, 5].includes(row.state) || row.mac !== hint.mac || row.nic?.guid !== hint.interfaceGuid) continue;
        const interfaceAddress = sourceAddress(row.host, row.nic, interfaces); if (!interfaceAddress) continue;
        const host = ipv4(row.host + ':1'); if (host && host !== previous) (row.state === 5 ? reachable : stale).set(host, interfaceAddress);
      }
      const matches = reachable.size ? reachable : stale;
      if (matches.size !== 1) return null;
      const [host, interfaceAddress] = [...matches][0];
      return { address: host + ':1', interfaceAddress };
    } catch { return null; }
  }
}

module.exports = { NeighborHints, normalizeNeighbor, readWindowsNeighbors };
