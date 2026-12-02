'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const {CLIPBOARD_RETENTION_MS: WEEK, pruneClipboard, saveClipboardHistory, loadClipboardHistory} = require('../desktop/clipboard-history.cjs');
const {ImageAssets} = require('../desktop/assets.cjs');

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 2, 12);
const clip = (id, age, pinned = false, extra = {}) => ({
  id: crypto.createHash('sha256').update(id).digest('hex'), kind: 'text', text: id,
  createdAt: NOW - age, pinned, ...extra,
});

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'yuta-clipboard-history-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  // Real encryption in the isolated test, deliberately not Windows DPAPI or a
  // personal profile. The production adapter remains Electron safeStorage.
  const key = crypto.randomBytes(32);
  const storage = {
    isEncryptionAvailable: () => true,
    encryptString(text) {
      const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const bytes = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), bytes]);
    },
    decryptString(bytes) {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(12, 28));
      return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
    },
  };
  return {directory, storage, assets: new ImageAssets(), thumbnail: preview => preview};
}

test('rolling seven days expires at the exact boundary, not at midnight', () => {
  const recent = clip('just inside', WEEK - 1), boundary = clip('boundary', WEEK), old = clip('old', WEEK + 1);
  const kept = pruneClipboard([old, recent, boundary], NOW);
  assert.deepEqual(kept.map(item => item.text), ['just inside']);
  assert.equal(pruneClipboard([recent], NOW + 1).length, 0);
  assert.equal(pruneClipboard([clip('six days', 6 * DAY)], NOW).length, 1);
});

test('there is no count eviction for recent copies or pinned copies', () => {
  const recent = Array.from({length: 180}, (_, i) => clip('recent ' + i, i * 1000));
  const pins = Array.from({length: 80}, (_, i) => clip('old pin ' + i, (30 + i) * DAY, true));
  const before = structuredClone([...pins, ...recent]);
  const kept = pruneClipboard(before, NOW);
  assert.equal(kept.length, 260);
  assert.deepEqual(kept.slice(0, 180), recent);
  assert.deepEqual(before, [...pins, ...recent], 'Pruning must not mutate caller ordering or item data');
});

test('unpinning uses the original copy time on the next sweep', () => {
  const old = clip('old pin', 30 * DAY, true), recent = clip('recent pin', 6 * DAY, true);
  const copiedAt = [old.createdAt, recent.createdAt];
  assert.equal(pruneClipboard([old, recent], NOW).length, 2);
  old.pinned = false;
  recent.pinned = false;
  assert.deepEqual([old.createdAt, recent.createdAt], copiedAt);
  assert.deepEqual(pruneClipboard([old, recent], NOW), [recent]);
  assert.equal(pruneClipboard([recent], NOW + DAY).length, 0, 'Unpinning does not start a new week');
});

test('old encrypted schema loads without losing text, pins or original image bytes', t => {
  const options = fixture(t);
  const image = clip('image', 60 * DAY, true, {
    kind: 'image', text: '', width: 2, height: 2,
    preview: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVQImWP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==',
  });
  const text = clip('private fixture text', 5 * DAY), expired = clip('expired', 8 * DAY);
  const imageFile = path.join(options.directory, 'clipboard', image.id + '.bin');
  fs.mkdirSync(path.dirname(imageFile));
  const encryptedImage = options.storage.encryptString('unchanged original image bytes');
  fs.writeFileSync(imageFile, encryptedImage);
  // Exact pre-change format: encrypted JSON array, preview persisted as data URL.
  const file = path.join(options.directory, 'clipboard.bin');
  fs.writeFileSync(file, options.storage.encryptString(JSON.stringify([image, text, expired])));
  const loaded = loadClipboardHistory(options, NOW);
  assert.equal(loaded.length, 2);
  assert.equal(loaded[0].text, text.text);
  assert.equal(loaded[1].createdAt, image.createdAt);
  assert.equal(loaded[1].pinned, true);
  assert.match(loaded[1].preview, /^yuta-asset:/);
  assert.equal(options.assets.persist(loaded[1].preview), image.preview);
  assert.deepEqual(fs.readFileSync(imageFile), encryptedImage);
  assert.ok(!fs.readFileSync(file).includes(Buffer.from(text.text)), 'No plaintext index on disk');
  const persisted = JSON.parse(options.storage.decryptString(fs.readFileSync(file)));
  assert.deepEqual(persisted, [text, image]);
  const restarted = {...options, assets: new ImageAssets()};
  assert.deepEqual(loadClipboardHistory(restarted, NOW).map(item => [item.id, item.pinned, item.createdAt]),
    loaded.map(item => [item.id, item.pinned, item.createdAt]));
});

