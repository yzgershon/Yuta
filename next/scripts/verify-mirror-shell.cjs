'use strict';

// Phone-mirror integration through the built renderer's normal header and widget routes.
// The real MirrorHost validates ownership and reported CSS bounds. USB, scrcpy, downloads,
// Electron windows, and every system mutation are doubles: this never accesses a phone.
// Usage: node scripts/verify-mirror-shell.cjs [--dist <renderer>] [--out <receipts>]
// --expect-setup-error records the known pre-fix setup-error omission; CI uses the default positive run.
const {chromium} = require('playwright');
const {EventEmitter} = require('node:events');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {StateStore} = require('../desktop/state.cjs');
const {MirrorHost} = require('../desktop/mirror-host.cjs');

const root = path.resolve(__dirname, '..');
const option = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? path.resolve(process.argv[index + 1]) : fallback;
};
const dist = option('--dist', path.join(root, 'dist'));
const out = option('--out', path.join(root, 'artifacts/verification/mirror-shell'));
const negativeControl = process.argv.includes('--expect-setup-error');
const setupErrorCheck = 'Setup failure remains visible inside the mirror panel';
const devices = [
  {id: 'FIXTURE_PIXEL', name: 'Fixture_Pixel', status: 'device'},
  {id: 'FIXTURE_GALAXY', name: 'Fixture_Galaxy', status: 'device'},
];
const hidden = {x: 0, y: 0, width: 0, height: 0, visible: false};

