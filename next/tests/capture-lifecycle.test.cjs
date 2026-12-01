'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { EventEmitter } = require('node:events');
const { CaptureService } = require('../desktop/capture.cjs');
const defer = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const until = async predicate => { const deadline = Date.now() + 2000; while (!predicate()) { if (Date.now() >= deadline) throw new Error('Fixture timed out'); await new Promise(resolve => setImmediate(resolve)); } };

function fixture(t, { sources, load } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'yuta-capture-lifecycle-'));
  const handlers = new Map(), windows = [], states = [];
  class Window extends EventEmitter {
    constructor(options) {
      super(); this.options = options; this.destroyed = false; this.sent = []; windows.push(this);
      this.webContents = new EventEmitter(); this.webContents.mainFrame = {};
      this.webContents.setWindowOpenHandler = () => {};
      this.webContents.session = { setPermissionCheckHandler() {}, setPermissionRequestHandler() {}, setDisplayMediaRequestHandler() {} };
      this.webContents.send = (...args) => this.sent.push(args);
    }
    setContentProtection() {} isDestroyed() { return this.destroyed; }
    loadFile(file) { return load ? load(this, file) : Promise.resolve(); }
    show() { assert.equal(this.destroyed, false); this.shown = true; }
    close() { this.destroy(); }
    destroy() { if (!this.destroyed) { this.destroyed = true; this.emit('closed'); } }
  }
  const e = { ipcMain: { handle: (name, fn) => handlers.set(name, fn) }, desktopCapturer: { getSources: sources || (async () => [{ display_id: '1' }]) }, BrowserWindow: Window };
  const capture = new CaptureService(e, directory, state => states.push(state), () => ({ id: 1, bounds: { width: 1000, height: 700 } }));
  const event = window => ({ sender: window.webContents, senderFrame: window.webContents.mainFrame });
  const status = (window, type) => handlers.get('capture:status')(event(window), { type });
  t.after(async () => {
    if (capture.worker && capture.state.status === 'recording') {
      const stopping = capture.stop(true); await status(capture.worker, 'stopped'); await stopping;
    }
    await capture.close();
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(directory).startsWith('yuta-capture-lifecycle-'));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  return { capture, windows, handlers, states, directory, event, status };
}
async function recorded(f) {
  const starting = f.capture.start({ mode: 'full' }); await until(() => f.capture.worker);
  await f.status(f.capture.worker, 'started'); await starting; return f.capture.worker;
}

test('Discard while source discovery is pending prevents worker creation and leaves no file', async t => {
  const sources = defer(), f = fixture(t, { sources: () => sources.promise });
  const starting = f.capture.start({ mode: 'full' }); await f.capture.stop(true);
  assert.equal(f.capture.state.status, 'idle'); sources.resolve([{ display_id: '1' }]); await starting;
  assert.equal(f.windows.length, 0); assert.deepEqual(fs.readdirSync(f.directory), []);
});

test('Stop while renderer awaits capture permission destroys it and settles startup', async t => {
  const f = fixture(t); const starting = f.capture.start({ mode: 'full', microphone: true });
  await until(() => f.capture.worker); const worker = f.capture.worker;
  await f.capture.stop(); await starting;
  assert.equal(worker.destroyed, true); assert.equal(f.capture.state.status, 'idle');
  assert.equal(f.capture.worker, null); assert.deepEqual(fs.readdirSync(f.directory), []);
  await assert.rejects(f.status(worker, 'started'), /Unknown capture window/);
});

test('Closing during discovery cancels and permanently closes the recorder', async t => {
  const sources = defer(), f = fixture(t, { sources: () => sources.promise });
  const starting = f.capture.start({ mode: 'full' }); await f.capture.close();
  sources.resolve([{ display_id: '1' }]); await starting;
  assert.equal(f.windows.length, 0); assert.equal(f.capture.state.status, 'idle');
  await assert.rejects(f.capture.start(), /closed/);
});

test('Closing area selection while its page loads does not reopen the picker', async t => {
  const loaded = defer(), f = fixture(t, { load: () => loaded.promise });
  const starting = f.capture.start({ mode: 'area' }); assert.equal(f.windows.length, 1);
  await f.capture.stop(true); loaded.resolve(); await starting;
  assert.equal(f.windows[0].destroyed, true); assert.equal(f.windows[0].shown, undefined);
  assert.equal(f.capture.state.status, 'idle'); assert.equal(f.capture.picker, null);
});

test('An old canceled discovery cannot overwrite a newer recording', async t => {
  const old = defer(), current = defer(); let requests = 0;
  const f = fixture(t, { sources: () => ++requests === 1 ? old.promise : current.promise });
  const first = f.capture.start(); await f.capture.stop(true); const second = f.capture.start();
  old.reject(new Error('Old request failed')); await first; assert.equal(f.capture.state.status, 'starting');
  current.resolve([{ display_id: '1' }]); await until(() => f.capture.worker);
  await f.status(f.capture.worker, 'started'); await second;
  assert.equal(f.capture.state.status, 'recording'); assert.equal(f.windows.length, 1);
});

test('Discard after Stop still discards the recording while final chunks are pending', async t => {
  const f = fixture(t), worker = await recorded(f);
  await f.handlers.get('capture:chunk')(f.event(worker), new Uint8Array([1, 2, 3]));
  const stopping = f.capture.stop(); assert.equal(f.capture.state.status, 'stopping');
  const discarding = f.capture.stop(true); await f.status(worker, 'stopped'); await Promise.all([stopping, discarding]);
  assert.equal(f.capture.state.status, 'idle'); assert.equal(f.capture.state.file, '');
  assert.deepEqual(fs.readdirSync(f.directory), []); assert.equal(worker.destroyed, true);
});

test('Normal recording still drains chunks and saves its complete file', async t => {
  const f = fixture(t), worker = await recorded(f);
  await f.handlers.get('capture:chunk')(f.event(worker), new Uint8Array([9, 8, 7]));
  const stopping = f.capture.stop(); await f.status(worker, 'stopped'); await stopping;
  assert.equal(f.capture.state.status, 'complete'); assert.deepEqual(fs.readFileSync(f.capture.state.file), Buffer.from([9, 8, 7]));
  assert.equal(fs.readdirSync(f.directory).length, 1); assert.equal(worker.destroyed, true);
});

test('Renderer crash during startup rejects once and removes the partial file', async t => {
  const f = fixture(t); const starting = f.capture.start(); const rejected = assert.rejects(starting, /capture process stopped/);
  await until(() => f.capture.worker); f.capture.worker.webContents.emit('render-process-gone');
  await rejected; assert.equal(f.capture.state.status, 'error'); assert.deepEqual(fs.readdirSync(f.directory), []);
});
