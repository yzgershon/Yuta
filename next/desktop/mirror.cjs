'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { MirrorNative } = require('./mirror-native.cjs');

// Same USB/TCP classification as official scrcpy's adb_device.c, with a strict
// serial alphabet too. Never connect/pair or choose an implicit default device.
function usbSerial(id) { return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(id) && !/^emulator-/i.test(id) && !/adb-tls-connect/i.test(id); }
function parseDevices(output) {
  const found = new Map();
  for (const line of String(output).split(/\r?\n/)) {
    const match = /^([^\s]+)\s+(device|unauthorized|offline|recovery|bootloader|sideload|rescue|no permissions)(?:\s+(.*))?$/.exec(line.trim());
    if (!match || !usbSerial(match[1])) continue;
    const [, id, status, fields = ''] = match, model = /(?:^|\s)model:([^\s]+)/.exec(fields)?.[1];
    found.set(id, { id, name: (model || id).replace(/_/g, ' ').slice(0, 100), status });
  }
  return [...found.values()];
}
function toolEnvironment(tool, inherited = process.env) {
  const env = { ...inherited };
  for (const key of Object.keys(env)) if (/^(ANDROID_SERIAL|ANDROID_ADB_SERVER_(PORT|ADDRESS)|ADB_SERVER_SOCKET|ADB|ADB_MDNS|ADB_MDNS_AUTO_CONNECT|SCRCPY_SERVER_PATH|SCRCPY_ICON_PATH)$/i.test(key)) delete env[key];
  // Leave ADB's server address unset. Explicit tcp:127.0.0.1:5037 is treated as
  // a remote server by official adb and refuses a cold local server startup.
  // ADB_MDNS=0 disables discovery itself (mdns::is_enabled in official ADB).
  // AUTO_CONNECT alone still opens multicast listeners and may prompt Windows.
  // This affects newly started servers; never restart a shared user-owned server.
  return { ...env, ADB: tool.adb, SCRCPY_SERVER_PATH: tool.server || path.join(path.dirname(tool.scrcpy), 'scrcpy-server'), ADB_MDNS: '0', ADB_MDNS_AUTO_CONNECT: '0' };
}
function scrcpyArguments(id, title) {
  if (!usbSerial(id) || !/^YutaMirror-[a-f0-9]{32}$/.test(title)) throw new Error('Invalid mirror launch');
  return [`--serial=${id}`, `--window-title=${title}`, '--window-borderless', '--window-x=-30000', '--window-y=-30000', '--window-width=320', '--window-height=480', '--no-window-aspect-ratio-lock', '--render-fit=letterbox', '--background-color=101015', '--max-size=1600', '--max-fps=60', '--video-bit-rate=8M', '--video-buffer=0', '--no-audio', '--no-clipboard-autosync', '--no-power-on', '--no-mouse-hover', '--no-terminal-title'];
}
function command(file, args, options) {
  return new Promise((resolve, reject) => execFile(file, args, options, (error, stdout) => error ? reject(error) : resolve(String(stdout))));
}
function safeError(error) {
  // Avoid copying command stderr or any device-private details into the UI.
  const message = error?.message || String(error);
  if (error?.code === 'ENOENT') return 'Android mirror tools are missing. Install them in the phone panel.';
  if (error?.killed || error?.code === 'ETIMEDOUT') return 'The Android connection timed out. Check the USB cable and try again.';
  return message.startsWith('Command failed:') ? 'Could not communicate with the Android device. Check its USB connection.' : message.slice(0, 240);
}

