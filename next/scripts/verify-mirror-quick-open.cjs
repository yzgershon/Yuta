'use strict';
// Built-renderer checks with a synthetic native bridge. No phone, discovery,
// credentials, personal profile, installed app, or OS settings are used.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {StateStore} = require('../desktop/state.cjs');
const root = path.resolve(__dirname, '..');
const arg = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index < 0 ? fallback : path.resolve(process.argv[index + 1]);
};
const dist = arg('--dist', path.join(root, 'dist'));
const out = arg('--out', path.join(root, 'artifacts/verification/mirror-quick-open'));
const choices = [
  {address: '192.168.1.24:37125', name: 'Fixture Galaxy', service: 'fixture-a'},
  {address: '192.168.1.25:37126', name: 'Fixture Pixel', service: 'fixture-b'},
];
const usb = {id: 'FIXTURE_USB', name: 'Fixture USB phone', status: 'device', transport: 'usb'};
const wifi = {id: choices[1].address, name: choices[1].name, status: 'device', transport: 'wifi'};

(async () => {
  fs.mkdirSync(out, {recursive: true});
  const report = {at: new Date().toISOString(), evidence: 'Built renderer; synthetic bridge and discovery results only', checks: [], screenshots: [], errors: []};
  const check = (condition, label, detail) => {
    report.checks.push({label, passed: !!condition, ...(detail === undefined ? {} : {detail})});
    assert.ok(condition, label + (detail === undefined ? '' : ': ' + JSON.stringify(detail)));
  };
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://fixture').pathname;
    const file = path.resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(dist + path.sep)) return response.writeHead(403).end();
    try {
      response.setHeader('Content-Type', ({'.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml'})[path.extname(file)] || 'application/octet-stream');
      response.end(fs.readFileSync(file));
    } catch {response.writeHead(404).end();}
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({channel: 'msedge', headless: true});
  const contexts = [];
  const open = async ({settings = {}, viewport = {width: 1000, height: 760}, mirror = {}, downloads = true} = {}) => {
    const context = await browser.newContext({viewport, deviceScaleFactor: 1.5});
    contexts.push(context);
    const page = await context.newPage();
    page.on('pageerror', error => report.errors.push(error.message));
    const initial = new StateStore(path.join(out, 'unused')).data;
    initial.settings = {...initial.settings, theme: 'none', keepOpen: false, ...settings};
    initial.downloads = {enabled: downloads, items: [], error: null};
    initial.mirror = {phase: 'ready', devices: [], activeDevice: null, error: '', wireless: {phase: 'idle', address: null, error: ''}, ...mirror};
    await page.addInitScript(initial => {
      let state = initial;
      const updates = [], events = [];
      window.__calls = [];
      window.__publish = mirror => {
        state = {...state, mirror: {...state.mirror, ...mirror}};
        updates.forEach(fn => fn(structuredClone(state)));
      };
      window.__ui = event => events.forEach(fn => fn(event));
      window.notch = {
        getState: async () => structuredClone(state),
        subscribe: fn => {updates.push(fn); return () => updates.splice(updates.indexOf(fn), 1);},
        onUi: fn => {events.push(fn); return () => events.splice(events.indexOf(fn), 1);},
        subscribeLevels: () => () => {},
        command: async (name, args) => {
          window.__calls.push({name, args});
          if (name === 'mirror.quickOpen') {
            if (!['missing', 'live', 'starting'].includes(state.mirror.phase)) window.__publish({wireless: {phase: 'discovering', address: null, error: ''}});
            window.__ui({type: 'openMirror'});
          }
          if (name === 'mirror.quickSelect') window.__publish({wireless: {phase: 'connecting', address: args.address, error: ''}});
          if (name === 'mirror.cancel') window.__publish({wireless: {phase: 'idle', address: null, error: ''}});
          if (name === 'mirror.start') window.__publish({phase: 'starting', activeDevice: args.id});
          return {ok: true, data: null};
        },
      };
    }, initial);
    await page.goto(origin);
    await page.getByRole('button', {name: 'Open Notch', exact: true}).waitFor();
    await page.evaluate(() => window.__ui({type: 'expand', value: 'hotkey'}));
    await page.getByRole('button', {name: 'Mirror phone', exact: true}).waitFor();
    return page;
  };
  const calls = (page, name) => page.evaluate(value => window.__calls.filter(call => call.name === value), name);
  const publish = (page, value) => page.evaluate(value => window.__publish(value), value);
  const shot = async (page, name) => {
    await page.waitForTimeout(350);
    await page.screenshot({path: path.join(out, name + '.png')});
    report.screenshots.push(name + '.png');
  };
  const geometry = async (page, label) => {
    await page.waitForTimeout(350);
    const result = await page.getByRole('button', {name: 'Mirror phone', exact: true}).evaluate(phone => {
      const button = document.querySelector('.header-status button[aria-label="Files"]');
      const p = phone.getBoundingClientRect(), d = button?.getBoundingClientRect();
      return {
        sibling: phone.previousElementSibling === button,
        sameSize: !!d && Math.abs(p.width - d.width) < 0.1 && Math.abs(p.height - d.height) < 0.1,
        left: !!d && d.right <= p.left + 1,
        hit: phone.contains(document.elementFromPoint(p.x + p.width / 2, p.y + p.height / 2)),
        tooltip: phone.title,
      };
    });
    check(result.sibling && result.sameSize && result.left && result.hit && result.tooltip === 'Mirror phone', label + ': Files immediately precedes Phone with matching accessible chrome', result);
  };
  try {
    const page = await open();
    await geometry(page, 'Top header');
    check(await page.locator('.header-status>button').first().getAttribute('aria-label')==='Settings','Settings is the leftmost toolbar button');
    check(await page.getByRole('button',{name:'Quit Notch',exact:true}).count()===0,'Quit action is outside the toolbar');
    check(await page.getByRole('button',{name:'Downloads',exact:true}).count()===0,
      'The standalone download button is absent when tracking is enabled');
    const actions=await page.locator('.header-status').boundingBox();
    const tabs=await page.getByRole('tablist',{name:'Notch panels'}).boundingBox();
    check(actions.x+actions.width<=tabs.x+1,'Toolbar actions sit left of the tab rail');
    await page.getByRole('button',{name:'Files',exact:true}).click();
    await page.getByRole('tabpanel',{name:'Files',exact:true}).waitFor();
    await page.getByRole('button',{name:'Recent downloads',exact:true}).click();
    await page.getByRole('region',{name:'Recent downloads',exact:true}).waitFor();
    await page.getByRole('tab',{name:'Home',exact:true}).click();
    await page.getByRole('button', {name: 'Tools', exact: true}).click();
    check(await page.getByRole('dialog', {name: 'Tools', exact: true}).getByRole('button', {name: /^Phone mirror/}).count() === 0, 'Tools has no duplicate mirror entry');
    await page.keyboard.press('Escape');
    await page.getByRole('button', {name: 'Mirror phone', exact: true}).focus();
    await page.keyboard.press('Enter');
    await page.getByText('Finding your phone', {exact: true}).waitFor();
    await page.waitForFunction(() => window.__calls.some(call => call.name === 'mirror.present' && call.args.value));
    const order = await page.evaluate(() => ({open: window.__calls.findIndex(call => call.name === 'mirror.quickOpen'), present: window.__calls.findIndex(call => call.name === 'mirror.present' && call.args.value)}));
    check(order.open >= 0 && order.present > order.open, 'Header action precedes native surface presentation', order);
    await page.evaluate(() => window.__ui({type: 'collapse', value: 'pointer'}));
    await page.waitForTimeout(3300);
    check(await page.locator('.mirror-panel').isVisible(), 'Discovery survives pointer leave with Keep open off');
    check((await calls(page, 'mirror.scan')).length === 0, 'No initial or periodic scan races quick discovery');
    check((await calls(page, 'mirror.install')).length === 0 && (await calls(page, 'mirror.start')).length === 0, 'Header does not install tools or invent a started session');
    await shot(page, 'finding');

    await publish(page, {wireless: {phase: 'choosing', address: null, error: '', choices: [choices[0]]}});
    await page.getByText('Is this your phone?', {exact: true}).waitFor();
    check(await page.getByRole('button', {name: 'Mirror Fixture Galaxy', exact: true}).isVisible(), 'One discovered phone requests confirmation without plural wording');
    await shot(page, 'confirm-phone');
    await publish(page, {wireless: {phase: 'choosing', address: null, error: '', choices}});
    await page.getByRole('list', {name: 'Available Wi-Fi phones'}).waitFor();
    check(await page.getByRole('button', {name: 'Mirror Fixture Galaxy', exact: true}).isVisible(), 'Multiple discovery results are explicit choices');
    await shot(page, 'choose-phone');
    await page.getByRole('button', {name: 'Mirror Fixture Pixel', exact: true}).click();
    await page.getByText('Connecting to your phone', {exact: true}).waitFor();
    check((await calls(page, 'mirror.quickSelect')).at(-1)?.args.address === choices[1].address, 'Choice passes only its selected endpoint to native quickSelect');
    await page.evaluate(() => window.__ui({type: 'collapse', value: 'pointer'}));
    check(await page.locator('.mirror-panel').isVisible(), 'Connecting keeps the panel mounted');
    await publish(page, {phase: 'live', devices: [wifi], activeDevice: wifi.id, video: {width: 736, height: 1600}, wireless: {phase: 'connected', address: wifi.id, error: ''}});
    await page.getByText('Live over Wi-Fi', {exact: true}).waitFor();
    check(await page.locator('.mirror-native').count() === 1, 'Published live state renders the native video target');
    await page.getByRole('button', {name: 'Mirror phone', exact: true}).click();
    check(await page.locator('.mirror-native').count() === 1, 'Clicking the header again preserves the live surface');

    const failed = await open();
    await failed.getByRole('button', {name: 'Mirror phone', exact: true}).click();
    await publish(failed, {phase: 'ready', devices: [usb], wireless: {phase: 'error', address: null, error: 'No phone found on this network.'}});
    await failed.getByRole('button', {name: 'Try again', exact: true}).waitFor();
    check(await failed.getByRole('button', {name: /Fixture USB phone/}).isEnabled(), 'Discovery failure leaves USB available');
    check(await failed.getByText('No phone found on this network.', {exact: true}).isVisible(), 'Discovery failure remains visible');
    await shot(failed, 'retry-with-usb');
    await failed.getByRole('button', {name: 'Try again', exact: true}).click();
    await failed.getByText('Finding your phone', {exact: true}).waitFor();
    check((await calls(failed, 'mirror.quickOpen')).length === 2, 'Retry requests quickOpen from the existing panel');
    await failed.getByRole('button', {name: 'Cancel', exact: true}).click();
    check((await calls(failed, 'mirror.cancel')).length === 1, 'Cancel reaches native cancellation');
    await failed.getByRole('button', {name: /Set up Wi-Fi/}).click();
    await failed.getByLabel('Pairing address', {exact: true}).waitFor();
    check(await failed.getByRole('button', {name: 'Pair phone', exact: true}).count() === 1, 'Manual pairing remains available');

    const unavailable = await open();
    await unavailable.getByRole('button', {name: 'Mirror phone', exact: true}).click();
    await publish(unavailable, {phase: 'idle', devices: [], wireless: {phase: 'error', address: null, error: 'No phone found on this network.'}});
    await unavailable.getByText('Phone unavailable', {exact: true}).waitFor();
    check(await unavailable.getByRole('button', {name: 'Try again', exact: true}).isVisible(), 'Idle discovery failure offers a direct retry');
    const usbStep = unavailable.locator('.mirror-usb-help summary').filter({hasText: 'Connect with a USB cable'});
    await usbStep.waitFor();
    check(await unavailable.getByRole('button', {name: /Set up Wi-Fi/}).isVisible() && await usbStep.isVisible(), 'Unavailable phone explains both Wi-Fi setup and USB fallback');
    await usbStep.click();
    check(await unavailable.locator('.mirror-usb-help p').isVisible()
      && (await unavailable.locator('.mirror-usb-help p').innerText()).includes('USB debugging'), 'USB fallback expands into actionable phone-side instructions');
    await shot(unavailable, 'phone-unavailable');
    const missing = await open({mirror: {phase: 'missing'}});
    await missing.getByRole('button', {name: 'Mirror phone', exact: true}).click();
    await missing.getByRole('button', {name: 'Set up phone tools', exact: true}).waitFor();
    check((await calls(missing, 'mirror.install')).length === 0, 'Missing tools offer explicit setup without starting a download');
    const disabled = await open({downloads: false});
    check(await disabled.getByRole('button', {name: 'Mirror phone', exact: true}).isVisible() && await disabled.getByRole('button', {name: 'Downloads', exact: true}).count() === 0, 'Phone stays available when Downloads is hidden');
    for (const [label, settings, viewport] of [
      ['side', {position: 'left'}, {width: 900, height: 820}],
      ['narrow', {scale: 1.3}, {width: 420, height: 700}],
    ]) {
      const small = await open({settings, viewport});
      await geometry(small, label + ' header');
      await small.getByRole('button', {name: 'Mirror phone', exact: true}).click();
      await publish(small, {wireless: {phase: 'choosing', address: null, error: '', choices}});
      await small.getByRole('button', {name: 'Mirror Fixture Pixel', exact: true}).click();
      check((await calls(small, 'mirror.quickSelect')).length === 1, label + ': phone choices remain clickable');
      await shot(small, label + '-connecting');
    }
    const previewContext = await browser.newContext();contexts.push(previewContext);
    const preview = await previewContext.newPage();preview.on('pageerror', error => report.errors.push(error.message));
    await preview.goto(origin);
    await preview.getByRole('button', {name: 'Mirror phone', exact: true}).click();
    await preview.getByText(/Open Mirror phone in the Windows app/).waitFor();
    check(await preview.locator('.mirror-native').count() === 0, 'Browser preview opens guidance without simulated device success');
    check(report.errors.length === 0, 'No renderer exceptions', report.errors);
  } catch (error) {
    report.failure = error.stack;process.exitCode = 1;
    for (const [index, context] of contexts.entries()) for (const page of context.pages()) await page.screenshot({path: path.join(out, `failure-${index}.png`)}).catch(() => {});
  } finally {
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({checks: report.checks.length, failed: report.checks.filter(check => !check.passed).length, error: report.failure, receipt: path.join(out, 'results.json')}, null, 2));
    await browser.close();await new Promise(resolve => server.close(resolve));
  }
})();
