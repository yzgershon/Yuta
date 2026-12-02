'use strict';
const fs = require('node:fs');
const path = require('node:path');

const CLIPBOARD_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

// Pinning never changes copied-at. An old pin becomes eligible for expiry on
// the next sweep after unpinning; recent content gets only its remaining week.
function pruneClipboard(items, now = Date.now()) {
  return items.filter(item => item.pinned || now - item.createdAt < CLIPBOARD_RETENTION_MS)
    .sort((a, b) => b.createdAt - a.createdAt);
}

// Keep the existing encrypted JSON and per-image .bin format. The adapters let
// isolated tests exercise persistence without reading the Windows clipboard.
function saveClipboardHistory({directory, storage, assets}, items) {
  if (!storage.isEncryptionAvailable()) throw new Error('Windows data protection is unavailable');
  const file = path.join(directory, 'clipboard.bin');
  const persisted = items.map(item => ({...item, preview: assets.persist(item.preview)}));
  const encrypted = storage.encryptString(JSON.stringify(persisted));
  fs.mkdirSync(directory, {recursive: true});
  fs.writeFileSync(file + '.tmp', encrypted);
  fs.renameSync(file + '.tmp', file);
  // Only remove image bytes after their updated encrypted index is committed.
  assets.retainClips(items.map(item => item.id));
  const folder = path.join(directory, 'clipboard');
  if (fs.existsSync(folder)) {
    const live = new Set(items.filter(item => item.kind === 'image').map(item => item.id + '.bin'));
    for (const name of fs.readdirSync(folder)) {
      if (/^[a-f0-9]{64}\.bin$/.test(name) && !live.has(name)) {
        fs.rmSync(path.join(folder, name), {force: true});
      }
    }
  }
}

function loadClipboardHistory(options, now = Date.now()) {
  const {directory, storage, assets, thumbnail} = options;
  const file = path.join(directory, 'clipboard.bin');
  if (!fs.existsSync(file)) return [];
  const saved = JSON.parse(storage.decryptString(fs.readFileSync(file)));
  const items = pruneClipboard(saved, now).map(item => ({
    ...item,
    preview: assets.add('clip:' + item.id,
      item.kind === 'image' && item.preview?.startsWith('data:image/')
        ? thumbnail(item.preview) : item.preview),
  }));
  // Startup is also an expiry sweep, including encrypted files left while shut.
  if (items.length !== saved.length) saveClipboardHistory(options, items);
  return items;
}

module.exports = {CLIPBOARD_RETENTION_MS, pruneClipboard, saveClipboardHistory, loadClipboardHistory};
