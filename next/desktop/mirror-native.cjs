'use strict';

// Only windows discovered by an owned process ID and a random session title may
// be adopted. No desktop enumeration result is ever trusted by title alone.
const STYLE = { CHILD: 0x40000000n, POPUP: 0x80000000n, CAPTION: 0x00c00000n, THICKFRAME: 0x00040000n, SYSMENU: 0x00080000n, MINMAX: 0x00030000n, CLIPSIBLINGS: 0x04000000n, CLIPCHILDREN: 0x02000000n };
const EX = { APPWINDOW: 0x00040000n, TOOLWINDOW: 0x00000080n, TOPMOST: 0x00000008n, NOACTIVATE: 0x08000000n, TRANSPARENT: 0x00000020n };
let api;

function handle(value) {
  if (Buffer.isBuffer(value)) return value.length === 8 ? value.readBigUInt64LE() : BigInt(value.readUInt32LE());
  return BigInt(value || 0);
}

function viewportBounds(rect, client, scale = 1) {
  if (!rect || !['x', 'y', 'width', 'height'].every(k => Number.isFinite(rect[k])) || rect.width < 0 || rect.height < 0 || !(scale > 0 && scale <= 8)) throw new Error('Invalid mirror viewport');
  // CSS pixels from getBoundingClientRect are converted once to client pixels.
  // Intersect before positioning: the video must never obscure Yuta's chrome.
  const left = Math.max(0, Math.min(client.width, Math.round(rect.x * scale)));
  const top = Math.max(0, Math.min(client.height, Math.round(rect.y * scale)));
  const right = Math.max(left, Math.min(client.width, Math.round((rect.x + rect.width) * scale)));
  const bottom = Math.max(top, Math.min(client.height, Math.round((rect.y + rect.height) * scale)));
  return { x: left, y: top, width: right - left, height: bottom - top, visible: rect.visible === true && right > left && bottom > top };
}