test('expiry removes only orphan image payloads after the encrypted index is saved', t => {
  const options = fixture(t), image = clip('old image', 9 * DAY, false, {kind: 'image'});
  const pin = clip('pinned image', 90 * DAY, true, {kind: 'image'});
  const folder = path.join(options.directory, 'clipboard');
  fs.mkdirSync(folder);
  for (const item of [image, pin]) fs.writeFileSync(path.join(folder, item.id + '.bin'), 'encrypted fixture bytes');
  fs.writeFileSync(path.join(folder, 'unrelated-file.bin'), 'leave alone');
  fs.writeFileSync(path.join(options.directory, 'clipboard.bin'), options.storage.encryptString(JSON.stringify([image, pin])));
  assert.deepEqual(loadClipboardHistory(options, NOW).map(item => item.id), [pin.id]);
  assert.equal(fs.existsSync(path.join(folder, image.id + '.bin')), false);
  assert.equal(fs.readFileSync(path.join(folder, pin.id + '.bin'), 'utf8'), 'encrypted fixture bytes');
  assert.equal(fs.readFileSync(path.join(folder, 'unrelated-file.bin'), 'utf8'), 'leave alone');
});

test('unpin persists without resetting copied-at, then a restart sweeps the old item', t => {
  const options = fixture(t), pin = clip('long-lived pin', 90 * DAY, true);
  saveClipboardHistory(options, [pin]);
  const loaded = loadClipboardHistory(options, NOW);
  loaded[0].pinned = false;
  saveClipboardHistory(options, loaded);
  const file = path.join(options.directory, 'clipboard.bin');
  const saved = JSON.parse(options.storage.decryptString(fs.readFileSync(file)));
  assert.equal(saved[0].createdAt, pin.createdAt);
  assert.equal(saved[0].pinned, false);
  assert.deepEqual(loadClipboardHistory(options, NOW), []);
  assert.deepEqual(JSON.parse(options.storage.decryptString(fs.readFileSync(file))), []);
});

test('encryption failure preserves the old index, full-size image and thumbnail', t => {
  const options = fixture(t), image = clip('keep image', 0, true, {kind: 'image'});
  const preview = options.assets.add('clip:' + image.id, 'data:image/png;base64,YQ==');
  image.preview = preview;
  const folder = path.join(options.directory, 'clipboard');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, image.id + '.bin'), 'encrypted image');
  saveClipboardHistory(options, [image]);
  const before = fs.readFileSync(path.join(options.directory, 'clipboard.bin'));
  options.storage.encryptString = () => { throw new Error('Test encryption failure'); };
  assert.throws(() => saveClipboardHistory(options, []), /Test encryption failure/);
  assert.deepEqual(fs.readFileSync(path.join(options.directory, 'clipboard.bin')), before);
  assert.equal(fs.existsSync(path.join(folder, image.id + '.bin')), true);
  assert.equal(options.assets.persist(preview), 'data:image/png;base64,YQ==');
});

test('unavailable encryption and corrupt encrypted data never overwrite existing files', t => {
  const options = fixture(t), file = path.join(options.directory, 'clipboard.bin');
  fs.writeFileSync(file, 'fixture corrupt encrypted bytes');
  options.storage.isEncryptionAvailable = () => false;
  assert.throws(() => saveClipboardHistory(options, [clip('new', 0)]), /data protection/);
  assert.throws(() => loadClipboardHistory(options, NOW));
  assert.equal(fs.readFileSync(file, 'utf8'), 'fixture corrupt encrypted bytes');
});
