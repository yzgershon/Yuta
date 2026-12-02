'use strict';
// Renderer-only fixtures. No personal clipboard reads, OS paste or installed app.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {StateStore} = require('../desktop/state.cjs');

(async () => {
  const root = path.resolve(__dirname, '..');
  const dist = path.resolve(root, process.env.CLIPBOARD_VERIFY_DIST || 'dist');
  const out = path.join(root, 'artifacts/verification/clipboard-history');
  fs.mkdirSync(out, {recursive: true});
  const initial = new StateStore(path.join(out, 'unused-fixture')).data;
  initial.settings = {...initial.settings, keepOpen: true, hover: false, lastTab: false};
  initial.clipboard = Array.from({length: 84}, (_, i) => ({
    id: crypto.createHash('sha256').update('clipboard fixture ' + i).digest('hex'),
    kind: 'text', text: `Clipboard fixture ${String(i + 1).padStart(2, '0')}`,
    pinned: i === 83, createdAt: Date.now() - (i === 83 ? 30 * 86400000 : i * 3600000),
  }));
  initial.clipboard[1] = {...initial.clipboard[1], kind: 'image', text: '', width: 800, height: 600,
    preview: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="#273650"/><circle cx="55" cy="20" r="12" fill="#d4baff"/><path d="M0 60 25 25 50 60 65 40 80 60" fill="#9cc5e0"/></svg>')};
  initial.clipboard[2] = {...initial.clipboard[2], kind: 'link', text: 'https://example.invalid/fixture'};
  const server = http.createServer((req, res) => {
    const relative = new URL(req.url, 'http://fixture').pathname;
    const file = path.resolve(dist, '.' + (relative === '/' ? '/index.html' : relative));
    if (!file.startsWith(dist + path.sep)) return res.writeHead(403).end();
    try {
      res.setHeader('Content-Type', ({'.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png'})[path.extname(file)] || 'application/octet-stream');
      res.end(fs.readFileSync(file));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({channel: 'msedge', headless: true});
  const page = await browser.newPage({viewport: {width: 1100, height: 850}, deviceScaleFactor: 1.5});
  const errors = [], checks = [], images = [];
  page.on('pageerror', error => errors.push(error.message));
  const check = (name, value) => { assert.ok(value, name); checks.push(name); };
  await page.addInitScript(state => {
    let current = state;
    const listeners = new Set(), events = new Set();
    window.__calls = [];
    window.__fixture = patch => {
      current = {...current, ...patch, settings: {...current.settings, ...patch.settings}};
      for (const fn of listeners) fn(structuredClone(current));
    };
    window.__ui = event => { for (const fn of events) fn(event); };
    window.notch = {
      getState: async () => structuredClone(current),
      subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
      subscribeLevels: () => () => {},
      onUi: fn => { events.add(fn); return () => events.delete(fn); },
      command: async (name, args) => {
        window.__calls.push({name, args});
        if (name === 'shortcuts.record') {
          if (args.recording) window.__recording = args.id;
          else if (window.__recording === args.id) window.__recording = null;
        }
        if (name === 'settings.update' && args.clipboardHotkey && args.clipboardHotkey === current.settings.hotkey)
          return {ok: false, error: 'Open Yuta and Open clipboard need different shortcuts.'};
        if (name === 'settings.update') window.__fixture({settings: args});
        if (name === 'window.closeSettings') window.__ui({type: 'closeSettings'});
        if (name === 'clipboard.pin') window.__fixture({clipboard: current.clipboard.map(item => item.id === args.id ? {...item, pinned: !item.pinned} : item)});
        if (name === 'clipboard.remove') window.__fixture({clipboard: current.clipboard.filter(item => item.id !== args.id)});
        if (name === 'clipboard.clear') window.__fixture({clipboard: current.clipboard.filter(item => item.pinned)});
        return {ok: true};
      },
    };
  }, initial);

  const stable = async () => {
    await page.waitForFunction(() => {
      const el = document.querySelector('.island');
      if (!el) return false;
      const rect = el.getBoundingClientRect(), key = [rect.x, rect.y, rect.width, rect.height].map(x => x.toFixed(2)).join(',');
      const previous = window.__rectCheck;
      window.__rectCheck = {key, count: previous?.key === key ? previous.count + 1 : 0};
      return window.__rectCheck.count >= 6;
    }, null, {polling: 'raf'});
  };
  const capture = async name => {
    await stable();
    await page.screenshot({path: path.join(out, name + '.png')});
    images.push(name);
  };
  const id = index => initial.clipboard[index].id;
  const homeRow = index => page.locator(`.yh-clip[data-clip="${id(index)}"]`);
  const pinSize = async locator => locator.evaluate(el => {
    const r = el.getBoundingClientRect(), parent = el.closest('.yh-clip,.clip-entry').getBoundingClientRect();
    return {w: r.width, h: r.height, inside: r.x >= parent.x && r.right <= parent.right + .5 && r.y >= parent.y && r.bottom <= parent.bottom + .5};
  });

  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.getByRole('button', {name: 'Open Notch', exact: true}).click();
    await page.locator('.yh-clip').first().waitFor();
    await stable();
    check('Home initially mounts only the first 40 copies', await page.locator('.yh-clip').count() === 40);
    check('Home shows rolling retention', await page.locator('.yh-clip-retention').innerText() === '7 days');
    check('Image thumbnail is actual image content', await homeRow(1).locator('img').evaluate(el => el.complete && el.naturalWidth > 0));
    const firstPin = homeRow(0).getByRole('button', {name: 'Pin Clipboard fixture 01', exact: true});
    const initialSize = await pinSize(firstPin);
    check('Home pin is always visible and at least 24px', initialSize.w >= 24 && initialSize.h >= 24 && initialSize.inside && await firstPin.isVisible());
    await firstPin.focus();
    await page.keyboard.press('Space');
    await homeRow(0).getByRole('button', {name: 'Unpin Clipboard fixture 01', exact: true}).waitFor();
    check('Home keyboard pin exposes pressed state', await homeRow(0).locator('.yh-clip-pin').getAttribute('aria-pressed') === 'true');
    check('Pin does not trigger paste', !(await page.evaluate(() => window.__calls)).some(call => call.name === 'clipboard.paste'));
    await capture('home-pinned-top');
    await page.keyboard.press('Space');
    await homeRow(0).getByRole('button', {name: 'Pin Clipboard fixture 01', exact: true}).waitFor();
    const before = await page.evaluate(() => window.__calls.length);
    await homeRow(1).locator('.yh-clip-main').click();
    check('Home image still pastes using the original id', (await page.evaluate(n => window.__calls.slice(n), before)).some(call => call.name === 'clipboard.paste' && call.args.id === id(1)));
    const list = page.locator('.yh-clip-list');
    for (const minimum of [80, 84]) {
      await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
      await page.waitForFunction(n => document.querySelectorAll('.yh-clip').length >= n, minimum);
    }
    await homeRow(83).scrollIntoViewIfNeeded();
    check('Old pinned copies remain reachable beyond the previous 40-item limit', await homeRow(83).getByRole('button', {name: 'Unpin Clipboard fixture 84'}).isVisible());

    // The global-shortcut route must open the hidden workspace even when Home
    // is configured as the default. The actual registrar is covered separately.
    await page.evaluate(() => { window.__ui({type: 'forceCollapse'}); window.__ui({type: 'selectTab', value: 'clipboard'}); });
    await page.getByRole('tabpanel', {name: 'Clipboard', exact: true}).waitFor();
    await stable();
    check('Clipboard stays hidden from the normal tab rail', await page.getByRole('tab', {name: 'Clipboard', exact: true}).count() === 0);
    check('Direct open provides a real Back to Home action', await page.getByRole('button', {name: 'Back to Home', exact: true}).isVisible());
    const row = page.locator(`.clip-entry[data-clip="${id(0)}"]`);
    await row.scrollIntoViewIfNeeded();
    await row.getByRole('button', {name: 'Pin item', exact: true}).focus();
    await page.keyboard.press('Space');
    await row.getByRole('button', {name: 'Unpin item', exact: true}).waitFor();
    check('Workspace keyboard pin exposes pressed state', await row.locator('.clip-pin').getAttribute('aria-pressed') === 'true');
    const fullSize = await pinSize(row.locator('.clip-pin'));
    check('Workspace pin fits and has a usable hit area ' + JSON.stringify(fullSize), fullSize.inside && fullSize.w >= 24 && fullSize.h >= 24);
    await page.getByRole('button', {name: 'Pinned', exact: true}).click();
    check('Pinned filter includes both a recent pin and the old retained pin', await page.locator('.clip-entry').count() === 2);
    await capture('workspace-pinned-top');
    await row.getByRole('button', {name: 'Unpin item', exact: true}).click();
    await row.waitFor({state: 'detached'});
    check('Unpin immediately leaves the pinned filter', await page.locator('.clip-entry').count() === 1);
    await page.getByRole('button', {name: 'Back to Home', exact: true}).click();
    await page.getByRole('tabpanel', {name: 'Home', exact: true}).waitFor();
    check('Back returns to Home without changing configured default', (await page.evaluate(() => window.notch.getState())).settings.lastTab === false);

    await page.evaluate(() => window.__fixture({settings: {position: 'left', scale: 1.3}}));
    await page.setViewportSize({width: 720, height: 900});
    await stable();
    await homeRow(0).scrollIntoViewIfNeeded();
    const sideSize = await pinSize(homeRow(0).locator('.yh-clip-pin'));
    check('Home pin stays inside its row at side layout and 1.3 scale', sideSize.inside && sideSize.w >= 24);
    await capture('home-pinned-side-130');
    await homeRow(0).hover();
    await homeRow(0).getByRole('button', {name: 'Delete Clipboard fixture 01 from clipboard history', exact: true}).click();
    await homeRow(0).waitFor({state: 'detached'});
    check('Hover deletion remains available', !(await page.evaluate(() => window.notch.getState())).clipboard.some(item => item.id === id(0)));
    await page.evaluate(() => window.__ui({type: 'selectTab', value: 'clipboard'}));
    await page.getByRole('tabpanel', {name: 'Clipboard', exact: true}).waitFor();
    await page.getByRole('button', {name: 'Links', exact: true}).click();
    await stable();
    const linkRow = page.locator('.clip-entry');
    const linkSize = await pinSize(linkRow.locator('.clip-pin'));
    check('Side workspace link actions remain in their card', linkSize.inside);
    await capture('workspace-link-side-130');
    await page.evaluate(() => window.__ui({type: 'settings'}));
    const shortcut = page.getByRole('button', {name: 'Change clipboard shortcut', exact: true});
    await shortcut.scrollIntoViewIfNeeded();
    check('Settings shows the default clipboard shortcut', (await shortcut.innerText()).replace(/\s+/g, ' ').trim() === 'Alt + Shift + V');
    await shortcut.click();
    await page.waitForFunction(() => window.__recording && document.querySelector('[aria-label="Change clipboard shortcut"]').textContent.includes('Press your shortcut'));
    check('Recorder waits for native suspension acknowledgement', !!(await page.evaluate(() => window.__recording)));
    await page.keyboard.press('Alt+Space');
    await page.getByRole('alert').filter({hasText: 'different shortcuts'}).waitFor();
    check('An owned shortcut conflict stays in the recorder with the old preference intact', (await page.evaluate(() => window.notch.getState())).settings.clipboardHotkey === 'Alt+Shift+V' && !!(await page.evaluate(() => window.__recording)));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.__recording);
    check('Escape restores native shortcuts without changing the preference', (await shortcut.innerText()).includes('Alt + Shift + V'));
    await shortcut.click();
    await page.waitForFunction(() => window.__recording && document.querySelector('[aria-label="Change clipboard shortcut"]').textContent.includes('Press your shortcut'));
    await page.keyboard.press('Control+Alt+p');
    await page.waitForFunction(() => window.__calls.some(call => call.name === 'settings.update' && call.args.clipboardHotkey === 'Control+Alt+P'));
    await page.waitForFunction(() => !window.__recording);
    check('Settings records a new clipboard shortcut', (await page.evaluate(() => window.notch.getState())).settings.clipboardHotkey === 'Control+Alt+P');
    await shortcut.click();
    await page.waitForFunction(() => !!window.__recording);
    await shortcut.evaluate(el => el.blur());
    await page.waitForFunction(() => !window.__recording);
    check('Blurring the recorder restores native shortcuts', !(await shortcut.innerText()).includes('Press your shortcut'));
    await shortcut.click();
    await page.waitForFunction(() => window.__recording && document.querySelector('[aria-label="Change clipboard shortcut"]').textContent.includes('Press your shortcut'));
    await page.evaluate(() => { const id=window.__recording; window.__recording=null; window.__ui({type:'shortcutRecordingEnded',value:{id}}); });
    await page.waitForFunction(() => !document.querySelector('[aria-label="Change clipboard shortcut"]').textContent.includes('Press your shortcut'));
    check('Native timeout notification exits the recorder', (await shortcut.innerText()).includes('Ctrl + Alt + P'));
    await page.getByRole('button', {name: 'Disable clipboard shortcut', exact: true}).click();
    await page.waitForFunction(() => window.__calls.some(call => call.name === 'settings.update' && call.args.clipboardHotkey === ''));
    check('Settings can disable the clipboard shortcut', (await page.evaluate(() => window.notch.getState())).settings.clipboardHotkey === '');
    await shortcut.click();
    await page.waitForFunction(() => !!window.__recording);
    await page.getByRole('button', {name: 'Close settings', exact: true}).click();
    await page.waitForFunction(() => !window.__recording);
    await shortcut.waitFor({state:'detached'});
    check('Closing settings restores native shortcuts', !await shortcut.count());
    check('No renderer errors', errors.length === 0);
    const result = {at: new Date().toISOString(), evidence: 'Isolated renderer with synthetic clipboard and fake native commands; no OS clipboard/paste or personal profile', checks, images, errors};
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  } catch (error) {
    await page.screenshot({path: path.join(out, 'failure.png')});
    throw error;
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
