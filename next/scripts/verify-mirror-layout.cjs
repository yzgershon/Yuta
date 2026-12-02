'use strict';
// Compact phone panel design checks through the real header and widget routes.
// The bridge and phones are fixtures. No hardware, accounts or OS settings are touched.
const {chromium} = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {StateStore} = require('../desktop/state.cjs');
const {WIDGET_PROFILES} = require('../desktop/widgets.cjs');

const root = path.resolve(__dirname, '..');
const option = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at < 0 ? fallback : path.resolve(process.argv[at + 1]);
};
const dist = option('--dist', path.join(root, 'dist'));
const out = option('--out', path.join(root, 'artifacts/verification/mirror-layout'));
const phone = {id: 'fixture-ready', name: 'Galaxy S24 Ultra', status: 'device', transport: 'wifi'};
const stateFor = (devices = [], extra = {}) => ({phase: 'ready', devices, activeDevice: null, error: '', ...extra});
const multiple = [phone, {id: 'fixture-usb', name: 'Pixel 8 Pro', status: 'device', transport: 'usb'},
  {id: 'fixture-pending', name: 'Android phone', status: 'unauthorized', transport: 'usb'},
  {id: 'fixture-long', name: 'A deliberately long Android phone name that must not hide its Mirror action', status: 'device', transport: 'wifi'},
  {id: 'fixture-last', name: 'Last phone', status: 'device', transport: 'usb'}];

