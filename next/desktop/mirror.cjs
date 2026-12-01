'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { MirrorNative } = require('./mirror-native.cjs');
const { wirelessAddress, isWirelessAddress, wirelessCommand, wirelessFailure, wirelessErrorMessage } = require('./mirror-wireless.cjs');

// Never choose an implicit default device. Wi-Fi devices must have an explicit
// numeric local endpoint, and wireless connection actions are always user-led.
function usbSerial(id) { return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(id) && !/^emulator-/i.test(id) && !/adb-tls-connect/i.test(id); }
function deviceSerial(id) { return usbSerial(id) || isWirelessAddress(id); }
function parseDevices(output, wirelessAddresses = new Set()) {
  const found = new Map();
  for (const line of String(output).split(/\r?\n/)) {
    const match = /^([^\s]+)\s+(device|unauthorized|offline|recovery|bootloader|sideload|rescue|no permissions)(?:\s+(.*))?$/.exec(line.trim());
    if (!match || !deviceSerial(match[1]) || (!usbSerial(match[1]) && !wirelessAddresses.has(match[1]))) continue;
    const [, id, status, fields = ''] = match, model = /(?:^|\s)model:([^\s]+)/.exec(fields)?.[1];
    found.set(id, { id, name: (model || id).replace(/_/g, ' ').slice(0, 100), status, transport: usbSerial(id) ? 'usb' : 'wifi' });
  }
  return [...found.values()];
}
function toolEnvironment(tool, inherited = process.env) {
  const env = { ...inherited };
  for (const key of Object.keys(env)) if (/^(ANDROID_SERIAL|ANDROID_ADB_SERVER_(PORT|ADDRESS)|ADB_SERVER_SOCKET|ADB|ADB_TRACE|ADB_MDNS|ADB_MDNS_AUTO_CONNECT|SCRCPY_SERVER_PATH|SCRCPY_ICON_PATH)$/i.test(key)) delete env[key];
  // Leave ADB's server address unset. Explicit tcp:127.0.0.1:5037 is treated as
  // a remote server by official adb and refuses a cold local server startup.
  // ADB_MDNS=0 disables discovery itself (mdns::is_enabled in official ADB).
  // AUTO_CONNECT alone still opens multicast listeners and may prompt Windows.
  // This affects newly started servers; never restart a shared user-owned server.
  return { ...env, ADB: tool.adb, SCRCPY_SERVER_PATH: tool.server || path.join(path.dirname(tool.scrcpy), 'scrcpy-server'), ADB_MDNS: '0', ADB_MDNS_AUTO_CONNECT: '0' };
}
function scrcpyArguments(id, title) {
  if (!deviceSerial(id) || !/^YutaMirror-[a-f0-9]{32}$/.test(title)) throw new Error('Invalid mirror launch');
  return [`--serial=${id}`, `--window-title=${title}`, '--window-borderless', '--window-x=-30000', '--window-y=-30000', '--window-width=320', '--window-height=480', '--no-window-aspect-ratio-lock', '--render-fit=letterbox', '--background-color=101015', '--max-size=1600', '--max-fps=60', '--video-bit-rate=8M', '--video-buffer=0', '--no-audio', '--no-clipboard-autosync', '--no-power-on', '--no-mouse-hover', '--no-terminal-title'];
}
// scrcpy logs the decoded video size at INFO level each time it (re)creates its
// texture: on the first frame and after every rotation or encoder size change.
// Only this exact line is read; nothing else from the client's log is published.
// Forms seen in the pinned 5.0.1 client: "Texture: WxH" (software interop) and
// "Texture (D3D11VA): WxH" (hardware interop).
const TEXTURE_LINE = /^(?:INFO:\s+)?Texture(?: \([A-Za-z0-9]{1,16}\))?: (\d{1,5})x(\d{1,5})$/;
function textureSize(line) {
  const match = TEXTURE_LINE.exec(String(line).trim());
  if (!match) return null;
  const width = Number(match[1]), height = Number(match[2]);
  return width >= 16 && height >= 16 && width <= 16384 && height <= 16384 && width <= height * 8 && height <= width * 8 ? { width, height } : null;
}
function command(file, args, options) {
  return new Promise((resolve, reject) => execFile(file, args, options, (error, stdout) => error ? reject(error) : resolve(String(stdout))));
}
function safeError(error) {
  // Avoid copying command stderr or any device-private details into the UI.
  const message = error?.message || String(error);
  if (error?.code === 'ENOENT') return 'Android mirror tools are missing. Install them in the phone panel.';
  if (error?.killed || error?.code === 'ETIMEDOUT') return 'The Android connection timed out. Check the phone connection and try again.';
  return message.startsWith('Command failed:') ? 'Could not communicate with the Android device. Check its connection.' : message.slice(0, 240);
}

