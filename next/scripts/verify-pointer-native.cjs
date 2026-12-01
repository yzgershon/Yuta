'use strict';

// Real Electron main/preload IPC and real hidden Windows HWND flags; only the
// cursor, foreground, display inputs and unrelated OS services are fixtures.
// Never shows/focuses a window, moves the desktop cursor, captures a screen,
// touches the live profile, starts native media/phone helpers, or registers keys.
const path = require('node:path'), fs = require('node:fs'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const negative = process.argv.includes('--expect-regression');

function child() {
  const electron = require('electron'), { app, BrowserWindow, screen, ipcMain } = electron;
  process.on('uncaughtException', error => { console.error(error.stack); app.exit(1); });
  process.on('unhandledRejection', error => { console.error(error?.stack || String(error)); app.exit(1); });
  const fixture = global.__pointerFixture = { point: { x: -30000, y: -30000 }, foreground: null, display: null, bounds: null, mouseCalls: [], uiEvents: [], blockedWindowActions: [], commands: {}, lifecycle: [], boundsHistory: [] };
  const replace = (file, exports) => { const filename = require.resolve(path.join(root, 'desktop', file)); require.cache[filename] = { id: filename, filename, loaded: true, exports }; };
  // Prevent any fixture surface or tray icon from appearing in the user's UI.
  for (const method of ['show', 'showInactive', 'focus', 'moveTop']) BrowserWindow.prototype[method] = function () { fixture.blockedWindowActions.push(method); };
  class Tray { setToolTip() {} on() {} destroy() {} }
  const facade = Object.create(electron); Object.defineProperty(facade, 'Tray', { value: Tray });
  const Module = require('node:module'), load = Module._load;
  Module._load = function (request, parent, main) { return request === 'electron' && parent?.filename?.startsWith(path.join(root, 'desktop') + path.sep) ? facade : load.call(this, request, parent, main); };
  const ignore = BrowserWindow.prototype.setIgnoreMouseEvents;
  BrowserWindow.prototype.setIgnoreMouseEvents = function (value, options) { fixture.mouseCalls.push({ at: Date.now(), value, id: this.id }); return ignore.call(this, value, options); };
  app.on('browser-window-created', (_event, window) => {
    fixture.window = window;
    for (const type of ['dom-ready', 'did-finish-load', 'did-fail-load', 'render-process-gone']) window.webContents.on(type, (_event, ...detail) => { fixture.lifecycle.push({ at: Date.now(), type, detail }); });
    const send = window.webContents.send.bind(window.webContents);
    window.webContents.send = (channel, value) => { if (channel === 'notch:ui') fixture.uiEvents.push({ at: Date.now(), ...value }); return send(channel, value); };
  });
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, callback) => handle(channel, (event, ...args) => {
    if (channel === 'notch:command') fixture.commands[args[0]] = (fixture.commands[args[0]] || 0) + 1;
    if (channel === 'notch:command' && args[0] === 'ui.bounds') { fixture.bounds = structuredClone(args[1]); fixture.boundsHistory.push({ at: Date.now(), ...fixture.bounds }); if (fixture.boundsHistory.length > 20) fixture.boundsHistory.shift(); }
    return callback(event, ...args);
  });
  replace('foreground.cjs', { createForegroundReader: () => ({ read: () => fixture.foreground }) });
  if (negative) {
    // Deliberately reintroduce the former broad reveal-zone behavior in this
    // process only. The production source remains untouched.
    const regions = require(path.join(root, 'desktop/pointer-region.cjs'));
    replace('pointer-region.cjs', { ...regions, pointerRegion: args => { const result = regions.pointerRegion(args); return result.flattened ? { ...result, rect: { ...result.edge, height: 28 }, padding: 4 } : result; } });
  }
  replace('native.cjs', { NativeBridge: class { start() {} setProfile() {} close() {} async command() { return {}; } } });
  replace('agents.cjs', { Agents: class { async start() {} configure() {} async close() {} } });
  replace('darch.cjs', { sections: [], Darch: class { start() {} close() {} } });
  replace('flow.cjs', { FlowBridge: class { start() {} async close() {} } });
  replace('phone.cjs', { PhoneLink: class { async stop() {} } });
  replace('downloads.cjs', { Downloads: class { constructor() { this.state = { enabled: false, items: [], error: '' }; } async stop() {} } });
  replace('capture.cjs', { CaptureService: class { constructor() { this.state = { status: 'idle' }; } async close() {} } });
  replace('overlays.cjs', { ScreenOverlays: class { configure() {} windows() { return []; } pointer() {} async displayChanged() {} async close() {} } });
  const media = require(path.join(root, 'desktop/media-services.cjs'));
  replace('media-services.cjs', { ...media, MediaServices: class { snapshot = {}; close() {} } });
  // Install deterministic screen inputs once Electron's display API is ready,
  // before requiring main.cjs (its whenReady callback then sees these inputs).
  app.whenReady().then(() => {
    fixture.display = structuredClone(screen.getPrimaryDisplay());
    fixture.point = { x: fixture.display.bounds.x + 50, y: fixture.display.bounds.y + fixture.display.bounds.height - 50 };
    fixture.foreground = { handle: 99999n, process: 'chrome.exe', path: 'C:\\fixture\\chrome.exe', visible: true, minimized: false, maximized: false, caption: true, transient: false, rect: { ...fixture.display.bounds } };
    screen.getCursorScreenPoint = () => ({ ...fixture.point });
    screen.getPrimaryDisplay = () => fixture.display;
    screen.getAllDisplays = () => [fixture.display];
    const koffi = require('koffi'), user32 = koffi.load('user32.dll'), getLong = user32.func('intptr_t __stdcall GetWindowLongPtrW(uintptr_t,int32)');
    fixture.snapshot = () => {
      const window = fixture.window, handle = window.getNativeWindowHandle(), hwnd = handle.length === 8 ? handle.readBigUInt64LE() : BigInt(handle.readUInt32LE());
      const exStyle = BigInt(getLong(hwnd, -20));
      return { visible: window.isVisible(), focused: window.isFocused(), bounds: fixture.bounds, window: window.getBounds(), display: fixture.display, transparent: !!(exStyle & 0x20n), exStyle: '0x' + BigInt.asUintN(64, exStyle).toString(16), ignored: fixture.mouseCalls.at(-1)?.value, point: fixture.point, uiEvents: fixture.uiEvents.slice(-40), eventCount: fixture.uiEvents.length, commands: fixture.commands, boundsHistory: fixture.boundsHistory, lifecycle: fixture.lifecycle.slice(-20), profile: app.getPath('userData') };
    };
  });
  require(path.join(root, 'desktop/main.cjs'));
}

