'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {frameUrl, ORIGIN} = require('../desktop/darch.cjs');

test('workspace tickets are confined to the current production embed route', () => {
  const ticket = 'dt.' + 'a'.repeat(32) + '.' + 'b'.repeat(43);
  const valid = ORIGIN + '/yuta#' + ticket;
  assert.equal(frameUrl(valid), valid);
  for (const route of [
    'https://darch-sepia.vercel.app/yuta', 'http://darch-rho.vercel.app/yuta',
    'https://example.com/yuta', ORIGIN + '/other', ORIGIN + '/yuta?target=external'
  ]) assert.throws(() => frameUrl(route + '#' + ticket));
  assert.throws(() => frameUrl(ORIGIN + '/yuta#bad'));
});

test('frame policy, message origin, and native account requests use the same Darch deployment', () => {
  const read = relative => fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');
  assert.equal(ORIGIN, 'https://darch-rho.vercel.app');
  assert.equal(read('index.html').match(/frame-src ([^;]+)/)[1], ORIGIN);
  assert.equal(read('src/darch.tsx').match(/const origin='([^']+)'/)[1], ORIGIN);
  assert.equal(read('darch/DarchService.cs').match(/const string Site = "([^"]+)"/)[1], ORIGIN + '/');
});
