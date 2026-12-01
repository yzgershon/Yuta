'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { createForegroundReader } = require('../desktop/foreground.cjs');
const { shouldAvoid } = require('../desktop/placement.cjs');

function fixture() {
  const windows = new Map(), display = { bounds: { x: 0, y: 0, width: 1400, height: 900 } }; let current = 0n;
  const add = (id, fields = {}) => { windows.set(BigInt(id), { visible: true, minimized: false, maximized: false, caption: true, ex: 0, kind: 'Chrome_WidgetWin_1', process: 'gatedspace.exe', rect: { left: 0, top: 0, right: 1400, bottom: 850 }, ...fields }); return BigInt(id); };
  const read = handle => windows.get(BigInt(handle));
  const api = {
    GetForegroundWindow: () => current,
    GetAncestor: hwnd => read(hwnd)?.owner || hwnd,
    GetWindowRect: (hwnd, result) => { const window = read(hwnd); if (!window) return false; Object.assign(result, window.rect); return true; },
    IsWindow: hwnd => windows.has(BigInt(hwnd)), IsWindowVisible: hwnd => read(hwnd)?.visible,
    IsIconic: hwnd => read(hwnd)?.minimized, IsZoomed: hwnd => read(hwnd)?.maximized,
    GetWindowLongPtrW: (hwnd, index) => index === -20 ? read(hwnd)?.ex || 0 : read(hwnd)?.caption ? 0x00c00000 : 0,
    GetClassNameW: (hwnd, buffer) => { const value = read(hwnd)?.kind || ''; buffer.write(value, 'utf16le'); return value.length; },
    GetWindowThreadProcessId: (hwnd, buffer) => { buffer.writeUInt32LE(Number(hwnd)); return 1; },
    OpenProcess: (_flags, _inherit, pid) => BigInt(pid), CloseHandle: () => true,
    QueryFullProcessImageNameW: (pid, _flags, buffer, length) => { const file = 'C:\\fixture\\' + read(pid).process; buffer.write(file, 'utf16le'); length.writeUInt32LE(file.length); return true; }
  };
  const koffi = { struct: name => name, load: () => ({ func: signature => { const name = /\b([A-Za-z]\w*)\(/.exec(signature)[1]; if (!api[name]) throw new Error(name); return api[name]; } }) };
  const reader = createForegroundReader(koffi, { screenToDipRect: (_window, rect) => rect });
  return { reader, add, display, focus: hwnd => { current = hwnd; }, windows };
}

test('GatedSpace owned popups and tool overlays retain the underlying avoidance context', () => {
  const f = fixture(), main = f.add(1), owned = f.add(2, { owner: main, caption: false, rect: { left: 500, top: 200, right: 900, bottom: 500 } }), tool = f.add(3, { ex: 0x80, caption: false, rect: { left: 500, top: 200, right: 900, bottom: 500 } });
  f.focus(main); assert.equal(f.reader.read().handle, main);
  for (const overlay of [owned, tool]) { f.focus(overlay); const window = f.reader.read(); assert.equal(window.handle, main); assert.equal(shouldAvoid({ smartAvoidance: true, position: 'top' }, window, f.display, 700), true); }
});

test('Windows notification/password flyouts and Yuta-owned windows do not unflatten the app', () => {
  const f = fixture(), main = f.add(1, { process: 'chrome.exe' }), shell = f.add(2, { kind: 'Windows.UI.Core.CoreWindow', process: 'shellexperiencehost.exe' }), password = f.add(3, { kind: 'Credential Dialog', process: 'credentialuibroker.exe' }), yuta = f.add(4, { process: 'Yuta.exe' });
  f.focus(main); f.reader.read();
  for (const overlay of [shell, password, yuta]) { f.focus(overlay); const window = f.reader.read([yuta]); assert.equal(window.handle, main); assert.equal(window.transient, true); assert.equal(shouldAvoid({ smartAvoidance: true, position: 'top' }, window, f.display, 700), true); }
});

test('real app switches and the desktop clear avoidance without sticky same-app heuristics', () => {
  const f = fixture(), main = f.add(1), other = f.add(2, { process: 'notepad.exe', caption: true }), desktop = f.add(3, { kind: 'Progman', process: 'explorer.exe' }), separate = f.add(4, { caption: false, rect: { left: 300, top: 150, right: 1000, bottom: 700 } });
  f.focus(main); f.reader.read(); f.focus(other); assert.equal(shouldAvoid({ smartAvoidance: true, position: 'top' }, f.reader.read(), f.display, 700), false);
  f.focus(main); f.reader.read(); f.focus(separate); assert.equal(f.reader.read().handle, separate);
  assert.equal(shouldAvoid({ smartAvoidance: true, position: 'top' }, f.reader.read(), f.display, 700), false);
  f.focus(desktop); assert.equal(f.reader.read(), null);
});