async function parent() {
  if (process.platform !== 'win32') throw new Error('This check requires Windows');
  const { _electron } = require('playwright'), output = path.join(root, 'artifacts/verification/pointer-native');
  fs.mkdirSync(output, { recursive: true });
  const report = { at: new Date().toISOString(), evidence: 'Real source main.cjs, preload IPC, renderer and hidden Windows HWND; synthetic cursor/foreground/display; unrelated OS services disabled', negativeControl: negative ? 'Injected former 28px plus padding reveal-zone behavior; not a historical binary' : false, physicalPointerMoved: false, visibleWindowHitTest: false, screenshots: false, checks: [], errors: [] };
  let application, page;
  report.processLog = []; report.console = [];
  const log = value => { report.processLog.push(String(value).slice(-2000)); if (report.processLog.length > 20) report.processLog.shift(); };
  // An invisible HWND may have no animation frames on a Windows CI desktop.
  // Poll the DOM with timers; preserve every real geometry/native assertion.
  const wait = (predicate, timeout = 10000) => page.waitForFunction(predicate, null, { timeout, polling: 100 });
  const check = (label, condition, detail) => { report.checks.push({ label, passed: !!condition, detail }); assert.ok(condition, label + ': ' + JSON.stringify(detail)); };
  try {
    application = await _electron.launch({ executablePath: require('electron'), args: [__filename, '--pointer-fixture-child', '--verify', ...(negative ? ['--expect-regression'] : [])], timeout: 25000 });
    application.process().stdout?.on('data', log); application.process().stderr?.on('data', log);
    page = await application.firstWindow(); page.on('pageerror', error => report.errors.push(error.message));
    page.on('console', message => { report.console.push({ type: message.type(), text: message.text().slice(0, 500) }); if (report.console.length > 20) report.console.shift(); });
    // Hidden-window paint cadence is not an animation-quality measurement. Make
    // transitions deterministic in this renderer only; no Windows setting changes.
    await page.emulateMedia({ reducedMotion: 'reduce' }); report.reducedMotionFixture = true;
    report.stage = 'initial renderer avoidance';
    await wait(() => window.notch && document.querySelector('.island.slim'), 20000);
    const command = async (name, args) => { const result = await page.evaluate(async ({ name, args }) => window.notch.command(name, args), { name, args }); assert.equal(result.ok, true, result.error); return result.data; };
    const snapshot = () => application.evaluate(() => global.__pointerFixture.snapshot());
    const pointer = async point => { await application.evaluate((_electron, value) => { global.__pointerFixture.point = value; }, point); await command('ui.interactive', { value: true }); await page.waitForTimeout(50); return snapshot(); };
    const geometry = async () => { const current = await snapshot(), r = current.bounds.edgeRect; return { x: current.window.x + r.x + r.width / 2, y: current.window.y + r.y, height: r.height, left: current.window.x + r.x, right: current.window.x + r.x + r.width }; };
    await command('settings.update', { hover: true, hoverDelay: 450, performance: 'saver', sensory: false, hideUntilHover: false, hideFullscreen: false });
    await page.waitForTimeout(400);
    const initial = await snapshot(); report.profile = initial.profile;
    check('Fixture HWND stays invisible and unfocused', !initial.visible && !initial.focused, initial);
    // Unlike first launch, native avoidance is already true here. A change-only
    // event cannot initialize the next renderer; it must sync after subscribing.
    report.stage = 'renderer reload with already-active native avoidance';
    const reloadAt = Date.now(); await page.reload();
    await wait(() => window.notch && document.querySelector('.island.slim'), 7000);
    await wait(() => document.querySelector('.island')?.getBoundingClientRect().height <= 4.1, 7000);
    const reloaded = await snapshot();
    check('Renderer reload restores already-active avoidance without a foreground change', reloaded.bounds.mode === 'flattened' && reloaded.transparent && reloaded.uiEvents.some(event => event.at >= reloadAt && event.type === 'avoidance' && event.value === true), { mode: reloaded.bounds.mode, exStyle: reloaded.exStyle, commands: reloaded.commands, events: reloaded.uiEvents.filter(event => event.at >= reloadAt) });
    report.stage = 'native pointer geometry and interaction';
    let edge = await geometry();
    for (const dy of [8, 16, 28, 40, 70]) {
      const before = await snapshot(); await pointer({ x: edge.x, y: edge.y + dy }); await page.waitForTimeout(520); const result = await snapshot();
      check(`Below-edge +${dy} DIP stays click-through with no hover expansion`, result.transparent && result.ignored && result.bounds.mode === 'flattened' && !result.uiEvents.some(event => event.at > before.uiEvents.at(-1)?.at && event.type === 'expand' && event.value === 'hover'), { dy, transparent: result.transparent, ignored: result.ignored, mode: result.bounds.mode, exStyle: result.exStyle });
    }
    let result = await pointer({ x: edge.left - 1, y: edge.y + 1 });
    check('Outside horizontal strip remains click-through', result.transparent && result.ignored, { exStyle: result.exStyle });
    result = await pointer({ x: edge.x, y: edge.y + 1 });
    check('Exact visible edge clears WS_EX_TRANSPARENT', !result.transparent && !result.ignored, { exStyle: result.exStyle });
    await wait(() => document.querySelector('.island.is-open')?.getBoundingClientRect().height >= 300, 5000);
    result = await snapshot(); check('Real main polling sends deliberate-hover expansion', result.uiEvents.some(event => event.type === 'expand' && event.value === 'hover') && result.bounds.mode === 'expanded', { mode: result.bounds.mode });
    await page.waitForTimeout(350); const inside = await pointer({ x: edge.x, y: edge.y + 150 });
    check('Expanded controls retain native input', !inside.transparent && !inside.ignored && inside.bounds.mode === 'expanded', { mode: inside.bounds.mode, exStyle: inside.exStyle, bounds: inside.bounds, point: inside.point });
    await pointer({ x: edge.left - 50, y: edge.y + 500 }); await wait(() => document.querySelector('.island.slim'), 3000); await page.waitForTimeout(300);
    result = await snapshot(); check('Pointer leave closes and restores native pass-through', result.transparent && result.ignored && result.bounds.mode === 'flattened', { mode: result.bounds.mode, exStyle: result.exStyle });
    // Exercise the normal click handler with DOM input confined to this hidden
    // renderer. No OS mouse or Playwright desktop pointer APIs are used.
    edge = await geometry(); await pointer({ x: edge.x, y: edge.y + 1 });
    await page.evaluate(() => { const r = document.querySelector('.closed-body').getBoundingClientRect(); document.querySelector('.closed-body').dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + 1 })); });
    await wait(() => document.querySelector('.island.is-open')); check('Exact-edge DOM click still opens the real renderer', (await snapshot()).bounds.mode === 'expanded');
    await command('window.collapse'); await pointer({ x: edge.left - 50, y: edge.y + 500 }); await wait(() => document.querySelector('.island.slim')); await page.waitForTimeout(300);
    await command('window.expand'); await wait(() => document.querySelector('.island.is-open'));
    check('Explicit reveal entry used by Alt+Space still expands', (await snapshot()).bounds.mode === 'expanded');
    await command('window.collapse'); await wait(() => document.querySelector('.island.slim')); await page.waitForTimeout(350);
    await command('settings.update', { hideUntilHover: true, hover: false }); await wait(() => getComputedStyle(document.querySelector('.island')).opacity === '0', 7500);
    edge = await geometry(); result = await pointer({ x: edge.x, y: edge.y + 28 }); await page.waitForTimeout(300);
    check('Hidden-until-hover has no old 28px reveal zone', result.transparent && result.ignored && await page.locator('.island').evaluate(element => getComputedStyle(element).opacity === '0'), { exStyle: result.exStyle });
    result = await pointer({ x: edge.x, y: edge.y + 1 }); await wait(() => getComputedStyle(document.querySelector('.island')).opacity === '1');
    check('Exact edge reveals hidden notch without showing its HWND', !result.transparent && !(await snapshot()).visible, { exStyle: result.exStyle });
    await command('settings.update', { hideUntilHover: false, hover: false });
    for (const scale of [.7, 1.3]) {
      await command('settings.update', { scale, position: scale === .7 ? 'top-left' : 'top-right' }); await page.waitForTimeout(450); edge = await geometry();
      const below = await pointer({ x: edge.x, y: edge.y + edge.height + 1 }), at = await pointer({ x: edge.x, y: edge.y + 1 });
      check(`Scale ${scale} targets only reported edge`, below.transparent && !at.transparent, { height: edge.height, below: below.exStyle, at: at.exStyle });
    }
    result = await snapshot(); check('Every fixture window remained hidden', !result.visible && !result.focused, { visible: result.visible, focused: result.focused });
    assert.deepEqual(report.errors, []); report.nativeFlagsVerified = true; report.rendererClick = 'Synthetic DOM event only'; report.hotkey = 'Real reveal IPC entry, no global key registered';
    assert.equal(negative, false, 'Negative control must fail the below-edge check');
  } catch (error) {
    report.failure = error.stack;
    // Capture small, fixture-only readiness evidence even before the first
    // assertion. No screenshot, live profile or personal content is accessed.
    try { report.nativeFailureState = await application.evaluate(() => { const f = global.__pointerFixture; return f?.snapshot ? f.snapshot() : { ready: false, fixtureExists: !!f }; }); } catch (diagnosticError) { report.nativeDiagnosticError = diagnosticError.message; }
    try { report.rendererFailureState = await page.evaluate(() => { const el = document.querySelector('.island'), r = el?.getBoundingClientRect(); return { readyState: document.readyState, bridge: !!window.notch, href: location.href, bodyLength: document.body?.innerHTML.length, rootLength: document.getElementById('root')?.innerHTML.length, className: el?.className, rect: r && { x: r.x, y: r.y, width: r.width, height: r.height }, scripts: [...document.scripts].map(script => script.src), visibility: document.visibilityState }; }); } catch (diagnosticError) { report.rendererDiagnosticError = diagnosticError.message; }
    if (negative && report.checks.some(check => check.label.startsWith('Below-edge +8 DIP') && !check.passed)) report.expectedRegression = true;
    else throw error;
  }
  finally { fs.writeFileSync(path.join(output, negative ? 'negative-control.json' : 'result.json'), JSON.stringify(report, null, 2)); if (application) await application.close(); }
  console.log(JSON.stringify({ checks: report.checks.length, passed: negative ? report.expectedRegression === true : report.checks.every(check => check.passed), nativeFlagsVerified: report.nativeFlagsVerified, negative, output: path.join(output, negative ? 'negative-control.json' : 'result.json') }));
}

if (process.argv.includes('--pointer-fixture-child')) child();
else parent().catch(error => { console.error(error); process.exitCode = 1; });
