'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {StateStore} = require('../desktop/state.cjs');

test('restarting a completed timer immediately reports and saves its full duration', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'yuta-timer-restart-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  const store = new StateStore(directory);
  store.timer('timer.configure', {focusMinutes: 1});
  store.timer('timer.toggle', {}, 1000);
  assert.equal(store.tick(61000), true);
  assert.equal(store.data.timer.remaining, 0);

  store.timer('timer.toggle', {}, 62000);
  assert.equal(store.data.timer.running, true);
  assert.equal(store.data.timer.remaining, 60, 'The renderer must not show 0:00 until the next native tick');
  assert.equal(store.data.timer.deadline, 122000);
  assert.equal(JSON.parse(fs.readFileSync(store.file, 'utf8')).timer.remaining, 60);

  store.tick(64500);
  assert.equal(store.data.timer.remaining, 58);
  store.timer('timer.toggle', {}, 65000);
  assert.equal(store.data.timer.running, false);
  assert.equal(store.data.timer.remaining, 57);
  store.timer('timer.toggle', {}, 80000);
  assert.equal(store.data.timer.remaining, 57, 'A paused timer resumes its remaining time, not the preset');
  assert.equal(store.data.timer.deadline, 137000);
});