function windowsApi() {
  if (api) return api;
  if (process.platform !== 'win32') throw new Error('Android mirroring requires Windows');
  const koffi = require('koffi'), u = koffi.load('user32.dll'), k = koffi.load('kernel32.dll'), g = koffi.load('gdi32.dll'), dwm = koffi.load('dwmapi.dll');
  const Rect = koffi.struct('YutaMirrorRect', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
  const Point = koffi.struct('YutaMirrorPoint', { x: 'int32', y: 'int32' });
  const Enum = koffi.proto('bool __stdcall YutaMirrorEnum(uintptr_t, intptr_t)');
  api = {
    enumWindows: u.func('bool __stdcall EnumWindows(YutaMirrorEnum*, intptr_t)'),
    valid: u.func('bool __stdcall IsWindow(uintptr_t)'),
    visible: u.func('bool __stdcall IsWindowVisible(uintptr_t)'),
    iconic: u.func('bool __stdcall IsIconic(uintptr_t)'),
    pid: u.func('uint32 __stdcall GetWindowThreadProcessId(uintptr_t, void*)'),
    title: u.func('int32 __stdcall GetWindowTextW(uintptr_t, void*, int32)'),
    getParent: u.func('uintptr_t __stdcall GetParent(uintptr_t)'),
    getWindow: u.func('uintptr_t __stdcall GetWindow(uintptr_t, uint32)'),
    setParent: u.func('uintptr_t __stdcall SetParent(uintptr_t, uintptr_t)'),
    getLong: u.func('intptr_t __stdcall GetWindowLongPtrW(uintptr_t, int32)'),
    setLong: u.func('intptr_t __stdcall SetWindowLongPtrW(uintptr_t, int32, intptr_t)'),
    client: u.func('bool __stdcall GetClientRect(uintptr_t, _Out_ YutaMirrorRect*)'),
    rectangle: u.func('bool __stdcall GetWindowRect(uintptr_t, _Out_ YutaMirrorRect*)'),
    toClient: u.func('bool __stdcall ScreenToClient(uintptr_t, _Inout_ YutaMirrorPoint*)'),
    toScreen: u.func('bool __stdcall ClientToScreen(uintptr_t, _Inout_ YutaMirrorPoint*)'),
    monitor: u.func('uintptr_t __stdcall MonitorFromRect(_In_ YutaMirrorRect*, uint32)'),
    cloaked: dwm.func('int32 __stdcall DwmGetWindowAttribute(uintptr_t, uint32, void*, uint32)'),
    dpi: u.func('uint32 __stdcall GetDpiForWindow(uintptr_t)'),
    show: u.func('bool __stdcall ShowWindow(uintptr_t, int32)'),
    enable: u.func('bool __stdcall EnableWindow(uintptr_t, bool)'),
    enabled: u.func('bool __stdcall IsWindowEnabled(uintptr_t)'),
    position: u.func('bool __stdcall SetWindowPos(uintptr_t, uintptr_t, int32, int32, int32, int32, uint32)'),
    post: u.func('bool __stdcall PostMessageW(uintptr_t, uint32, uintptr_t, intptr_t)'),
    region: u.func('int32 __stdcall SetWindowRgn(uintptr_t, uintptr_t, bool)'),
    rectRegion: g.func('uintptr_t __stdcall CreateRectRgn(int32, int32, int32, int32)'),
    readRegion: u.func('int32 __stdcall GetWindowRgn(uintptr_t, uintptr_t)'),
    regionBox: g.func('int32 __stdcall GetRgnBox(uintptr_t, _Out_ YutaMirrorRect*)'),
    deleteObject: g.func('bool __stdcall DeleteObject(uintptr_t)'),
    setError: k.func('void __stdcall SetLastError(uint32)'),
    error: k.func('uint32 __stdcall GetLastError()'),
    // Kept for the native hidden-window verification harness.
    create: u.func('uintptr_t __stdcall CreateWindowExW(uint32, str16, str16, uint32, int32, int32, int32, int32, uintptr_t, uintptr_t, uintptr_t, void*)'),
    destroy: u.func('bool __stdcall DestroyWindow(uintptr_t)')
  };
  return api;
}

class MirrorNative {
  constructor({ api: injected } = {}) { this.api = injected || windowsApi(); this.owned = null; this.parent = 0n; this.bounds = null; }
  identity(hwnd, pid, title) {
    if (!hwnd || !this.api.valid(hwnd)) return false;
    const bytes = Buffer.alloc(4); this.api.pid(hwnd, bytes);
    if (bytes.readUInt32LE() !== pid) return false;
    const text = Buffer.alloc(1024), count = this.api.title(hwnd, text, 512);
    return text.toString('utf16le', 0, Math.max(0, count) * 2) === title;
  }
  find({ pid, title }) {
    if (!Number.isInteger(pid) || pid <= 0 || typeof title !== 'string' || !title.startsWith('YutaMirror-')) throw new Error('Invalid mirror identity');
    let found = 0n;
    this.api.enumWindows(hwnd => { if (this.identity(hwnd, pid, title)) { found = handle(hwnd); return false; } return true; }, 0);
    return found;
  }
  adopt(hwnd, { pid, title }, parentHandle) {
    hwnd = handle(hwnd);
    if (!this.identity(hwnd, pid, title)) throw new Error('Mirror window identity changed');
    if (this.owned && this.owned.hwnd !== hwnd) throw new Error('A mirror window is already attached');
    this.owned = { hwnd, pid, title };
    this.attach(parentHandle);
  }
  current() { const o = this.owned; return o && this.identity(o.hwnd, o.pid, o.title) ? o.hwnd : 0n; }
  attach(parentHandle) {
    const hwnd = this.current(), parent = handle(parentHandle);
    if (!hwnd || !parent || !this.api.valid(parent)) throw new Error('The mirror host is no longer available');
    this.hide();
    const style = BigInt(this.api.getLong(hwnd, -16));
    // A real top-level SDL surface is required: WS_CHILD on Electron's layered
    // transparent HWND can stay blank even though size and visibility are valid.
    // Ownership supplies minimize/lifetime/Z-order semantics without reparenting
    // the GPU swap chain into Chromium's compositor.
    if (style & STYLE.CHILD) this.api.setParent(hwnd, 0);
    const popupStyle = (style & ~(STYLE.CHILD | STYLE.CAPTION | STYLE.THICKFRAME | STYLE.SYSMENU | STYLE.MINMAX)) | STYLE.POPUP;
    this.api.setLong(hwnd, -16, BigInt.asIntN(32, popupStyle));
    const ex = BigInt(this.api.getLong(hwnd, -20));
    this.api.setLong(hwnd, -20, BigInt.asIntN(32, (ex & ~(EX.APPWINDOW | EX.NOACTIVATE | EX.TRANSPARENT)) | EX.TOOLWINDOW));
    this.api.setError(0); this.api.setLong(hwnd, -8, parent);
    if (handle(this.api.getWindow(hwnd, 4)) !== parent) throw new Error(`Could not attach the Android display (${this.api.error()})`);
    this.parent = parent; this.bounds = null;
    // Frame change, no activation. Subsequent positioning is driven by the host.
    this.api.position(hwnd, 0, -30000, -30000, 1, 1, 0x0034);
  }
  layout(rect, { zoom = 1, visible = true } = {}) {
    const hwnd = this.current();
    if (!hwnd || !this.parent || !this.api.valid(this.parent)) { this.hide(); return null; }
    const client = {}; if (!this.api.client(this.parent, client)) { this.hide(); return null; }
    const scale = (this.api.dpi(this.parent) || 96) / 96 * zoom;
    const bounds = viewportBounds(rect, { width: client.right - client.left, height: client.bottom - client.top }, scale);
    const screen = { x: bounds.x, y: bounds.y };
    if (!this.api.toScreen(this.parent, screen)) { this.hide(); return null; }
    const displayRect = { left: screen.x, top: screen.y, right: screen.x + bounds.width, bottom: screen.y + bounds.height };
    const cloak = Buffer.alloc(4); this.api.cloaked(this.parent, 14, cloak, 4);
    bounds.visible = bounds.visible && visible && this.api.visible(this.parent) && this.api.enabled(this.parent) && !this.api.iconic(this.parent) && !cloak.readUInt32LE() && !!this.api.monitor(displayRect, 0);
    const previous = this.bounds;
    const actual = {}; this.api.rectangle(hwnd, actual);
    const movedByClient = actual.left !== screen.x || actual.top !== screen.y || actual.right - actual.left !== bounds.width || actual.bottom - actual.top !== bounds.height;
    if (!bounds.visible) this.hide();
    const ownerTopmost = !!(BigInt(this.api.getLong(this.parent, -20)) & EX.TOPMOST), popupTopmost = !!(BigInt(this.api.getLong(hwnd, -20)) & EX.TOPMOST);
    if (ownerTopmost !== popupTopmost) {
      this.hide(); this.api.position(hwnd, ownerTopmost ? BigInt.asUintN(64, -1n) : BigInt.asUintN(64, -2n), 0, 0, 0, 0, 0x0213);
    }
    // Place immediately above the owner, never unconditionally HWND_TOP. An
    // unrelated foreground window which covers Yuta must cover its video too.
    let aboveOwner = handle(this.api.getWindow(this.parent, 3));
    const zChanged = aboveOwner !== hwnd;
    if (aboveOwner === hwnd) aboveOwner = handle(this.api.getWindow(hwnd, 3));
    if (movedByClient || zChanged || !previous || ['x', 'y', 'width', 'height'].some(k => previous[k] !== bounds[k])) {
      if (!this.api.position(hwnd, aboveOwner, screen.x, screen.y, Math.max(1, bounds.width), Math.max(1, bounds.height), 0x0210)) throw new Error('Could not resize the Android display');
    }
    if (!previous || previous.width !== bounds.width || previous.height !== bounds.height) {
      const region = this.api.rectRegion(0, 0, bounds.width, bounds.height);
      if (!region) throw new Error('Could not clip the Android display');
      if (!this.api.region(hwnd, region, true)) { this.api.deleteObject(region); throw new Error('Could not clip the Android display'); }
      // Successful SetWindowRgn transfers region ownership to Windows.
    }
    if (bounds.visible) {
      if (!this.api.enabled(hwnd)) this.api.enable(hwnd, true);
      if (!previous?.visible || !this.api.visible(hwnd)) this.api.show(hwnd, 4);
    }
    this.bounds = bounds;
    return { ...bounds };
  }
  hide() {
    const hwnd = this.current(); if (hwnd) { this.api.enable(hwnd, false); this.api.show(hwnd, 0); }
    if (this.bounds) this.bounds.visible = false;
  }
  close() { const hwnd = this.current(); this.hide(); if (hwnd) this.api.post(hwnd, 0x0010, 0, 0); }
  release() { this.hide(); this.owned = null; this.parent = 0n; this.bounds = null; }
  snapshot() {
    const hwnd = this.current(); if (!hwnd) return null;
    const rect = {}; this.api.rectangle(hwnd, rect);
    return { handle: String(hwnd), parent: String(this.api.getWindow(hwnd, 4)), mode: 'owned-popup', visible: this.api.visible(hwnd), rect, bounds: this.bounds && { ...this.bounds } };
  }
}

module.exports = { MirrorNative, viewportBounds, handle, windowsApi };
