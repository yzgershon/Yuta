'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { NeighborHints, normalizeNeighbor } = require('../desktop/mirror-neighbor.cjs');
const now = 1800000000000, mac = '02:11:22:33:44:55', interfaceGuid = '1234567890abcdef1234567890abcdef';
const hint = { mac, interfaceGuid, learnedAt: now };
const nic = { guid: interfaceGuid, alias: 'Wi-Fi', type: 71, physical: true, up: true };
const interfaces = { 'Wi-Fi': [{ address: '192.168.1.100', netmask: '255.255.255.0', family: 'IPv4', internal: false }] };
const row = (host = '192.168.1.24', values = {}) => ({ host, mac, state: 5, nic, ...values });
function fixture(rows, options = {}) { return new NeighborHints({ read: async () => rows, interfaces: () => interfaces, now: () => now, ...options }); }

test('private neighbor metadata is bounded and accepts Android randomized unicast MAC addresses', () => {
  assert.deepEqual(normalizeNeighbor({ ...hint, unknown: 'discard' }, now), hint);
  for (const value of [null, { ...hint, mac: '01:11:22:33:44:55' }, { ...hint, mac: '00:00:00:00:00:00' }, { ...hint, mac: '../file' }, { ...hint, interfaceGuid: '0'.repeat(32) }, { ...hint, learnedAt: now + 60001 }, { ...hint, learnedAt: now - 30 * 86400000 - 1 }, { ...hint, learnedAt: 'recent' }]) assert.equal(normalizeNeighbor(value, now), null);
  assert.notEqual(normalizeNeighbor(hint, now), normalizeNeighbor(hint, now));
});

test('learning uses only the exact verified phone endpoint on an active physical on-link NIC', async () => {
  const f = fixture([row('192.168.1.23'), row('192.168.1.24', { state: 4 })]);
  assert.deepEqual(await f.learn('192.168.1.24:37125'), hint);
  assert.equal(await f.learn('192.168.1.25:37125'), null);
  assert.equal(await f.learn('100.78.23.41:37125'), null);
  assert.equal(await f.learn('[fe80::1234%12]:37125'), null);
  for (const change of [{ physical: false }, { up: false }, { type: 131 }, { alias: 'vEthernet' }, { alias: 'Tailscale' }]) {
    assert.equal(await fixture([row(undefined, { nic: { ...nic, ...change } })]).learn('192.168.1.24:37125'), null);
  }
  assert.equal(await fixture([row('192.168.2.24')]).learn('192.168.2.24:37125'), null);
});

test('learning refuses ambiguous MAC or owning-interface mappings and unsupported states', async () => {
  for (const other of [row(undefined, { mac: '02:aa:bb:cc:dd:ee' }), row(undefined, { nic: { ...nic, guid: 'a'.repeat(32) } })]) {
    assert.equal(await fixture([row(), other]).learn('192.168.1.24:37125'), null);
  }
  for (const state of [0, 1, 6]) assert.equal(await fixture([row(undefined, { state })]).learn('192.168.1.24:37125'), null);
  assert.deepEqual(await fixture([row(), row()]).learn('192.168.1.24:37125'), hint);
});

test('recovery returns one fresh same-MAC same-NIC IPv4 hint without probing or inventing a port', async () => {
  const f = fixture([row('192.168.1.26'), row('192.168.1.99', { mac: '02:aa:bb:cc:dd:ee' })]);
  assert.deepEqual(await f.recover(hint, '192.168.1.24:37125'), { address: '192.168.1.26:1', interfaceAddress: '192.168.1.100' });
  // A saved physical Wi-Fi identity can recover a previously used tailnet endpoint.
  assert.deepEqual(await f.recover(hint, '100.78.23.41:37125'), { address: '192.168.1.26:1', interfaceAddress: '192.168.1.100' });
  assert.equal(await f.recover(hint, '192.168.1.26:37125'), null);
});

test('recovery rejects ambiguous, virtual, changed-NIC and off-link cache entries', async () => {
  for (const state of [0, 1, 2, 3, 6]) assert.equal(await fixture([row('192.168.1.26', { state })]).recover(hint, '192.168.1.24:37125'), null);
  for (const change of [{ guid: 'a'.repeat(32) }, { physical: false }, { up: false }, { alias: 'VPN' }]) assert.equal(await fixture([row('192.168.1.26', { nic: { ...nic, ...change } })]).recover(hint, '192.168.1.24:37125'), null);
  for (const rows of [[row('192.168.1.26'), row('192.168.1.27')], [row('192.168.1.26', { state: 4 }), row('192.168.1.27', { state: 4 })], [row('192.168.2.26')]]) assert.equal(await fixture(rows).recover(hint, '192.168.1.24:37125'), null);
  assert.equal(await fixture([row('192.168.1.26')]).recover({ ...hint, learnedAt: now - 31 * 86400000 }, '192.168.1.24:37125'), null);
});

test('one idle dynamic cache hint survives normal Windows aging, with reachable addresses preferred', async () => {
  const idle = row('192.168.1.26', { state: 4 });
  assert.deepEqual(await fixture([row(), idle]).recover(hint, '192.168.1.24:37125'), { address: '192.168.1.26:1', interfaceAddress: '192.168.1.100' });
  assert.deepEqual(await fixture([idle, row('192.168.1.27')]).recover(hint, '192.168.1.24:37125'), { address: '192.168.1.27:1', interfaceAddress: '192.168.1.100' });
  assert.equal(await fixture([idle, row('192.168.1.27'), row('192.168.1.28')]).recover(hint, '192.168.1.24:37125'), null);
});

test('missing or inaccessible OS cache remains optional and never attempts elevated access', async () => {
  let reads = 0;
  const f = fixture([], { read: async () => { reads++; throw new Error('Access denied'); } });
  assert.equal(await f.learn('192.168.1.24:37125'), null);
  assert.equal(await f.recover(hint, '192.168.1.24:37125'), null);
  assert.equal(reads, 2);
});