(async () => {
  fs.mkdirSync(out, {recursive: true});
  const report = {at: new Date().toISOString(), dist,
    evidence: 'Built renderer, synthetic phone state and fake native bridge in headless Edge at DPR 1.5; no phone or desktop control',
    checks: [], screenshots: [], measurements: [], errors: []};
  const check = (passed, label, detail) => report.checks.push({passed: !!passed, label, ...(detail === undefined ? {} : {detail})});
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://local').pathname;
    const file = path.resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(dist + path.sep)) return res.writeHead(403).end();
    try {
      res.setHeader('Content-Type', ({'.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml'})[path.extname(file)] || 'application/octet-stream');
      res.end(fs.readFileSync(file));
    } catch {res.writeHead(404).end();}
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({channel: 'msedge', headless: true});
  const base = new StateStore(path.join(out, 'unused-fixture-state')).data;
  Object.assign(base.settings, {keepOpen: true, hover: false, scale: 1, material: 'glass', theme: 'ambient', batteryPercent: true,
    hiddenTabs: base.settings.tabOrder.filter(tab => !['home', 'darch', 'media', 'stats'].includes(tab))});
  base.stats = {cpu: 7, cpuHistory: [7], memoryUsed: 4e9, memoryTotal: 16e9, down: 0, up: 0,
    storageFree: 200e9, storageTotal: 512e9, battery: 72, charging: true, uptime: 600};
  base.weather = {city: 'Fixture city', temperature: 19, feelsLike: 18, code: 1, humidity: 50, wind: 4,
    high: 22, low: 13, sunrise: null, sunset: null, hourly: [], daily: []};
  base.downloads = {enabled: true, error: null, items: [{id: 'fixture-download', name: 'Fixture download.zip',
    path: 'C:/Fixture/download.zip', source: 'Fixture', status: 'active', received: 1024, total: 4096,
    startedAt: Date.now(), modifiedAt: Date.now()}]};
  const requestedAt = process.argv.indexOf('--modes');
  const requestedModes = requestedAt < 0 ? null : process.argv[requestedAt + 1].split(',');
  const modes = [
    {name: 'top', viewport: {width: 1000, height: 750}, settings: {}},
    {name: 'top-scaled', viewport: {width: 900, height: 650}, settings: {scale: 1.3}},
    {name: 'side', viewport: {width: 900, height: 820}, settings: {position: 'left'}},
    {name: 'widget', widget: true, viewport: {width: WIDGET_PROFILES.mirror.size[0], height: WIDGET_PROFILES.mirror.size[1]}, settings: {}},
    {name: 'widget-min', widget: true, viewport: {width: 320, height: 220}, settings: {}},
  ].filter(mode => !requestedModes || requestedModes.includes(mode.name));
  if (!modes.length) throw new Error('--modes must include top, top-scaled, side, widget or widget-min');
  const publish = async (page, mirror) => page.evaluate(value => window.__publish({mirror: value}), mirror);
  const settle = async page => {
    await page.locator('.mirror-panel').waitFor();
    await page.evaluate(() => {delete window.__layoutProbe;});
    await page.waitForFunction(() => {
      const nodes = [document.querySelector('.mirror-panel'), document.querySelector('.island-clip') || document.querySelector('.detached-widget')];
      const values = nodes.flatMap(node => {const r = node.getBoundingClientRect(); return [r.left, r.top, r.width, r.height];});
      const now = performance.now(), prior = window.__layoutProbe;
      const moving = !prior || values.some((value, i) => Math.abs(value - prior.values[i]) > .1);
      window.__layoutProbe = {values, since: moving ? now : prior.since};
      const animationEnded = document.getAnimations().every(animation => animation.playState !== 'running' || animation.effect?.getComputedTiming().iterations === Infinity);
      return !moving && now - prior.since >= 140 && animationEnded;
    }, null, {timeout: 5000});
  };
  const shot = async (page, name) => {
    const island = page.locator('.island-clip');
    const box = await island.count() ? await island.boundingBox() : null;
    const viewport = page.viewportSize();
    const clip = box ? {x: Math.max(0, box.x - 18), y: Math.max(0, box.y - 10),
      width: Math.min(viewport.width, box.x + box.width + 18) - Math.max(0, box.x - 18),
      height: Math.min(viewport.height, box.y + box.height + 18) - Math.max(0, box.y - 10)} : undefined;
    await page.screenshot({path: path.join(out, name + '.png'), ...(clip ? {clip} : {})});
    report.screenshots.push(name + '.png');
  };
  const geometry = async (page, label) => {
    const result = await page.evaluate(() => {
      const panel = document.querySelector('.mirror-panel');
      const r = element => {
        const b = element.getBoundingClientRect();
        return {left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height};
      };
      const rows = [...panel.querySelectorAll('.mirror-device')];
      return {panel: r(panel), shell: r(document.querySelector('.island-clip') || document.querySelector('.detached-widget')),
        viewport: {width: innerWidth, height: innerHeight}, scrollWidth: panel.scrollWidth, clientWidth: panel.clientWidth,
        rows: rows.map(row => ({bounds: r(row), action: row.querySelector('.mirror-device-go') ? r(row.querySelector('.mirror-device-go')) : null})),
        heading: panel.querySelector('.mirror-heading strong')?.textContent,
        scrollContainers: [panel, ...panel.querySelectorAll('*')].filter(element => element.scrollHeight > element.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(element).overflowY)).map(element => element.className)};
    });
    report.measurements.push({label, ...result});
    const p = result.panel;
    check(p.left >= -1 && p.top >= -1 && p.right <= result.viewport.width + 1 && p.bottom <= result.viewport.height + 1, label + ': panel stays on screen', result);
    check(result.scrollWidth <= result.clientWidth + 1, label + ': no horizontal panel overflow', {scrollWidth: result.scrollWidth, clientWidth: result.clientWidth});
    check(result.rows.every(row => row.bounds.left >= p.left - 1 && row.bounds.right <= p.right + 1), label + ': device rows fit panel width', result.rows);
    check(result.rows.every(row => !row.action || row.action.right <= row.bounds.right && row.action.left >= row.bounds.left), label + ': primary actions stay inside their rows', result.rows);
    return result;
  };
  const reachable = async (page, locator, label, scroll = true) => {
    if (scroll) await locator.scrollIntoViewIfNeeded();
    const result = await locator.evaluate(element => {
      const r = element.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {hit: !!hit && (hit === element || element.contains(hit)), width: r.width, height: r.height,
        visible: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1};
    });
    check(result.hit && result.visible && result.width >= 24 && result.height >= 24, label + ': readable hit target is reachable', result);
  };
  const contrast = async (page, label) => {
    const values = await page.locator('.mirror-device-copy b,.mirror-device-copy small,.mirror-device-go').evaluateAll(elements => {
      const rgba = value => (value.match(/[\d.]+/g) || []).map(Number);
      const blend = (front, back) => front.slice(0, 3).map((channel, i) => channel * (front[3] ?? 1) + back[i] * (1 - (front[3] ?? 1)));
      const light = rgb => rgb.map(value => {const v = value / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;}).reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
      return elements.map(element => {
        const ancestors = [];
        for (let node = element; node; node = node.parentElement) ancestors.unshift(node);
        let background = [233, 240, 250];
        for (const node of ancestors) background = blend(rgba(getComputedStyle(node).backgroundColor), background);
        const foreground = blend(rgba(getComputedStyle(element).color), background);
        const [a, b] = [light(foreground), light(background)].sort((x, y) => y - x);
        return {text: element.textContent, ratio: (a + .05) / (b + .05)};
      });
    });
    check(values.length > 0 && values.every(value => value.ratio >= 4.5), label + ': device text contrast is at least 4.5:1 over bright desktop', values);
  };
  try {
    for (const mode of modes) {
      const context = await browser.newContext({viewport: mode.viewport, deviceScaleFactor: 1.5});
      const page = await context.newPage();
      page.on('pageerror', error => report.errors.push(error.message));
      // A renderer fixture has no BrowserWindow. Emulate only the native mirror sizing contract: setup temporarily
      // compacts the window, live restores its previous size, and a manually resized window ignores automatic fits.
      // Tests for the real Widgets controller cover persistence and the command ordering separately.
      let windowPhase = 'live', liveBounds = {...mode.viewport}, resizeJob = Promise.resolve();
      await page.exposeFunction('__resizeFixtureWidget', args => {
        resizeJob = resizeJob.then(async () => {
          if (!mode.widget || mode.name === 'widget-min') return {applied: false, userSized: true};
          let next = null;
          if (args.mirrorState === 'setup') {
            if (windowPhase !== 'setup') liveBounds = page.viewportSize();
            windowPhase = 'setup';
            next = args;
          } else if (args.mirrorState === 'live') {
            if (windowPhase === 'setup') next = liveBounds;
            windowPhase = 'live';
          } else if (windowPhase === 'live') next = args;
          if (!next) return {applied: false};
          const bounds = {width: Math.max(320, Math.round(next.width)), height: Math.max(220, Math.round(next.height))};
          await page.setViewportSize(bounds);
          return {applied: true, bounds};
        });
        return resizeJob;
      });
      const initial = structuredClone(base);
      Object.assign(initial.settings, mode.settings);
      initial.mirror = stateFor([phone]);
      await page.addInitScript(state => {
        const updates = [], events = [];
        window.__calls = [];
        window.__publish = value => {state = {...state, ...value}; updates.forEach(fn => fn(structuredClone(state)));};
        window.__ui = event => events.forEach(fn => fn(event));
        window.notch = {getState: async () => structuredClone(state),
          subscribe: fn => {updates.push(fn); return () => updates.splice(updates.indexOf(fn), 1);},
          subscribeLevels: () => () => {}, onUi: fn => {events.push(fn); return () => events.splice(events.indexOf(fn), 1);},
          command: async (name, args) => {window.__calls.push({name, args});
            if (name === 'mirror.quickOpen') window.__ui({type: 'openMirror'});
            if (name === 'widget.resize') return {ok: true, data: await window.__resizeFixtureWidget(args)};
            return {ok: true, data: null};}};
      }, initial);
      await page.goto(origin + (mode.widget ? '/#widget/mirror' : '/'));
      await page.addStyleTag({content: 'html,body{background:#e9f0fa!important}'});
      if (!mode.widget) {
        await page.getByRole('button', {name: 'Open Notch', exact: true}).waitFor();
        await page.evaluate(() => window.__ui({type: 'expand', value: 'hotkey'}));
        await page.getByRole('button', {name: 'Mirror phone', exact: true}).click();
      }
      await settle(page);
      let label = mode.name + '-ready';
      const ready = await geometry(page, label);
      check(ready.heading === (mode.widget ? 'Devices' : 'Phone mirror'), label + ': one clear phone header', ready.heading);
      check(ready.rows[0]?.bounds.width >= ready.panel.width - 8, label + ': device row uses full panel width', ready.rows[0]);
      if (mode.name === 'top' || mode.name === 'top-scaled') check(ready.shell.height / (mode.settings.scale || 1) <= 260, label + ': ready notch has compact height', ready.shell.height);
      await contrast(page, label);
      if (!mode.widget) {
        check(await page.getByRole('tab').count() === 4, label + ': four tabs retain their header space');
        for (const name of ['Mirror phone', 'Downloads', 'Tools', 'Settings']) {
          await reachable(page, page.getByRole('button', {name, exact: true}), label + ' header ' + name, false);
        }
      }
      await reachable(page, page.locator('.mirror-device').first(), label + ' Mirror', false);
      await reachable(page, page.getByRole('button', {name: 'Refresh', exact: true}), label + ' Refresh', false);
      if (!mode.widget) await reachable(page, page.getByRole('button', {name: 'Open phone widget', exact: true}), label + ' widget', false);
      await shot(page, label);
      await publish(page, stateFor([phone], {phase: 'live', activeDevice: phone.id, video: {width: 736, height: 1600}}));
      await settle(page);
      await page.getByRole('button', {name: 'Stop', exact: true}).click();
      await publish(page, stateFor([phone], {phase: 'idle'}));
      await settle(page);
      label = mode.name + '-ended';
      await geometry(page, label);
      check(await page.locator('.mirror-device-go').first().textContent() === 'Mirror again', label + ': action explains restart');
      await shot(page, label);
      await publish(page, stateFor(multiple));
      await settle(page);
      label = mode.name + '-multiple';
      await geometry(page, label);
      await shot(page, label);
      await reachable(page, page.getByRole('button', {name: /Last phone/}), label + ' final phone');
      await page.getByRole('button', {name: /Last phone/}).click();
      check(await page.evaluate(() => window.__calls.some(call => call.name === 'mirror.start' && call.args?.id === 'fixture-last')), label + ': last visible phone starts only when clicked');
      await publish(page, stateFor());
      await settle(page);
      label = mode.name + '-empty';
      await geometry(page, label);
      await shot(page, label);
      const wireless = page.getByRole('button', {name: /Set up Wi-Fi/});
      await reachable(page, wireless, label + ' setup');
      await wireless.click();
      await page.getByRole('form', {name: 'Pair a phone over Wi-Fi', exact: true}).waitFor();
      await settle(page);
      label = mode.name + '-setup';
      await geometry(page, label);
      await reachable(page, page.getByRole('button', {name: 'Pair phone', exact: true}), label + ' submit', mode.name !== 'top' && mode.name !== 'top-scaled');
      await shot(page, label);
      await page.getByRole('button', {name: 'Already paired', exact: true}).click();
      await reachable(page, page.getByRole('button', {name: 'Connect phone', exact: true}), label + ' connect');
      await context.close();
    }
    check(report.errors.length === 0, 'no renderer errors', report.errors);
  } catch (error) {
    check(false, 'suite completed', error.stack);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    report.passed = report.checks.filter(check => check.passed).length;
    report.failed = report.checks.length - report.passed;
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2));
  }
  console.log(JSON.stringify({passed: report.passed, failed: report.failed, failures: report.checks.filter(check => !check.passed)}, null, 2));
  if (report.failed) process.exitCode = 1;
})().catch(error => {console.error(error); process.exitCode = 1;});