(async () => {
  assert.ok(fs.existsSync(path.join(dist, 'index.html')), 'Build the renderer before this check');
  fs.mkdirSync(out, {recursive: true});
  const report = {
    at: new Date().toISOString(), dist, negativeControl,
    evidence: 'Headless built renderer and real MirrorHost with simulated devices/windows; no phone, OS writes, or download',
    checks: [], geometry: [], screenshots: [], commands: [], native: [], errors: [], failures: [],
  };
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://local').pathname;
    const file = path.resolve(dist, '.' + (pathname === '/' ? '/index.html' : decodeURIComponent(pathname)));
    if (!file.startsWith(dist + path.sep)) return res.writeHead(403).end();
    try {
      res.setHeader('Content-Type', ({'.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml'})[path.extname(file)] || 'application/octet-stream');
      res.end(fs.readFileSync(file));
    } catch {res.writeHead(404).end();}
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({channel: 'msedge', headless: true});
  const context = await browser.newContext({viewport: {width: 1100, height: 760}, deviceScaleFactor: 2});
  let state = new StateStore(path.join(out, 'unused')).data;
  state.settings = {...state.settings, keepOpen: true, theme: 'none'};
  state.mirror = {phase: 'idle', devices: [], activeDevice: null, error: ''};
  const windows = new Map();
  let island, widget, nextId = 0, pendingInstall, pendingStart, pendingScan, firstScan = true, session = 0, stopped = 0;
  let scanResult = {phase: 'missing', devices: [], activeDevice: null, error: ''};

  const check = (condition, label, detail) => {
    report.checks.push({label, passed: !!condition, ...(detail === undefined ? {} : {detail})});
    if (!condition && negativeControl && label === setupErrorCheck) return;
    assert.ok(condition, `${label}${detail === undefined ? '' : ': ' + JSON.stringify(detail)}`);
  };
  const calls = name => report.commands.filter(call => call.name === name);
  const publish = async changes => {
    state = {...state, ...changes, settings: {...state.settings, ...changes.settings}};
    await Promise.all([...windows.keys()].filter(page => !page.isClosed()).map(page => page.evaluate(value => window.__publish?.(value), state).catch(() => {})));
  };
  const emitUi = (page, event) => page.evaluate(value => window.__ui?.(value), event);
  const setMirror = changes => publish({mirror: {...state.mirror, ...changes}});
  const native = {
    bounds: hidden, owner: null,
    async start({id, host}) {
      if (!state.mirror.devices.some(device => device.id === id && device.status === 'device')) throw new Error('Choose an authorized fixture USB device');
      native.owner = host;
      session++;
      report.native.push({type: 'start', session, id, window: host.id});
      await setMirror({phase: 'starting', activeDevice: null, error: ''});
      await new Promise(resolve => {pendingStart = {id, resolve};});
    },
    attach(host) {
      native.owner = host;
      report.native.push({type: 'attach', session, window: host.id});
    },
    setBounds(bounds) {
      native.bounds = {...bounds};
      report.native.push({type: 'bounds', session, window: native.owner?.id, ...bounds});
    },
    async stop() {
      stopped++;
      native.bounds = hidden;
      native.owner = null;
      pendingStart?.resolve(); pendingStart = null;
      report.native.push({type: 'stop', session});
      await setMirror({phase: 'idle', activeDevice: null, error: ''});
    },
  };
  const host = new MirrorHost(native);

  async function createWindow(route = '', viewport = {width: 1100, height: 760}) {
    const page = await context.newPage();
    await page.setViewportSize(viewport);
    let mirrorSetupSized = false, mirrorLiveSize = {...viewport}, userResized = false;
    const window = new EventEmitter();
    window.id = ++nextId;
    window.webContents = new EventEmitter();
    window.getContentBounds = () => ({...page.viewportSize()});
    window.isDestroyed = () => page.isClosed();
    window.isMinimized = () => false;
    windows.set(page, window);
    page.on('pageerror', error => report.errors.push({window: window.id, message: error.message}));
    page.on('close', () => {window.emit('closed'); windows.delete(page);});
    await page.exposeBinding('__nativeCommand', async (_source, name, args = {}) => {
      if (name === '__getState') return structuredClone(state);
      report.commands.push({window: window.id, name, args, at: Date.now()});
      try {
        if (name === 'settings.update') await publish({settings: args});
        else if (name === 'mirror.quickOpen') {
          if (widget && !widget.isClosed()) await widget.bringToFront();
          else await emitUi(island, {type: 'openMirror'});
        } else if (name === 'mirror.present') host.present(window, args.value === true);
        else if (name === 'mirror.viewport') host.viewport(window, args);
        else if (name === 'mirror.scan') {
          if (!['live', 'starting', 'installing'].includes(state.mirror.phase)) {
            if (firstScan) {
              firstScan = false;
              await setMirror({phase: 'checking'});
              await new Promise(resolve => {pendingScan = resolve;});
            }
            await setMirror(scanResult);
          }
        } else if (name === 'mirror.install') {
          await setMirror({phase: 'installing', error: ''});
          await new Promise((resolve, reject) => {pendingInstall = {resolve, reject};});
        } else if (name === 'mirror.start') await host.start(window, args.id);
        else if (name === 'mirror.stop') await host.stop();
        else if (name === 'widget.open' && args.view === 'mirror') {
          if (!widget || widget.isClosed()) widget = await createWindow('#widget/mirror', {width: 400, height: 640});
          host.move(windows.get(widget));
          await emitUi(island, {type: 'mirrorDetached'});
        } else if (name === 'widget.dock') {
          host.move(windows.get(island));
          await emitUi(island, {type: 'openMirror'});
          setImmediate(() => page.close().catch(() => {}));
        } else if (name === 'widget.close') setImmediate(() => page.close().catch(() => {}));
        else if (name === 'widget.resize') {
          // Match Widgets' shape protocol: a 'live' notification restores saved live bounds only after setup; its
          // numeric fields describe setup and are not a live-video resize. Real controller persistence has its own suite.
          let target = args;
          if (args.automatic === true) {
            if (userResized) return {ok: true, data: {applied: false, userSized: true}};
            if (args.mirrorState === 'setup') {
              if (!mirrorSetupSized) mirrorLiveSize = page.viewportSize();
              mirrorSetupSized = true;
            } else if (args.mirrorState === 'live') {
              if (!mirrorSetupSized) return {ok: true, data: {applied: false}};
              target = mirrorLiveSize;
              mirrorSetupSized = false;
            } else if (mirrorSetupSized) return {ok: true, data: {applied: false, setupSized: true}};
          } else userResized = true;
          const bounds = {width: Math.max(320, Math.round(target.width)), height: Math.max(220, Math.round(target.height))};
          if (!mirrorSetupSized) mirrorLiveSize = bounds;
          await page.setViewportSize(bounds);
          return {ok: true, data: {applied: true, bounds}};
        } else if (name === 'widget.state') return {ok: true, data: {pinned: true, view: 'mirror'}};
        return {ok: true};
      } catch (error) {return {ok: false, error: error.message};}
    });
    await page.addInitScript(() => {
      const subscribers = [], events = [];
      window.__publish = value => subscribers.forEach(callback => callback(value));
      window.__ui = value => events.forEach(callback => callback(value));
      window.notch = {
        getState: () => window.__nativeCommand('__getState'),
        command: (name, args) => window.__nativeCommand(name, args),
        subscribe: callback => {subscribers.push(callback); return () => subscribers.splice(subscribers.indexOf(callback), 1);},
        onUi: callback => {events.push(callback); return () => events.splice(events.indexOf(callback), 1);},
        subscribeLevels: () => () => {},
      };
    });
    await page.goto(base + route);
    await page.locator(route ? '.detached-widget' : '.closed-body').waitFor();
    return page;
  }

  async function screenshot(page, name) {
    await page.screenshot({path: path.join(out, name + '.png')});
    report.screenshots.push(name);
  }
  async function phase(page, name) {
    await page.locator(`.mirror-panel[data-phase="${name}"]`).waitFor();
    await page.waitForTimeout(80);
  }
  async function openFromHeader(page, keyboard = false) {
    const phone = page.getByRole('button', {name: 'Mirror phone', exact: true});
    if (keyboard) {await phone.focus(); await phone.press('Enter');}
    else await phone.click();
    await page.locator('.mirror-panel').waitFor();
  }
  async function finishStart(page) {
    await phase(page, 'starting');
    check(!!pendingStart, 'Start waits for native readiness');
    const start = pendingStart; pendingStart = null;
    await setMirror({phase: 'live', activeDevice: start.id, error: ''});
    start.resolve();
    await phase(page, 'live');
  }
  async function pointerKeepsMirror(page, expectedPhase) {
    await publish({settings: {keepOpen: false}});
    await page.waitForTimeout(80);
    const previousStops = stopped;
    await emitUi(page, {type: 'collapse', value: 'pointer'});
    await page.waitForTimeout(400);
    check(await page.locator(`.mirror-panel[data-phase="${expectedPhase}"]`).isVisible() && host.owner === windows.get(page) && stopped === previousStops,
      `${expectedPhase}: native pointer collapse keeps the unpinned mirror mounted`, {keepOpen: state.settings.keepOpen, stopped});
    await page.mouse.move(1090, 750);
    await page.waitForTimeout(350);
    check(await page.locator(`.mirror-panel[data-phase="${expectedPhase}"]`).isVisible() && stopped === previousStops,
      `${expectedPhase}: renderer pointer leave keeps the active phone session`);
    await publish({settings: {keepOpen: true}});
  }
  async function backStopsMirror(page, expectedPhase) {
    await publish({settings: {keepOpen: false}});
    await page.getByRole('button', {name: 'Back to Home', exact: true}).press('Enter');
    await page.locator('.mirror-panel').waitFor({state: 'detached'});
    check(host.owner === null && native.bounds.visible === false && state.mirror.phase === 'idle',
      `${expectedPhase}: explicit Back still stops the unpinned phone session`);
    await publish({settings: {keepOpen: true}});
    await openFromHeader(page, true);
    await phase(page, 'ready');
  }
  async function geometry(page, name, capture = true) {
    await page.waitForFunction(() => document.querySelector('.mirror-screen')?.getAttribute('data-screen') === 'shown');
    const read=()=>page.locator('.mirror-native').evaluate(element=>{
      const rect=node=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
      const container=element.closest('.widget-content,.panel-body');
      return {rect:rect(element),container:rect(container),page:{width:innerWidth,height:innerHeight},overflow:document.documentElement.scrollWidth>innerWidth+1||container.scrollWidth>container.clientWidth+1};
    });
    // A resize can publish the old layout to both sides before ResizeObserver
    // switches between the side and bottom toolbars. Wait for a fitting frame.
    let measured,bounds,delta;
    const inside=(a,b)=>a.x>=b.x-1&&a.y>=b.y-1&&a.x+a.width<=b.x+b.width+1&&a.y+a.height<=b.y+b.height+1;
    const fits=sample=>!sample.overflow&&inside(sample.rect,sample.container)&&inside(sample.rect,{x:0,y:0,...sample.page});
    const deadline=Date.now()+3500;
    do{
      measured=await read();bounds={...native.bounds};
      delta=Math.max(...['x','y','width','height'].map(key=>Math.abs(measured.rect[key]-bounds[key])));
      if(bounds.visible&&native.owner===windows.get(page)&&delta<=.6&&fits(measured))break;
      await page.waitForTimeout(30);
    }while(Date.now()<deadline);
    const {rect}=measured;
    report.geometry.push({name, ...measured, nativeBounds: bounds, delta});
    check(bounds.visible && native.owner === windows.get(page), `${name}: native view belongs to the visible host`);
    check(delta <= .6, `${name}: CSS bounds reach native host without double scaling`, delta);
    check(fits(measured), `${name}: phone viewport fits without cropping`, measured);
    check(rect.width >= 40 && rect.height >= 40, `${name}: live viewport remains usable`, rect);
    if (capture) await screenshot(page, name);
  }

  try {
    island = await createWindow();
    await island.getByRole('button', {name: 'Open Notch', exact: true}).click();
    const tools = island.getByRole('button', {name: 'Tools', exact: true});
    await tools.focus(); await tools.press('Enter');
    await island.getByRole('dialog', {name: 'Tools', exact: true}).waitFor();
    await island.keyboard.press('Escape');
    check(await tools.evaluate(element => element === document.activeElement), 'Tools Escape returns keyboard focus');
    await openFromHeader(island, true);
    await phase(island, 'checking');
    check(await island.getByText('Looking for your phone', {exact: true}).isVisible(), 'Initial device check has an honest waiting state');
    await screenshot(island, 'checking-tools');
    pendingScan(); pendingScan = null;
    await phase(island, 'missing');
    check(calls('mirror.quickOpen').length === 1 && calls('mirror.scan').length >= 1, 'Header opens Phone mirror and checks for tools');
    check(calls('mirror.install').length === 0 && calls('mirror.start').length === 0, 'Missing-tools state requires explicit setup before installing or starting a phone');
    check(await island.getByRole('tab', {name: /phone|mirror/i}).count() === 0, 'Phone mirror adds no navigation tab');
    await screenshot(island, 'missing-tools');

    await island.getByRole('button', {name: 'Set up phone tools', exact: true}).press('Enter');
    await phase(island, 'installing');
    check(calls('mirror.install').length === 1, 'Setup occurs only after the explicit keyboard action');
    check(await island.getByRole('progressbar', {name: 'Phone tools setup'}).isVisible(), 'Setup shows progress');
    await screenshot(island, 'installing-tools');
    const installError = 'Fixture: phone tools download could not be verified';
    await setMirror({phase: 'missing', error: installError});
    pendingInstall.reject(new Error(installError)); pendingInstall = null;
    await phase(island, 'missing');
    check(await island.locator('.mirror-panel').getByText(installError, {exact: true}).isVisible(), setupErrorCheck);
    await screenshot(island, 'setup-failed');
    await island.getByRole('button', {name: 'Set up phone tools', exact: true}).press('Enter');
    await phase(island, 'installing');
    check(calls('mirror.install').length === 2, 'Failed setup retries only after another explicit action');
    scanResult = {phase: 'ready', devices: [], activeDevice: null, error: ''};
    await setMirror(scanResult); pendingInstall.resolve(); pendingInstall = null;
    await phase(island, 'ready');
    check(await island.getByText('No phone found', {exact: true}).isVisible(), 'Ready with no USB device explains the next step');
    await screenshot(island, 'no-usb');
    const scans = calls('mirror.scan').length;
    await island.getByRole('button', {name: 'Refresh', exact: true}).press('Enter');
    check(calls('mirror.scan').length > scans && calls('mirror.start').length === 0, 'Refresh is keyboard accessible and does not start a device');

    scanResult = {...scanResult, devices: [{id: 'FIXTURE_LOCKED', name: 'Fixture_locked_phone', status: 'unauthorized'}, {id: 'FIXTURE_OFFLINE', name: 'Fixture_offline_phone', status: 'offline'}]};
    await setMirror(scanResult);
    await island.getByText('Allow this computer', {exact: true}).waitFor();
    check(await island.getByText('Allow this computer', {exact: true}).isVisible(), 'Unauthorized USB asks for the phone-side permission');
    check(await island.getByRole('list', {name: 'Android phones'}).getByRole('button').evaluateAll(buttons => buttons.every(button => button.disabled)), 'Unauthorized and offline devices cannot be started');
    await screenshot(island, 'unauthorized-usb');

    scanResult = {...scanResult, devices};
    await setMirror(scanResult);
    const phoneHeading = island.locator('.mirror-heading strong').filter({hasText: /^Phone mirror$/});
    const deviceChoices = island.getByRole('list', {name: 'Android phones'}).getByRole('button');
    await phoneHeading.waitFor();
    check(await deviceChoices.count() === devices.length
      && await deviceChoices.evaluateAll(buttons => buttons.every(button => !button.disabled && button.checkVisibility()))
      && calls('mirror.start').length === 0, 'Multiple authorized phones remain visible and require an explicit choice');
    await setMirror({phase: 'checking'});
    check(await island.locator('.mirror-panel[data-phase="ready"]').isVisible() && await phoneHeading.isVisible()
      && await deviceChoices.count() === devices.length
      && await deviceChoices.evaluateAll(buttons => buttons.every(button => button.checkVisibility()))
      && await island.getByText('Looking for your phone', {exact: true}).count() === 0,
      'Refreshing a settled device list preserves both phone rows without flashing a waiting view');
    await setMirror({phase: 'ready'});
    await screenshot(island, 'device-choice');
    await island.getByRole('button', {name: /Fixture Pixel.*Mirror/}).press('Enter');
    await phase(island, 'starting');
    await pointerKeepsMirror(island, 'starting');
    await backStopsMirror(island, 'starting');
    await island.getByRole('button', {name: /Fixture Pixel.*Mirror/}).press('Enter');
    await phase(island, 'starting');
    await island.getByRole('button', {name: 'Cancel', exact: true}).press('Enter');
    await phase(island, 'idle');
    check(host.owner === null && native.bounds.visible === false, 'Canceling startup releases the native host without a live session');
    await island.getByRole('button', {name: /Fixture Galaxy.*Mirror/}).press('Enter');
    check(calls('mirror.start').at(-1).args.id === 'FIXTURE_GALAXY', 'Keyboard choice starts the exact selected USB device');
    await phase(island, 'starting');
    await screenshot(island, 'starting');
    await finishStart(island);
    await pointerKeepsMirror(island, 'live');
    await backStopsMirror(island, 'live');
    await island.getByRole('button', {name: /Fixture Galaxy.*Mirror/}).press('Enter');
    await finishStart(island);
    await geometry(island, 'live-top-notch');

    // A menu over the native child must conceal it; native windows otherwise paint above HTML.
    await tools.click();
    const overlaps = await island.getByRole('dialog', {name:'Tools',exact:true}).evaluate(menu => {
      const a=menu.getBoundingClientRect(), b=document.querySelector('.mirror-native').getBoundingClientRect();
      return a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top;
    });
    if (!overlaps) {
      await island.waitForFunction(() => document.querySelector('.mirror-screen')?.dataset.screen === 'shown');
      check(native.bounds.visible, 'A left-side Tools menu beside the phone keeps its screen visible');
      // Cover the phone in the fixture to exercise occlusion independently of toolbar order.
      await island.getByRole('dialog', {name:'Tools',exact:true}).evaluate(menu => {
        const a=menu.getBoundingClientRect(), b=document.querySelector('.mirror-native').getBoundingClientRect();
        const scale=a.width/menu.offsetWidth;
        menu.style.translate=((b.left+b.width/2-a.left-a.width/2)/scale)+'px '+((b.top+b.height/2-a.top-a.height/2)/scale)+'px';
        window.dispatchEvent(new Event('resize'));
      });
    }
    await island.waitForFunction(() => document.querySelector('.mirror-screen')?.dataset.screen === 'covered');
    check(native.bounds.visible === false, 'Tools overlay hides the native phone child');
    await island.keyboard.press('Escape');
    await geometry(island, 'live-menu-dismissed', false);
    await island.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => window.__fixtureVisibility || 'visible'});
      window.__fixtureVisibility = 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await island.waitForFunction(() => document.querySelector('.mirror-screen')?.dataset.screen === 'hidden');
    check(native.bounds.visible === false && host.owner !== null, 'Hidden renderer suspends the native surface without losing its session');
    await island.evaluate(() => {
      window.__fixtureVisibility = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await geometry(island, 'live-visible-again', false);
    // Allow the last frames of the shell spring to finish after visibility
    // returns. A continuously publishing view still fails the idle assertion.
    const settleBy=Date.now()+3000;
    while(Date.now()-(calls('mirror.viewport').at(-1)?.at||0)<300&&Date.now()<settleBy){
      await island.waitForTimeout(40);
    }
    const settledReports = calls('mirror.viewport').length;
    await island.waitForTimeout(700);
    check(calls('mirror.viewport').length === settledReports, 'Settled phone viewport does not continuously publish bounds');

    for (const layout of [
      {name: 'top-pill', settings: {position: 'top', shape: 'pill', scale: 1}},
      {name: 'left-notch', settings: {position: 'left', shape: 'notch', scale: 1}},
      {name: 'right-notch', settings: {position: 'right', shape: 'notch', scale: 1}},
      {name: 'left-bar', settings: {position: 'left', shape: 'bar', scale: 1}},
      {name: 'right-bar', settings: {position: 'right', shape: 'bar', scale: 1}},
      {name: 'top-bar', settings: {position: 'top', shape: 'bar', scale: 1}},
      {name: 'top-scale-70', settings: {position: 'top', shape: 'notch', scale: .7}},
      {name: 'top-scale-130', settings: {position: 'top', shape: 'notch', scale: 1.3}},
    ]) {
      await publish({settings: layout.settings});
      await geometry(island, 'live-' + layout.name);
    }
    await publish({settings: {position: 'top', shape: 'notch', scale: 1}});
    await island.setViewportSize({width: 430, height: 390});
    await geometry(island, 'live-small-notch');
    await island.setViewportSize({width: 1100, height: 760});
    await geometry(island, 'live-restored-notch', false);

    const activeSession = session, stopCount = stopped;
    await tools.click();
    await island.getByRole('dialog', {name: 'Tools', exact: true}).getByRole('button', {name: 'Open phone widget', exact: true}).press('Enter');
    check(calls('widget.open').at(-1)?.args.view === 'mirror', 'Tools widget action selects Phone mirror rather than the underlying Home tab');
    await island.waitForFunction(() => !document.querySelector('.mirror-panel'));
    await phase(widget, 'live');
    await geometry(widget, 'live-detached');
    check(session === activeSession && stopped === stopCount, 'Detaching transfers the existing session without restarting or stopping it');
    const detachedBounds = {...native.bounds};
    await island.evaluate(() => window.__nativeCommand('mirror.viewport', {x: 1, y: 1, width: 80, height: 100, visible: true}));
    check(JSON.stringify(native.bounds) === JSON.stringify(detachedBounds), 'Late bounds from the old host cannot move the detached phone');
    check(await widget.locator('.widget-nav').count() === 0, 'Mirror widget omits unrelated navigation');
    const widgetResize = widget.getByRole('button', {name: 'Resize widget', exact: true});
    await widgetResize.press('ArrowRight');
    await widgetResize.press('ArrowDown');
    check(widget.viewportSize().width === 420 && widget.viewportSize().height === 660, 'Widget keyboard resize forwards width and height');
    await geometry(widget, 'live-widget-keyboard-resize');
    for (const size of [{width: 320, height: 220}, {width: 760, height: 360}, {width: 360, height: 720}]) {
      await widget.setViewportSize(size);
      await geometry(widget, `live-widget-${size.width}x${size.height}`);
    }
    await widget.getByRole('button', {name: 'Return to notch', exact: true}).press('Enter');
    await phase(island, 'live');
    await geometry(island, 'live-redocked');
    check(session === activeSession && stopped === stopCount, 'Docking preserves the session after the old widget closes');

    // The normal hide path sends both messages. No background phone screen may remain above another app.
    await emitUi(island, {type: 'visibility', value: false});
    await emitUi(island, {type: 'forceCollapse'});
    await island.waitForTimeout(550);
    check(host.owner === null && native.bounds.visible === false && state.mirror.phase === 'idle', 'Hiding the notch releases its native phone surface');
    await emitUi(island, {type: 'visibility', value: true});
    await island.getByRole('button', {name: 'Open Notch', exact: true}).click();
    await phase(island, 'ready');
    check(session === activeSession, 'Showing Yuta again does not restart a phone automatically');
    await island.getByRole('button', {name: /Fixture Pixel.*Mirror/}).press('Enter');
    await finishStart(island);
    await geometry(island, 'live-second-device', false);
    await island.getByRole('button', {name: 'Stop', exact: true}).press('Space');
    await phase(island, 'idle');
    check(native.bounds.visible === false && host.owner === null, 'Stop works from the keyboard and removes the native surface');
    check(await island.getByRole('button', {name: /Fixture Pixel.*Mirror again/}).isVisible(), 'Stopped session retains an explicit restart choice');
    check(await island.getByText('Mirroring ended', {exact: true}).count() === 1, 'Stopped session announces that mirroring ended');

    await setMirror({phase: 'error', activeDevice: null, error: 'Fixture phone disconnected while mirroring'});
    await island.getByText('Phone disconnected', {exact: true}).waitFor();
    check(await island.getByText('Phone disconnected', {exact: true}).isVisible(), 'Disconnect presents an actionable error');
    await screenshot(island, 'disconnected');
    await island.getByRole('button', {name: 'Try again', exact: true}).press('Enter');
    check(calls('mirror.start').at(-1).args.id === 'FIXTURE_PIXEL', 'Retry starts only the device explicitly selected before the error');
    await finishStart(island);
    await island.getByRole('tab', {name: 'Home', exact: true}).click();
    await island.waitForTimeout(200);
    check(host.owner === null && native.bounds.visible === false, 'Navigating to Home releases the phone surface');
    await openFromHeader(island);
    await phase(island, 'ready');
    await island.getByRole('button', {name: /Fixture Pixel.*Mirror/}).press('Enter');
    await finishStart(island);
    const beforeNavigation = session;
    windows.get(island).webContents.emit('did-start-navigation', {}, base, false, true);
    await island.reload();
    await island.getByRole('button', {name: 'Open Notch', exact: true}).click();
    await openFromHeader(island);
    await phase(island, 'ready');
    check(host.owner === null && native.bounds.visible === false && session === beforeNavigation, 'Renderer navigation invalidates old native ownership and never auto-reconnects');
    await island.getByRole('button', {name: /Fixture Pixel.*Mirror/}).press('Enter');
    await finishStart(island);
    await island.getByRole('button', {name: 'Open phone widget', exact: true}).press('Enter');
    await island.waitForFunction(() => !document.querySelector('.mirror-panel'));
    await phase(widget, 'live');
    await geometry(widget, 'live-before-widget-close', false);
    const closingWidget = widget;
    const closed = closingWidget.waitForEvent('close');
    await closingWidget.getByRole('button', {name: 'Close widget', exact: true}).press('Enter');
    await closed;
    check(host.owner === null && native.bounds.visible === false && state.mirror.phase === 'idle', 'Closing the detached widget stops its owned phone session');
    check(report.errors.length === 0, 'All renderer routes complete without page errors', report.errors);
    if (negativeControl) assert.deepEqual(report.checks.filter(item => !item.passed).map(item => item.label), [setupErrorCheck]);
    report.passed = true;
  } catch (error) {
    report.failures.push(error.stack || String(error));
    if (island && !island.isClosed()) await screenshot(island, 'failure-island').catch(() => {});
    if (widget && !widget.isClosed()) await screenshot(widget, 'failure-widget').catch(() => {});
    throw error;
  } finally {
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2));
    await context.close();
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
  console.log(JSON.stringify({passed: report.passed === true, negativeControl, checks: report.checks.length, geometry: report.geometry.length, screenshots: report.screenshots.length, errors: report.errors, out}));
})().catch(error => {console.error(error); process.exitCode = 1;});
