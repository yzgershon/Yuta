'use strict';

// Built-renderer Wi-Fi setup regression. All native commands/devices are doubles.
// Fake pairing codes are redacted from the receipt, and no real phone or profile is used.
// node scripts/verify-mirror-wireless.cjs [--dist path] [--out path]
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {StateStore} = require('../desktop/state.cjs');
const {wirelessAddress} = require('../desktop/mirror-wireless.cjs');

const root = path.resolve(__dirname, '..');
const option = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? path.resolve(process.argv[index + 1]) : fallback;
};
const dist = option('--dist', path.join(root, 'dist'));
const out = option('--out', path.join(root, 'artifacts/verification/mirror-wireless'));
const fakeCode = '582194';
const pairingAddress = '192.168.1.24:37125';
const connectionAddress = '192.168.1.24:42017';
const wifi = {id: connectionAddress, name: 'Fixture Galaxy', status: 'device', transport: 'wifi'};
const usb = {id: 'FIXTURE_USB', name: 'Fixture USB phone', status: 'device', transport: 'usb'};

(async () => {
  assert.ok(fs.existsSync(path.join(dist, 'index.html')), 'Build the renderer first');
  fs.mkdirSync(out, {recursive: true});
  const report = {at: new Date().toISOString(), evidence: 'Headless built renderer, real native endpoint validator, fake command transport and codes; no phone or OS/profile changes', checks: [], screenshots: [], errors: []};
  const check = (condition, label, detail) => {
    report.checks.push({label, passed: !!condition, ...(detail === undefined ? {} : {detail})});
    assert.ok(condition, label + (detail === undefined ? '' : ': ' + JSON.stringify(detail)));
  };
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
  const origin = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({channel: 'msedge', headless: true});
  const calls = (page, name) => page.evaluate(value => window.__calls.filter(call => call.name === value), name);
  const publish = (page, changes) => page.evaluate(value => window.__publish(value), changes);
  const finish = async (page, name, ok = true, error = '') => {
    await page.waitForFunction(value => window.__pending(value), name, {timeout: 3000});
    await page.evaluate(value => window.__finish(value), {name, ok, error});
  };
  const shot = async (page, name) => {
    await page.waitForTimeout(350);
    await page.screenshot({path: path.join(out, name + '.png')});
    report.screenshots.push(name + '.png');
  };
  const open = async ({settings = {}, viewport = {width: 1000, height: 750}, route = '/', mirror = {}, reducedMotion = 'no-preference'} = {}) => {
    const context = await browser.newContext({viewport, deviceScaleFactor: 1.5, reducedMotion});
    const page = await context.newPage();
    await page.exposeFunction('__validateWirelessEndpoint', address => wirelessAddress(address));
    page.on('pageerror', error => report.errors.push(error.message));
    const initial = new StateStore(path.join(out, 'unused')).data;
    initial.settings = {...initial.settings, keepOpen: true, theme: 'none', ...settings};
    initial.mirror = {phase: 'ready', devices: [], activeDevice: null, error: '', wireless: {phase: 'idle', address: null, error: ''}, ...mirror};
    await page.addInitScript(({initial, wifi, fakeCode}) => {
      let state = initial;
      const updates = [], events = [], pending = new Map();
      window.__calls = [];
      window.__publish = changes => {
        state = {...state, ...changes, settings: {...state.settings, ...changes.settings}, mirror: {...state.mirror, ...changes.mirror}};
        updates.forEach(fn => fn(structuredClone(state)));
      };
      window.__ui = event => events.forEach(fn => fn(event));
      window.__state = () => structuredClone(state);
      window.__pending = name => pending.has(name);
      window.__finish = ({name, ok, error}) => {
        const request = pending.get(name);
        if (!request) throw new Error('No pending fake request: ' + name);
        pending.delete(name);
        if (!request.cancelled) {
          const phase = ok ? name === 'mirror.pair' ? 'paired' : 'connected' : 'error';
          window.__publish({mirror: {wireless: {phase, address: request.address, error}, ...(ok && name === 'mirror.connect' ? {phase: 'ready', devices: [wifi], lastWirelessAddress: request.address} : {})}});
        }
        request.resolve(ok ? {ok: true, data: null} : {ok: false, error});
      };
      window.notch = {
        getState: async () => structuredClone(state),
        subscribe: fn => {updates.push(fn); return () => updates.splice(updates.indexOf(fn), 1);},
        subscribeLevels: () => () => {},
        onUi: fn => {events.push(fn); return () => events.splice(events.indexOf(fn), 1);},
        command: async (name, args) => {
          window.__calls.push({name, args: name === 'mirror.pair' ? {address: args.address, code: '[redacted]', correctFakeCode: args.code === fakeCode} : args});
          if (name === 'mirror.quickOpen') window.__ui({type: 'openMirror'});
          if (name === 'settings.update') window.__publish({settings: args});
          if (name === 'mirror.pair' || name === 'mirror.connect') {
            let address;
            try {address = await window.__validateWirelessEndpoint(args.address);}
            catch (error) {return {ok: false, error: error.message};}
            window.__publish({mirror: {wireless: {phase: name === 'mirror.pair' ? 'pairing' : 'connecting', address, error: ''}}});
            return new Promise(resolve => pending.set(name, {resolve, address, cancelled: false}));
          }
          if (name === 'mirror.cancel') {
            pending.forEach(request => {request.cancelled = true;});
            window.__publish({mirror: {wireless: {phase: 'idle', address: null, error: ''}}});
          }
          if (name === 'mirror.start') window.__publish({mirror: {phase: 'live', activeDevice: args.id}});
          if (name === 'mirror.stop') window.__publish({mirror: {phase: 'ready', activeDevice: null}});
          return {ok: true, data: null};
        },
      };
    }, {initial, wifi, fakeCode});
    await page.goto(origin + route.replace(/^\//, ''));
    if (route === '/') {
      await page.getByRole('button', {name: 'Open Notch', exact: true}).waitFor();
      // Native expansion is the shell's normal route; existing shell coverage verifies the collapsed hit area.
      await page.evaluate(() => window.__ui({type: 'expand', value: 'hotkey'}));
      await page.getByRole('button', {name: 'Mirror phone', exact: true}).click();
    }
    await page.locator('.mirror-panel').waitFor();
    return {page, context};
  };
  const enterWifi = async page => {
    await page.getByRole('button', {name: /Set up Wi-Fi/}).click();
    await page.locator('.mirror-wireless').waitFor();
  };
  const fillPair = async page => {
    await page.getByLabel('Pairing address', {exact: true}).fill(pairingAddress);
    await page.getByLabel('Six-digit pairing code', {exact: true}).fill(fakeCode);
  };
  const geometry = async (page, label) => {
    const data = await page.evaluate(() => {
      const panel = document.querySelector('.mirror-panel'), stage = document.querySelector('.mirror-stage');
      const rect = element => {const r = element.getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height};};
      const inputs = [...document.querySelectorAll('.mirror-wireless input')].map(rect);
      return {panel: rect(panel), stage: rect(stage), inputs, clientWidth: stage.clientWidth, scrollWidth: stage.scrollWidth, clientHeight: stage.clientHeight, scrollHeight: stage.scrollHeight};
    });
    check(data.stage.h >= 50 && data.scrollWidth <= data.clientWidth + 2, label + ': usable scroll region without horizontal overflow', data);
    check(data.inputs.every(r => r.w >= 110 && r.x >= data.panel.x - 1 && r.x + r.w <= data.panel.x + data.panel.w + 1), label + ': inputs fit inside panel');
    const submit = page.getByRole('button', {name: 'Pair phone', exact: true});
    await submit.scrollIntoViewIfNeeded();
    check(await submit.isVisible(), label + ': submit can be reached by scrolling');
  };

  try {
    // Address corrections must remove obsolete feedback in either setup step.
    {
      const {page, context} = await open();
      await enterWifi(page);
      await page.getByLabel('Pairing address', {exact: true}).fill('100.78.23.41');
      await page.getByRole('button', {name: 'Pair phone', exact: true}).click();
      check(await page.locator('.mirror-wireless .mirror-error').count() === 1, 'Pairing address without port has inline validation');
      await page.getByLabel('Pairing address', {exact: true}).fill('100.78.23.41:37125');
      check(await page.locator('.mirror-wireless .mirror-error').count() === 0, 'Editing pairing address clears obsolete local validation');
      await publish(page, {mirror: {wireless: {phase: 'error', address: '100.78.23.41:37125', error: 'Use the phone’s private Wi-Fi address on your local network.'}}});
      await page.locator('.mirror-wireless .mirror-error').waitFor();
      check(await page.locator('.mirror-wireless .mirror-error').count() === 1, 'Native rejection is visible before correction');
      await page.getByRole('button', {name: 'Already paired', exact: true}).click();
      check(await page.locator('.mirror-wireless .mirror-error').count() === 0, 'Changing setup mode clears the previous operation’s native error');
      await page.getByLabel('Connection address', {exact: true}).fill('100.78.23.41');
      await page.getByRole('button', {name: 'Connect phone', exact: true}).click();
      check(await page.locator('.mirror-wireless .mirror-error').count() === 1, 'Connection address without port has inline validation');
      await page.getByLabel('Connection address', {exact: true}).fill('100.78.23.41:42017');
      check(await page.locator('.mirror-wireless .mirror-error').count() === 0, 'Editing connection address clears obsolete validation and native feedback');
      await page.getByRole('button', {name: 'New phone', exact: true}).click();
      await page.getByLabel('Pairing address', {exact: true}).fill('\u200e１００．７８．２３．４１\u00a0：\u00a0３７１２５\u200f');
      await page.getByLabel('Six-digit pairing code', {exact: true}).fill(fakeCode);
      await page.getByRole('button', {name: 'Pair phone', exact: true}).click();
      check((await calls(page, 'mirror.pair')).at(-1)?.args.address === '100.78.23.41:37125', 'Copied shared-range pairing address is normalized before submission');
      await finish(page, 'mirror.pair', false, 'The wireless connection timed out. Check the address and port.');
      const networkError = await page.locator('.mirror-wireless .mirror-error').innerText();
      check(!networkError.includes('fresh code') && networkError.includes('same network'), 'Network failure gives network guidance, not an instruction to replace the pairing code');
      await shot(page, 'shared-range-pair-network-error');
      await page.getByLabel('Pairing address', {exact: true}).fill('100.78.23.42:37125');
      check(await page.locator('.mirror-wireless .mirror-error').count() === 0, 'Editing after native failure clears both local and published copies of the error');
      await page.getByLabel('Six-digit pairing code', {exact: true}).fill(fakeCode);
      await page.getByRole('button', {name: 'Pair phone', exact: true}).click();
      await finish(page, 'mirror.pair');
      await page.getByLabel('Connection address', {exact: true}).fill(' 100.78.23.42 \u2236\n 42017 ');
      await page.getByRole('button', {name: 'Connect phone', exact: true}).click();
      check((await calls(page, 'mirror.connect')).at(-1)?.args.address === '100.78.23.42:42017', 'Copied shared-range connection address is normalized independently');
      await finish(page, 'mirror.connect', false, 'Connection refused. Check the current connection port.');
      check((await page.locator('.mirror-wireless .mirror-error').innerText()).includes('main Wireless debugging screen'), 'Connect failure points to the connection screen');
      await page.getByRole('button', {name: 'Connect phone', exact: true}).click();
      await finish(page, 'mirror.connect');
      await page.locator('.mirror-wireless').waitFor({state: 'detached'});
      check((await calls(page, 'mirror.start')).length === 0, 'Shared-range simulated connection still waits for explicit Mirror');
      await context.close();
    }
    {
      const {page, context} = await open();
      check((await calls(page, 'mirror.pair')).length === 0 && (await calls(page, 'mirror.connect')).length === 0, 'Opening Phone does not pair or connect automatically');
      check(await page.getByRole('button', {name: 'Set up Wi-Fi', exact: true}).isVisible()
        && await page.locator('.mirror-usb-help summary').isVisible(), 'Empty state offers both USB and Wi-Fi');
      await page.locator('.mirror-usb-help summary').click();
      check((await page.locator('.mirror-usb-help p').innerText()).includes('USB debugging')
        && await page.locator('.mirror-usb-help p').isVisible(), 'USB guidance expands in the compact empty state');
      await page.locator('.mirror-usb-help summary').click();
      await enterWifi(page);
      // The compact empty panel grows into the pairing form. Wait for the actual unscrolled submit point to become
      // hit-testable through the animated island clip; do not let a locator scroll it into view for this assertion.
      await page.waitForFunction(() => {
        const button = document.querySelector('.mirror-wireless-form button[type="submit"]');
        if (!button) return false;
        const r = button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }, null, {timeout: 5000});
      const initialPair = await page.getByRole('button', {name: 'Pair phone', exact: true}).evaluate(element => {
        const r = element.getBoundingClientRect(), stage = element.closest('.mirror-stage').getBoundingClientRect();
        return {top: r.top, bottom: r.bottom, stageTop: stage.top, stageBottom: stage.bottom, hit: element.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))};
      });
      check(initialPair.hit && initialPair.top >= initialPair.stageTop && initialPair.bottom <= initialPair.stageBottom, 'Top pairing action is visible and hit-testable without scrolling', initialPair);
      await shot(page, 'top-pairing-clean');
      await publish(page, {settings: {keepOpen: false}});
      await page.evaluate(() => window.__ui({type: 'collapse', value: 'pointer'}));
      check(await page.locator('.mirror-wireless').isVisible(), 'Setup remains open when the pointer leaves to use the phone');
      await publish(page, {settings: {keepOpen: true}});
      await page.getByText('Find Wireless debugging on Samsung', {exact: true}).click();
      check((await page.locator('.mirror-wireless-help').innerText()).includes('Software information'), 'Samsung developer-options instructions are discoverable');
      await page.getByText('Find Wireless debugging on Samsung', {exact: true}).click();
      await page.getByLabel('Pairing address', {exact: true}).fill('192.168.1.24');
      await page.getByRole('button', {name: 'Pair phone', exact: true}).click();
      check((await calls(page, 'mirror.pair')).length === 0 && (await page.locator('.mirror-error').innerText()).includes('IP address and port'), 'Invalid address is rejected before native command');
      await fillPair(page);
      check(await page.getByLabel('Six-digit pairing code', {exact: true}).getAttribute('type') === 'password', 'Pairing code is masked');
      await shot(page, 'top-pairing-form');
      await page.getByRole('button', {name: 'Pair phone', exact: true}).click();
      check((await calls(page, 'mirror.pair')).at(-1).args.correctFakeCode, 'Pair submits the entered code to the native bridge');
      check(await page.getByLabel('Six-digit pairing code', {exact: true}).inputValue() === '', 'Pairing code clears immediately while request is pending');
      check(await page.getByRole('button', {name: 'Pairing…', exact: true}).isDisabled(), 'Pairing has busy feedback and blocks duplicate submit');
      check(await page.getByRole('button', {name: 'Already paired', exact: true}).isDisabled(), 'Cannot switch form during pairing');
      await finish(page, 'mirror.pair');
      await page.getByLabel('Connection address', {exact: true}).waitFor();
      check(await page.getByLabel('Connection address', {exact: true}).inputValue() === '', 'Pairing port is not reused as connection port');
      check((await calls(page, 'mirror.connect')).length === 0, 'Pair success waits for an explicit Connect');
      check((await page.locator('.mirror-wireless-guide').innerText()).includes('different port'), 'Connection instruction explains the different port');
      await page.getByLabel('Connection address', {exact: true}).fill(connectionAddress);
      await page.getByRole('button', {name: 'Connect phone', exact: true}).click();
      check((await calls(page, 'mirror.connect')).at(-1).args.address === connectionAddress, 'Connect uses the separate connection endpoint');
      await finish(page, 'mirror.connect', false, 'Connection timed out. Check the phone and Wi-Fi.');
      await page.waitForTimeout(100);
      await publish(page, {mirror: {phase: 'checking'}});
      await publish(page, {mirror: {phase: 'ready'}});
      check((await page.locator('.mirror-wireless .mirror-error').innerText()).includes('Connection timed out'), 'Connection error survives native state updates');
      check(await page.getByLabel('Connection address', {exact: true}).inputValue() === connectionAddress, 'Connection failure retains address for correction');
      await shot(page, 'top-connect-error');
      await page.getByRole('button', {name: 'Connect phone', exact: true}).click();
      await finish(page, 'mirror.connect');
      await page.locator('.mirror-wireless').waitFor({state: 'detached'});
      check((await calls(page, 'mirror.start')).length === 0, 'Successful connection waits for explicit Mirror');
      const device = page.getByRole('button', {name: /Fixture Galaxy.*Mirror/});
      check((await device.innerText()).includes('Wi-Fi'), 'Ready device shows Wi-Fi transport');
      await device.click();
      await page.getByText('Live over Wi-Fi', {exact: true}).waitFor();
      check((await calls(page, 'mirror.start')).at(-1).args.id === connectionAddress, 'Chosen Wi-Fi device starts through existing mirror route');
      await shot(page, 'top-live-wifi');
      await page.getByRole('button', {name: 'Stop', exact: true}).click();
      await enterWifi(page);
      check(await page.getByLabel('Connection address', {exact: true}).inputValue() === connectionAddress, 'Previously successful connection endpoint is restored');
      const persisted = await page.evaluate(() => JSON.stringify({state: window.__state(), localStorage: {...localStorage}, sessionStorage: {...sessionStorage}, calls: window.__calls}));
      check(!persisted.includes(fakeCode), 'Code is absent from app state, storage and redacted fixture logs');
      await context.close();
    }
    {
      const {page, context} = await open();
      await enterWifi(page);
      await fillPair(page);
      await page.getByRole('button', {name: 'Pair phone', exact: true}).click();
      await finish(page, 'mirror.pair', false, 'Pairing failed. The code expired.');
      check((await page.locator('.mirror-wireless .mirror-error').innerText()).includes('fresh code'), 'Pair failure explains how to retry');
      check(await page.getByLabel('Six-digit pairing code', {exact: true}).inputValue() === '', 'Rejected pairing does not retain code');
      check(await page.getByLabel('Connection address', {exact: true}).count() === 0, 'Native pair rejection never advances to a false success');
      await fillPair(page);
      await page.getByRole('button', {name: 'Pair phone', exact: true}).click();
      await page.getByRole('button', {name: 'Cancel', exact: true}).click();
      check((await calls(page, 'mirror.cancel')).length === 1, 'Cancel calls dedicated pending-operation cancellation');
      check((await page.locator('.mirror-wireless-message').innerText()).includes('may already have completed'), 'Cancel honestly describes pairing that might have completed');
      await finish(page, 'mirror.pair');
      check(await page.getByLabel('Pairing address', {exact: true}).count() === 1, 'Late pair resolution cannot advance a cancelled form');
      check((await calls(page, 'mirror.connect')).length === 0, 'Cancelled pairing never connects automatically');
      await page.getByRole('button', {name: 'Already paired', exact: true}).click();
      await page.getByLabel('Connection address', {exact: true}).fill(connectionAddress);
      await page.getByLabel('Connection address', {exact: true}).press('Enter');
      check((await calls(page, 'mirror.connect')).length === 1, 'Previously paired path supports keyboard submit without pairing');
      await page.getByRole('button', {name: 'Back to Home', exact: true}).or(page.getByRole('tab', {name: 'Home', exact: true})).first().click();
      check((await calls(page, 'mirror.cancel')).length === 2, 'Leaving pending setup cancels the owned operation');
      await finish(page, 'mirror.connect', false, 'Cancelled');
      await context.close();
    }
    {
      const {page, context} = await open({mirror: {wireless: {phase: 'paired', address: pairingAddress, error: ''}}});
      await enterWifi(page);
      check(await page.getByLabel('Connection address', {exact: true}).inputValue() === '', 'Recovered paired state never prefills the pairing endpoint');
      await page.getByLabel('Connection address', {exact: true}).fill('[fe80::1%7]:42017');
      await page.getByRole('button', {name: 'Connect phone', exact: true}).click();
      check((await calls(page, 'mirror.connect')).at(-1)?.args.address === '[fe80::1%7]:42017', 'Scoped IPv6 endpoint reaches native validation');
      await page.getByRole('button', {name: 'Cancel', exact: true}).click();
      await finish(page, 'mirror.connect', false, 'Cancelled');
      await context.close();
    }
    for (const scenario of [
      {label: 'side', settings: {position: 'left'}},
      {label: 'widget', route: '/#widget/mirror', viewport: {width: 360, height: 500}},
      {label: 'small-widget', route: '/#widget/mirror', viewport: {width: 320, height: 220}},
      {label: 'reduced-motion', reducedMotion: 'reduce'},
    ]) {
      const {page, context} = await open(scenario);
      await enterWifi(page);
      await geometry(page, scenario.label);
      await shot(page, scenario.label + '-pair');
      await page.getByRole('button', {name: 'Already paired', exact: true}).click();
      await page.getByLabel('Connection address', {exact: true}).fill(connectionAddress);
      await page.getByRole('button', {name: 'Connect phone', exact: true}).click();
      await finish(page, 'mirror.connect');
      await page.getByRole('button', {name: /Fixture Galaxy.*Mirror/}).click();
      check(await page.getByText('Live over Wi-Fi', {exact: true}).count() === 1, scenario.label + ': live transport is accurate');
      await shot(page, scenario.label + '-live');
      await context.close();
    }
    {
      const {page, context} = await open({mirror: {devices: [usb, {...wifi, status: 'offline'}]}});
      check((await page.getByRole('button', {name: /Fixture Galaxy/}).innerText()).includes('Check Wireless debugging'), 'Offline Wi-Fi device does not ask to reconnect a USB cable');
      await page.getByRole('button', {name: /Fixture USB phone.*Mirror/}).click();
      check(await page.getByText('Live over USB', {exact: true}).count() === 1, 'Existing USB device still mirrors with USB status');
      await context.close();
    }
    {
      const {page, context} = await open({mirror: {phase: 'missing'}});
      check((await calls(page, 'mirror.install')).length === 0, 'First-time setup never downloads tools automatically');
      check((await page.locator('.mirror-catalogue-body').innerText()).includes('scrcpy and the Android platform tools')
        && await page.getByRole('button', {name: 'Set up phone tools', exact: true}).isVisible(), 'Missing tools explains the shared dependency and offers explicit setup');
      await page.getByRole('button', {name: 'Set up phone tools', exact: true}).click();
      check((await calls(page, 'mirror.install')).length === 1, 'Tools setup remains explicit');
      await context.close();
    }
    check(report.errors.length === 0, 'No renderer exceptions', report.errors);
  } catch (error) {
    report.failure = error.stack;
    for (const context of browser.contexts()) {
      for (const page of context.pages()) {
        await page.screenshot({path: path.join(out, 'failure.png')}).catch(() => {});
        report.geometryAtFailure = await page.evaluate(() => [...document.querySelectorAll('.mirror-panel,.mirror-stage,.mirror-wireless,.mirror-wireless-switch,.notch-header')].map(e => {const r = e.getBoundingClientRect(); return {class: e.className, x: r.x, y: r.y, w: r.width, h: r.height, scrollTop: e.scrollTop, scrollHeight: e.scrollHeight};})).catch(() => null);
      }
    }
    process.exitCode = 1;
  } finally {
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({passed: report.checks.filter(c => c.passed).length, failed: report.checks.filter(c => !c.passed).length, screenshots: report.screenshots.length, error: report.failure, receipt: path.join(out, 'results.json')}, null, 2));
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})();
