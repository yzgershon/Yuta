'use strict';

// Keyboard and cancellation checks against the built renderer. Every command is a fixture.
const {chromium} = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {StateStore} = require('../desktop/state.cjs');

(async () => {
  const root = path.resolve(__dirname, '..');
  const dist = path.join(root, 'dist');
  const negative = process.argv.includes('--expect-regression');
  const out = path.join(root, 'artifacts/verification/input-interactions', negative ? 'negative-control' : 'fixed');
  fs.mkdirSync(out, {recursive: true});
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://local').pathname;
    const file = path.resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(dist + path.sep)) return res.writeHead(403).end();
    try {
      res.setHeader('Content-Type', ({'.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css'})[path.extname(file)] || 'application/octet-stream');
      res.end(fs.readFileSync(file));
    } catch {res.writeHead(404).end();}
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({channel: 'msedge', headless: true});
  const page = await browser.newPage({viewport: {width: 1100, height: 760}});
  const errors = [], checks = [];
  page.on('pageerror', error => errors.push(error.message));

  try {
    const state = new StateStore(path.join(out, 'unused')).data;
    state.settings = {...state.settings, keepOpen: true, hiddenTabs: [], theme: 'none'};
    state.media = {title: 'Interaction fixture', artist: 'Local fixture', source: 'Fixture', album: '', artwork: null, playing: false, position: 30, duration: 120, updatedAt: Date.now(), canSeek: true};
    state.audio = {volume: 30, muted: false, output: 'Fixture output', devices: [], levels: Array(24).fill(0)};
    state.brightness = 40;
    state.clipboard = [{id: 'a'.repeat(64), kind: 'text', text: 'Alpha fixture clipboard text', createdAt: Date.now(), pinned: false}];
    await page.addInitScript(initial => {
      let state = initial;
      const updates = [], events = [];
      window.__calls = [];
      window.__brightnessMode = 'reject';
      window.__brightnessPending = [];
      window.__fixture = changes => {
        state = {...state, ...changes, settings: {...state.settings, ...changes.settings}};
        updates.forEach(fn => fn(structuredClone(state)));
      };
      window.__resetMedia = () => window.__fixture({media: {...state.media, position: 30, updatedAt: Date.now()}});
      window.__ui = event => events.forEach(fn => fn(event));
      window.notch = {
        getState: async () => structuredClone(state),
        subscribe: fn => {updates.push(fn); return () => {};},
        subscribeLevels: () => () => {},
        onUi: fn => {events.push(fn); return () => {const i = events.indexOf(fn); if (i >= 0) events.splice(i, 1);};},
        command: async (name, args) => {
          window.__calls.push({name, args});
          if (name === 'settings.update') window.__fixture({settings: args});
          if (name === 'media.seek') window.__fixture({media: {...state.media, position: args.position, updatedAt: Date.now()}});
          if (name === 'brightness.set') {
            if (window.__brightnessMode === 'defer') {
              return new Promise(resolve => window.__brightnessPending.push({value: args.value, resolve}));
            }
            return {ok: false, error: 'Fixture: display rejected the change'};
          }
          return {ok: true};
        },
      };
    }, state);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.getByRole('button', {name: 'Open Notch', exact: true}).click();
    await page.getByRole('tab', {name: 'Home', exact: true}).waitFor();

    const resetSeek = async slider => {
      await slider.press('Home');
      await page.evaluate(() => {window.__resetMedia(); window.__calls = [];});
      await page.waitForTimeout(30);
    };
    for (const panel of ['Home', 'Now playing']) {
      await page.getByRole('tab', {name: panel, exact: true}).click();
      const slider = page.getByRole('slider', {name: 'Seek playback', exact: true});
      for (const key of ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']) {
        await resetSeek(slider);
        await slider.press(key);
        const calls = await page.evaluate(() => window.__calls.filter(call => call.name === 'media.seek'));
        checks.push({name: `${panel} seek ${key}`, passes: calls.length === 1, calls});
      }
      await resetSeek(slider);
      const box = await slider.boundingBox();
      await page.mouse.move(box.x + box.width * .7, box.y + box.height / 2);
      await page.mouse.down();
      const moved = Number(await slider.inputValue());
      await slider.dispatchEvent('pointercancel', {pointerId: 1});
      await page.waitForTimeout(50);
      const cancelled = Number(await slider.inputValue());
      checks.push({name: `${panel} seek pointer cancellation`, passes: moved > 30 && Math.abs(cancelled - 30) < .2, moved, cancelled});
      // Release after taking the cancellation evidence, then restore the fixture.
      await page.mouse.up();
      await resetSeek(slider);
    }

    await page.getByRole('tab', {name: 'Clipboard', exact: true}).click();
    const search = page.getByRole('textbox', {name: 'Search clipboard', exact: true});
    await search.fill('Alpha');
    await page.evaluate(() => {window.__calls = [];});
    await search.press('Enter');
    const searchCalls = await page.evaluate(() => window.__calls.filter(call => call.name.startsWith('clipboard.')));
    checks.push({name: 'Search Enter does not copy the selected clipboard item', passes: searchCalls.length === 0, calls: searchCalls});
    await page.getByRole('list', {name: 'Clipboard history', exact: true}).focus();
    await page.keyboard.press('Enter');
    const listCopies = await page.evaluate(() => window.__calls.filter(call => call.name === 'clipboard.copy'));
    checks.push({name: 'Clipboard list Enter still copies', passes: listCopies.length === searchCalls.length + 1});

    await page.getByRole('tab', {name: 'Controls', exact: true}).click();
    const brightness = page.getByRole('slider', {name: 'Brightness', exact: true});
    await brightness.press('ArrowRight');
    await page.getByText('Fixture: display rejected the change', {exact: true}).waitFor();
    await page.waitForTimeout(80);
    const actual = Number(await brightness.inputValue());
    checks.push({name: 'Rejected slider change returns to the actual reported value', passes: actual === 40, actual});

    // An old hardware rejection must not undo a newer adjustment in flight.
    await page.evaluate(() => {
      window.__fixture({brightness: 39});
    });
    await page.waitForTimeout(30);
    await page.evaluate(() => {
      window.__fixture({brightness: 40});
      window.__brightnessMode = 'defer';
    });
    await page.waitForTimeout(30);
    await brightness.press('ArrowRight');
    await brightness.press('ArrowRight');
    await page.evaluate(() => window.__brightnessPending[0].resolve({ok: false, error: 'Fixture: older brightness request failed'}));
    await page.waitForTimeout(50);
    const newerAdjustment = Number(await brightness.inputValue());
    checks.push({name: 'Older slider rejection preserves a newer adjustment', passes: newerAdjustment === 42, actual: newerAdjustment});
    await page.evaluate(() => {
      const pending = window.__brightnessPending[1];
      window.__fixture({brightness: pending.value});
      pending.resolve({ok: true});
    });
    await page.waitForTimeout(50);
    const confirmedAdjustment = Number(await brightness.inputValue());
    checks.push({name: 'Newer slider success settles to hardware readback', passes: confirmedAdjustment === 42, actual: confirmedAdjustment});

    await page.evaluate(() => {
      window.__ui({type: 'forceCollapse'});
      window.__fixture({
        settings: {musicVisualizer: false},
        morph: {kind: 'music', id: 123, expires: Date.now() + 10000, title: 'Fixture song', detail: 'Fixture artist'},
      });
    });
    await page.locator('.morph-music').waitFor();
    const disabledSpectrum = await page.locator('.morph-music canvas').count();
    checks.push({name: 'Music notice respects the disabled visualizer preference', passes: disabledSpectrum === 0, canvases: disabledSpectrum});
    await page.evaluate(() => window.__fixture({settings: {musicVisualizer: true}}));
    await page.waitForTimeout(50);
    const enabledSpectrum = await page.locator('.morph-music canvas').count();
    checks.push({name: 'Music notice restores the enabled visualizer', passes: enabledSpectrum === 1, canvases: enabledSpectrum});

    const failures = checks.filter(check => !check.passes);
    const result = {at: new Date().toISOString(), evidence: 'Built renderer with fixture media, clipboard, and rejected brightness command; no OS writes', negative, checks, failures, errors};
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(result, null, 2));
    assert.deepEqual(errors, []);
    if (negative) {
      for (const name of ['Home seek ArrowUp', 'Now playing seek ArrowUp', 'Home seek pointer cancellation', 'Search Enter does not copy the selected clipboard item', 'Rejected slider change returns to the actual reported value']) {
        assert.ok(failures.some(failure => failure.name === name), 'Negative control must reproduce: ' + name);
      }
    } else assert.deepEqual(failures, []);
    console.log(JSON.stringify({checks: checks.length, negative, failures: failures.map(check => check.name), errors}));
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
