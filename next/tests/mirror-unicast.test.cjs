'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), { EventEmitter } = require('node:events');
const { knownPhoneDiscovery, responseRecords, question, localInterface } = require('../desktop/mirror-unicast.cjs');
const service = 'adb-TEST_PHONE-ab1234', full = service + '._adb-tls-connect._tcp.local', query = '_adb-tls-connect._tcp.local', host = '192.168.1.24';
const identity = { serial: 'TEST_PHONE', guid: '', name: 'Fixture' };
const interfaces = { Tailscale: [{ family: 'IPv4', address: '100.64.0.1', netmask: '255.192.0.0' }], 'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.100', netmask: '255.255.255.0' }] };
const dnsName = name => Buffer.concat([...name.split('.').flatMap(label => [Buffer.from([label.length]), Buffer.from(label)]), Buffer.from([0])]);
function response(type, { owner = type === 12 ? query : full, target = full, port = 39125, ttl = 120 } = {}) {
  const header = Buffer.alloc(12); header.writeUInt16BE(0x8400, 2); header.writeUInt16BE(1, 6);
  const prefix = Buffer.alloc(type === 33 ? 6 : 0); if (type === 33) prefix.writeUInt16BE(port, 4);
  const data = Buffer.concat([prefix, dnsName(type === 33 ? 'android.local' : target)]), record = Buffer.alloc(10);
  record.writeUInt16BE(type); record.writeUInt16BE(0x8001, 2); record.writeUInt32BE(ttl, 4); record.writeUInt16BE(data.length, 8);
  return Buffer.concat([header, dnsName(owner), record, data]);
}
function socketFixture(answer = true) {
  const socket = new EventEmitter(), sends = []; let closed = false, bound;
  socket.bind = (port, address, ready) => { bound = { port, address }; setImmediate(ready); };
  socket.send = (packet, port, address, done) => {
    sends.push({ packet, port, address }); done(null);
    if (answer) setImmediate(() => socket.emit('message', response(packet.readUInt16BE(packet.length - 4)), { address: host, port: 5353 }));
  };
  socket.close = () => { closed = true; };
  return { socket, sends, createSocket: () => socket, get closed() { return closed; }, get bound() { return bound; } };
}

test('known-host query requests unicast only for Android PTR/SRV and selects a physical on-link interface', () => {
  for (const [name, type] of [[query, 12], [full, 33]]) { const packet = question(name, type); assert.equal(packet.readUInt16BE(0), 0); assert.equal(packet.readUInt16BE(packet.length - 2), 0x8001); assert.equal(packet.readUInt16BE(packet.length - 4), type); }
  assert.throws(() => question('anything.example', 1)); assert.throws(() => question(service, 33)); assert.equal(localInterface(host, interfaces), '192.168.1.100');
  assert.equal(localInterface('100.78.23.41', interfaces), null); assert.equal(localInterface('192.168.2.24', interfaces), null);
});

test('bounded DNS parser recognizes live PTR/SRV records and rejects truncation, loops, errors and goodbye records', () => {
  assert.equal(responseRecords(response(12))[0].target, full); assert.equal(responseRecords(response(33))[0].port, 39125);
  assert.deepEqual(responseRecords(response(12, { ttl: 0 })), []);
  const bad = response(33); bad.writeUInt16BE(0x8403, 2); assert.deepEqual(responseRecords(bad), []);
  const loop = Buffer.alloc(24); loop.writeUInt16BE(0x8400, 2); loop.writeUInt16BE(1, 6); loop[12] = 0xc0; loop[13] = 12;
  for (const bytes of [loop, Buffer.alloc(9001), response(33).subarray(0, 25), Buffer.alloc(2)]) assert.deepEqual(responseRecords(bytes), []);
});

test('direct QU discovers a rotated port using only the verified IP and UDP5353', async () => {
  const f = socketFixture(); const rows = await knownPhoneDiscovery({ address: host + ':10001', identity, interfaces, createSocket: f.createSocket });
  assert.equal(rows.length, 1); assert.equal(rows[0].address, host + ':39125'); assert.equal(rows[0].service, service);
  assert.deepEqual(f.bound, { port: 0, address: '192.168.1.100' }); assert.equal(f.sends.length, 2);
  assert.ok(f.sends.every(send => send.address === host && send.port === 5353)); assert.equal(f.closed, true);
});

test('neighbor recovery binds the exact owning NIC and cannot silently fall back to another same-subnet adapter', async () => {
  const f = socketFixture(), multiple = { ...interfaces, Ethernet: [{ family: 'IPv4', address: '192.168.1.101', netmask: '255.255.255.0' }] };
  const rows = await knownPhoneDiscovery({ address: host + ':1', identity, interfaces: multiple, interfaceAddress: '192.168.1.101', createSocket: f.createSocket });
  assert.equal(rows.length, 1); assert.equal(f.bound.address, '192.168.1.101');
  assert.deepEqual(await knownPhoneDiscovery({ address: host + ':1', identity, interfaces: multiple, interfaceAddress: '192.168.1.102', createSocket: () => assert.fail('Owning NIC no longer available') }), []);
});

test('foreign source, other port and mismatching phone service cannot produce a candidate or follow-up', async () => {
  const f = socketFixture(false), task = knownPhoneDiscovery({ address: host + ':10001', identity, interfaces, createSocket: f.createSocket, timeout: 100 });
  await new Promise(done => setImmediate(done));
  f.socket.emit('message', response(33), { address: '192.168.1.25', port: 5353 });
  f.socket.emit('message', response(33), { address: host, port: 53 });
  f.socket.emit('message', response(12, { target: 'adb-OTHER_PHONE-ab1234._adb-tls-connect._tcp.local' }), { address: host, port: 5353 });
  assert.deepEqual(await task, []); assert.equal(f.sends.length, 1); assert.equal(f.closed, true);
});

test('a missing identity, nonlocal host or tailnet target opens no socket', async () => {
  const createSocket = () => assert.fail('Must not create socket');
  for (const [address, saved] of [[host + ':1', null], ['100.78.23.41:1', identity], ['8.8.8.8:5353', identity], ['[fe80::1234%12]:1', identity]]) assert.deepEqual(await knownPhoneDiscovery({ address, identity: saved, interfaces, createSocket }), []);
});

test('cancel before binding completes sends no packet and closes the owned socket', async () => {
  const f = socketFixture(), controller = new AbortController();
  const task = knownPhoneDiscovery({ address: host + ':10001', identity, interfaces, createSocket: f.createSocket, signal: controller.signal }); controller.abort();
  await assert.rejects(task, { name: 'AbortError' }); await new Promise(done => setImmediate(done));
  assert.equal(f.sends.length, 0); assert.equal(f.closed, true);
});