class AndroidMirror {
  constructor({ tools, onUpdate = () => {}, native, run = command, launch = spawn, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), now = () => Date.now(), startupTimeout = 15000, pollInterval = 60 } = {}) {
    if (!tools?.inspect) throw new Error('Android mirror tools are required');
    Object.assign(this, { tools, onUpdate, native, run, launch, wait, now, startupTimeout, pollInterval });
    this.state = { phase: 'idle', devices: [], activeDevice: null, error: '' };
    this.generation = 0; this.scanGeneration = 0; this.disposed = false; this.session = null; this.host = null; this.requestedHost = null; this.listeners = [];
    this.rect = { x: 0, y: 0, width: 0, height: 0, visible: false }; this.timer = null;
  }
  snapshot() { return { ...this.state, devices: this.state.devices.map(d => ({ ...d })) }; }
  emit(patch) { Object.assign(this.state, patch); const state = this.snapshot(); try { this.onUpdate(state); } catch {} return state; }
  alive() { if (this.disposed) throw new Error('Android mirror is closed'); }
  async available(options) {
    const tool = await this.tools.inspect(options);
    if (!tool?.adb || !tool?.scrcpy) return null;
    return tool;
  }
  async devices(tool) { return parseDevices(await this.run(tool.adb, ['devices', '-l'], { windowsHide: true, timeout: 8000, maxBuffer: 128 * 1024, encoding: 'utf8', env: toolEnvironment(tool), cwd: path.dirname(tool.adb) })); }
  async listDevices() {
    this.alive(); const sequence = ++this.scanGeneration;
    if (!this.session) this.emit({ phase: 'checking', error: '' });
    try {
      const tool = await this.available(); if (this.disposed || sequence !== this.scanGeneration) return this.snapshot();
      if (!tool) return this.emit({ phase: 'missing', error: '' });
      const devices = await this.devices(tool);
      if (this.disposed || sequence !== this.scanGeneration) return this.snapshot();
      return this.emit({ devices, ...(!this.session ? { phase: 'ready', error: '' } : {}) });
    } catch (error) { if (!this.disposed && sequence === this.scanGeneration) this.emit({ ...(!this.session ? { phase: 'error' } : {}), error: safeError(error) }); return this.snapshot(); }
  }
  validHost(host) { return host && !host.isDestroyed?.() && typeof host.getNativeWindowHandle === 'function' && typeof host.on === 'function'; }
  unbind() { for (const [host, event, listener] of this.listeners) host.removeListener(event, listener); this.listeners = []; }
  bind(host) {
    this.unbind(); this.host = host;
    const listen = (event, fn) => { host.on(event, fn); this.listeners.push([host, event, fn]); };
    const update = () => this.sync();
    for (const event of ['resize', 'move', 'show', 'restore', 'focus', 'blur', 'always-on-top-changed']) listen(event, update);
    for (const event of ['hide', 'minimize']) listen(event, () => this.native?.hide());
    listen('closed', () => { if (this.host === host) void this.stop(); });
  }
  hostVisible() { return this.validHost(this.host) && this.host.isVisible() && !this.host.isMinimized(); }
  sync() {
    if (!this.session?.attached || !this.native) return null;
    try {
      const bounds = this.native.layout(this.rect, { visible: this.hostVisible(), zoom: this.host?.webContents?.getZoomFactor?.() || 1 });
      if (bounds === null && !this.session.closing) this.failedSession(this.session, 'The Android display is no longer available. Start mirroring again.');
      return bounds;
    } catch (error) { this.native.hide(); this.emit({ error: safeError(error) }); return null; }
  }
  setBounds(rect) {
    this.alive();
    if (!rect || !['x', 'y', 'width', 'height'].every(k => Number.isFinite(rect[k]) && Math.abs(rect[k]) <= 100000) || rect.width < 0 || rect.height < 0) throw new Error('Invalid mirror viewport');
    this.rect = { x: rect.x, y: rect.y, width: rect.width, height: rect.height, visible: rect.visible === true };
    this.sync(); return this.snapshot();
  }
  attach(host) {
    this.alive(); if (!this.validHost(host)) throw new Error('The mirror host is no longer available');
    this.native?.hide();
    // New renderer must send its own viewport before the child can become visible.
    this.rect = { ...this.rect, visible: false };
    this.requestedHost = host; this.bind(host);
    if (this.session?.attached) this.native.attach(host.getNativeWindowHandle());
    this.sync(); return this.snapshot();
  }
  async start({ id, host } = {}) {
    this.alive();
    if (!usbSerial(id)) throw new Error('Choose an authorized USB Android device');
    if (!this.validHost(host)) throw new Error('The mirror host is no longer available');
    if (this.session?.id === id && this.state.phase === 'live') { if (this.host !== host) this.attach(host); return this.snapshot(); }
    const generation = ++this.generation; ++this.scanGeneration; this.requestedHost = host;
    const canceled = () => this.disposed || generation !== this.generation;
    await this.finish(this.session); if (canceled()) return this.snapshot();
    if (!this.validHost(this.requestedHost)) return this.emit({ phase: 'error', activeDevice: null, error: 'The mirror host is no longer available' });
    this.bind(this.requestedHost);
    this.emit({ phase: 'starting', activeDevice: id, error: '' });
    let session;
    try {
      const tool = await this.available({ force: true }); if (canceled()) return this.snapshot();
      if (!tool) return this.emit({ phase: 'missing', error: '' });
      const devices = await this.devices(tool); if (canceled()) return this.snapshot();
      this.emit({ devices });
      const selected = devices.find(d => d.id === id);
      if (!selected || selected.status !== 'device') throw new Error(selected?.status === 'unauthorized' ? 'Authorize USB debugging on your Android phone, then refresh devices.' : 'The selected USB Android device is not ready. Reconnect it and refresh devices.');
      this.native ||= new MirrorNative();
      const title = 'YutaMirror-' + crypto.randomBytes(16).toString('hex');
      const child = this.launch(tool.scrcpy, scrcpyArguments(id, title), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], cwd: path.dirname(tool.scrcpy), env: toolEnvironment(tool) });
      session = { child, id, title, tool, attached: false, ended: false, closing: false, processError: null, log: '', generation };
      this.session = session;
      child.once('error', error => { session.processError = error; session.ended = true; if (this.session === session && session.attached && !session.closing) this.failedSession(session, safeError(error)); });
      child.once('exit', code => { session.ended = true; if (this.session === session && session.attached && !session.closing) this.failedSession(session, code === 0 ? 'The Android mirror was closed.' : 'The Android device disconnected. Reconnect it and start mirroring again.'); });
      // Drain bounded diagnostic output. Do not retain or relay phone contents.
      const output = chunk => { session.log = (session.log + String(chunk)).slice(-4096); };
      child.stdout?.on('data', output); child.stderr?.on('data', output);
      const deadline = this.now() + this.startupTimeout;
      while (!canceled() && !session.ended && this.now() < deadline) {
        if (child.pid) {
          const hwnd = this.native.find({ pid: child.pid, title });
          if (hwnd) {
            this.native.adopt(hwnd, { pid: child.pid, title }, this.host.getNativeWindowHandle());
            session.attached = true;
            this.sync();
            if (session.closing || canceled()) { await this.finish(session); return this.snapshot(); }
            // SDL handles incoming rotation. Reassert the fixed viewport only
            // when a host event or device rotation changes the native rectangle.
            this.timer = setInterval(() => this.sync(), 300); this.timer.unref?.();
            return this.emit({ phase: 'live', activeDevice: id, error: '' });
          }
        }
        await this.wait(this.pollInterval);
      }
      if (canceled()) { await this.finish(session); return this.snapshot(); }
      if (session.processError) throw session.processError;
      if (session.ended) throw new Error('Android mirroring could not start. Unlock your phone and check USB debugging.');
      throw new Error('Timed out waiting for the Android display. Check the USB cable and unlock your phone.');
    } catch (error) {
      if (session) await this.finish(session);
      if (!canceled()) this.emit({ phase: 'error', activeDevice: null, error: safeError(error) });
      return this.snapshot();
    }
  }
  failedSession(session, error) { void this.finish(session).then(() => { if (!this.disposed && !this.session && this.generation === session.generation) this.emit({ phase: 'error', activeDevice: null, error }); }); }
  async finish(session) {
    if (!session) return;
    if (session.finishing) return session.finishing;
    session.finishing = (async () => {
      session.closing = true;
      if (this.session === session) { clearInterval(this.timer); this.timer = null; this.unbind(); this.host = null; this.native?.close(); }
      if (!session.ended) {
        await Promise.race([new Promise(resolve => session.child.once('exit', resolve)), this.wait(350)]);
        if (!session.ended) { try { session.child.kill(); } catch {} await Promise.race([new Promise(resolve => session.child.once('exit', resolve)), this.wait(1200)]); }
      }
      if (this.session === session) { this.native?.release(); this.session = null; }
      // Never kill the shared ADB server or any unrelated scrcpy process.
    })();
    return session.finishing;
  }
  async stop() {
    ++this.generation; ++this.scanGeneration; this.requestedHost = null;
    const session = this.session;
    await this.finish(session);
    if (!session || this.session === null) { clearInterval(this.timer); this.timer = null; this.unbind(); this.host = null; this.native?.release(); return this.emit({ phase: 'idle', activeDevice: null, error: '' }); }
    return this.snapshot();
  }
  async dispose() { if (this.disposed) return; this.disposed = true; await this.stop(); }
}

module.exports = { AndroidMirror, parseDevices, usbSerial, scrcpyArguments, toolEnvironment };