class AndroidMirror {
  constructor({ tools, onUpdate = () => {}, native, run = command, wirelessRun = wirelessCommand, restoredEndpoint, launch = spawn, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), now = () => Date.now(), startupTimeout = 15000, pollInterval = 60 } = {}) {
    if (!tools?.inspect) throw new Error('Android mirror tools are required');
    Object.assign(this, { tools, onUpdate, native, run, wirelessRun, launch, wait, now, startupTimeout, pollInterval });
    this.state = { phase: 'idle', devices: [], activeDevice: null, error: '', video: null, wireless: { phase: 'idle', address: null, error: '' } };
    this.wirelessOperation = null; this.wirelessGeneration = 0;
    this.allowedWireless = new Set(); if (isWirelessAddress(restoredEndpoint)) this.allowedWireless.add(restoredEndpoint);
    this.generation = 0; this.scanGeneration = 0; this.disposed = false; this.session = null; this.host = null; this.requestedHost = null; this.listeners = [];
    this.rect = { x: 0, y: 0, width: 0, height: 0, visible: false }; this.timer = null;
  }
  snapshot() { return { ...this.state, devices: this.state.devices.map(d => ({ ...d })), video: this.state.video ? { ...this.state.video } : null, wireless: { ...this.state.wireless } }; }
  emit(patch) {
    Object.assign(this.state, patch);
    // The video size belongs to the running session only.
    if (this.state.phase !== 'starting' && this.state.phase !== 'live') this.state.video = null;
    const state = this.snapshot(); try { this.onUpdate(state); } catch {} return state;
  }
  readVideo(session, stream, chunk) {
    // Bounded line assembly per stream; a partial line never grows past 512 characters.
    const lines = (session.partial[stream] + String(chunk)).split(/\r?\n/);
    session.partial[stream] = lines.pop().slice(-512);
    for (const line of lines) {
      const size = textureSize(line); if (!size) continue;
      session.video = size;
      if (this.session !== session || session.closing || this.disposed) continue;
      const current = this.state.video;
      if (!current || current.width !== size.width || current.height !== size.height) this.emit({ video: { ...size } });
    }
  }
  alive() { if (this.disposed) throw new Error('Android mirror is closed'); }
  async available(options) {
    const tool = await this.tools.inspect(options);
    if (!tool?.adb || !tool?.scrcpy) return null;
    return tool;
  }
  async devices(tool, wirelessAddresses = this.allowedWireless) { return parseDevices(await this.run(tool.adb, ['devices', '-l'], { windowsHide: true, timeout: 8000, maxBuffer: 128 * 1024, encoding: 'utf8', env: toolEnvironment(tool), cwd: path.dirname(tool.adb) }), wirelessAddresses); }
  async listDevices() {
    this.alive(); const sequence = ++this.scanGeneration;
    if (!this.session) this.emit({ phase: 'checking', error: '' });
    try {
      const tool = await this.available(); if (this.disposed || sequence !== this.scanGeneration) return this.snapshot();
      if (!tool) return this.emit({ phase: 'missing', error: '' });
      const devices = await this.devices(tool);
      if (this.disposed || sequence !== this.scanGeneration) return this.snapshot();
      if (!this.wirelessOperation && this.state.wireless.phase === 'connected' && !devices.some(d => d.id === this.state.wireless.address && d.status === 'device')) this.emit({ wireless: { ...this.state.wireless, phase: 'disconnected', error: 'The phone disconnected. Reconnect using its current Wireless debugging address.' } });
      return this.emit({ devices, ...(!this.session ? { phase: 'ready', error: '' } : {}) });
    } catch (error) { if (!this.disposed && sequence === this.scanGeneration) this.emit({ ...(!this.session ? { phase: 'error' } : {}), error: safeError(error) }); return this.snapshot(); }
  }
  pairWireless({ address, code } = {}) {
    this.alive(); address = wirelessAddress(address);
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new Error('Enter the six-digit pairing code shown on your phone.');
    return this.wirelessAction('pair', address, code);
  }
  connectWireless({ address } = {}) { this.alive(); return this.wirelessAction('connect', wirelessAddress(address)); }
  disconnectWireless({ address } = {}) { this.alive(); address = wirelessAddress(address); if (!this.allowedWireless.has(address)) throw new Error('Choose a Wi-Fi phone connected through Yuta.'); return this.wirelessAction('disconnect', address); }
  cancelWireless() {
    ++this.wirelessGeneration; const operation = this.wirelessOperation; this.wirelessOperation = null; operation?.abort();
    if (operation) this.emit({ wireless: { ...this.state.wireless, phase: 'idle', error: '' } });
    return this.snapshot();
  }
  async wirelessAction(action, address, code) {
    if (this.wirelessOperation) throw new Error('Wait for the current wireless connection to finish, or cancel it first.');
    const operation = new AbortController(), sequence = ++this.wirelessGeneration, previouslyAllowed = this.allowedWireless.has(address); this.wirelessOperation = operation; ++this.scanGeneration;
    const canceled = () => this.disposed || operation.signal.aborted || sequence !== this.wirelessGeneration;
    this.emit({ wireless: { phase: action === 'pair' ? 'pairing' : action === 'connect' ? 'connecting' : 'disconnecting', address, error: '' } });
    try {
      const tool = await this.available({ force: true }); if (canceled()) return this.snapshot();
      if (!tool) throw Object.assign(new Error('Missing tools'), { wirelessReason: 'missing' });
      // Explicit disconnect affects only the selected endpoint and its mirror.
      // Pair/connect never stop an existing USB or Wi-Fi session.
      if (action === 'disconnect' && this.state.activeDevice === address) {
        ++this.generation; this.requestedHost = null; await this.finish(this.session);
        if (canceled()) return this.snapshot(); this.unbind(); this.host = null; this.native?.release(); this.emit({ phase: 'idle', activeDevice: null, error: '' });
      }
      const output = await this.wirelessRun(tool.adb, [action, address], { cwd: path.dirname(tool.adb), env: toolEnvironment(tool), timeout: action === 'pair' ? 30000 : 15000, signal: operation.signal }, code); code = undefined;
      if (canceled()) return this.snapshot();
      const escapedAddress = address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (action === 'pair') {
        if (!new RegExp(`Successfully paired to ${escapedAddress}(?:\\s|$)`, 'i').test(output)) throw wirelessFailure(output, action);
        return this.emit({ wireless: { phase: 'paired', address, error: '' } });
      }
      if (action === 'connect' && !new RegExp(`^(?:already )?connected to ${escapedAddress}\\s*$`, 'mi').test(output)) throw wirelessFailure(output, action);
      // A candidate is visible only to this validation scan. Cancellation or
      // failed authorization must never widen the shared launch allowlist.
      const scanAddresses = action === 'connect' ? new Set([...this.allowedWireless, address]) : this.allowedWireless;
      let devices = [];
      for (let attempt = 0; attempt < 3; attempt++) {
        devices = await this.devices(tool, scanAddresses); if (canceled()) return this.snapshot();
        const ready = devices.some(d => d.id === address && d.status === 'device');
        if (action === 'disconnect' || ready) break;
        if (attempt < 2) await this.wait(300);
      }
      if (canceled()) return this.snapshot();
      const selected = devices.find(d => d.id === address);
      if (action === 'connect' && selected?.status !== 'device') throw Object.assign(new Error('Phone not ready'), { wirelessReason: selected?.status === 'unauthorized' ? 'authentication' : 'offline' });
      if (action === 'disconnect' && selected?.status === 'device') throw new Error('The phone is still connected. Try disconnecting this address again.');
      if (action === 'connect') this.allowedWireless.add(address);
      if (action === 'disconnect') this.allowedWireless.delete(address);
      ++this.scanGeneration; this.emit({ devices });
      return this.emit({ wireless: { phase: action === 'connect' ? 'connected' : 'disconnected', address, error: '' } });
    } catch (error) {
      if (action === 'connect' && !previouslyAllowed && this.wirelessGeneration === sequence) this.allowedWireless.delete(address);
      // Never propagate command errors: they may include a pairing secret or
      // private diagnostics supplied by the external client.
      if (!canceled()) this.emit({ wireless: { phase: 'error', address, error: wirelessErrorMessage(error, action) } });
      return this.snapshot();
    } finally { code = undefined; if (this.wirelessOperation === operation) this.wirelessOperation = null; }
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
    if (!deviceSerial(id) || (!usbSerial(id) && !this.allowedWireless.has(id))) throw new Error('Choose an authorized Android device connected through Yuta');
    if (this.wirelessOperation) throw new Error('Wait for the wireless connection to finish before starting the mirror.');
    if (!this.validHost(host)) throw new Error('The mirror host is no longer available');
    if (this.session?.id === id && this.state.phase === 'live') { if (this.host !== host) this.attach(host); return this.snapshot(); }
    const generation = ++this.generation; ++this.scanGeneration; this.requestedHost = host;
    const canceled = () => this.disposed || generation !== this.generation;
    await this.finish(this.session); if (canceled()) return this.snapshot();
    if (!this.validHost(this.requestedHost)) return this.emit({ phase: 'error', activeDevice: null, error: 'The mirror host is no longer available' });
    this.bind(this.requestedHost);
    this.emit({ phase: 'starting', activeDevice: id, error: '', video: null });
    let session;
    try {
      const tool = await this.available({ force: true }); if (canceled()) return this.snapshot();
      if (!tool) return this.emit({ phase: 'missing', error: '' });
      const devices = await this.devices(tool); if (canceled()) return this.snapshot();
      this.emit({ devices });
      const selected = devices.find(d => d.id === id);
      if (!selected || selected.status !== 'device') throw new Error(selected?.status === 'unauthorized' ? usbSerial(id) ? 'Authorize USB debugging on your Android phone, then refresh devices.' : 'Pair this Android phone over Wi-Fi, then connect and refresh devices.' : 'The selected Android device is not ready. Reconnect it and refresh devices.');
      this.native ||= new MirrorNative();
      const title = 'YutaMirror-' + crypto.randomBytes(16).toString('hex');
      const child = this.launch(tool.scrcpy, scrcpyArguments(id, title), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], cwd: path.dirname(tool.scrcpy), env: toolEnvironment(tool) });
      session = { child, id, title, tool, attached: false, ended: false, closing: false, processError: null, log: '', partial: { stdout: '', stderr: '' }, video: null, generation };
      this.session = session;
      child.once('error', error => { session.processError = error; session.ended = true; if (this.session === session && session.attached && !session.closing) this.failedSession(session, safeError(error)); });
      child.once('exit', code => { session.ended = true; if (this.session === session && session.attached && !session.closing) this.failedSession(session, code === 0 ? 'The Android mirror was closed.' : 'The Android device disconnected. Reconnect it and start mirroring again.'); });
      // Drain bounded diagnostic output. Do not retain or relay phone contents.
      // The only value read from it is the decoded video size (see textureSize).
      const output = stream => chunk => { session.log = (session.log + String(chunk)).slice(-4096); this.readVideo(session, stream, chunk); };
      child.stdout?.on('data', output('stdout')); child.stderr?.on('data', output('stderr'));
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
      if (session.ended) throw new Error('Android mirroring could not start. Unlock your phone and check its debugging connection.');
      throw new Error('Timed out waiting for the Android display. Check the phone connection and unlock your phone.');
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
    this.cancelWireless();
    ++this.generation; ++this.scanGeneration; this.requestedHost = null;
    const session = this.session;
    await this.finish(session);
    if (!session || this.session === null) { clearInterval(this.timer); this.timer = null; this.unbind(); this.host = null; this.native?.release(); return this.emit({ phase: 'idle', activeDevice: null, error: '' }); }
    return this.snapshot();
  }
  async dispose() { if (this.disposed) return; this.disposed = true; await this.stop(); }
}

module.exports = { AndroidMirror, parseDevices, usbSerial, deviceSerial, scrcpyArguments, toolEnvironment, textureSize };
