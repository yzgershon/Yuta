'use strict';

// Renderer entry-point regression. No installed profile or Windows settings are used.
const {chromium} = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {StateStore} = require('../desktop/state.cjs');

function serveBuild(dist) {
  return http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://local').pathname;
    const file = path.resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(dist + path.sep)) return res.writeHead(403).end();
    try {
      const types = {'.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png'};
      res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
      res.end(fs.readFileSync(file));
    } catch {
      res.writeHead(404).end();
    }
  });
}

// Installed code receives these same state updates and native UI events.
// The fixture never connects to the user's live desktop bridge.
function installFixture(initial) {
  let state = initial;
  const updates = [];
  const events = [];
  window.__fixture = changes => {
    state = {...state, ...changes, settings: {...state.settings, ...changes.settings}};
    updates.forEach(fn => fn(structuredClone(state)));
  };
  window.__ui = event => events.forEach(fn => fn(event));
  window.notch = {
    getState: async () => structuredClone(state),
    subscribe: fn => {
      updates.push(fn);
      return () => {};
    },
    subscribeLevels: () => () => {},
    onUi: fn => {
      events.push(fn);
      return () => {
        const index = events.indexOf(fn);
        if (index >= 0) events.splice(index, 1);
      };
    },
    command: async (name, args) => {
      if (name === 'settings.update') window.__fixture({settings: args});
      if (name === 'ui.bounds') window.__lastBounds = args;
      return {ok: true};
    },
  };
  window.__startFrames = duration => {
    const element = document.querySelector('.island');
    const start = performance.now();
    window.__frames = [];
    window.__framesReady = new Promise(resolve => {
      const frame = () => {
        const rect = element.getBoundingClientRect();
        const panel = element.querySelector('.expanded-content');
        const exiting = !!panel?.matches('[aria-hidden="true"]');
        const hit = window.__lastBounds;
        window.__frames.push({
          ms: Math.round(performance.now() - start), height: rect.height, width: rect.width,
          exiting, inert: exiting && panel.inert && getComputedStyle(panel).pointerEvents === 'none',
          painted: exiting && Number(getComputedStyle(panel).opacity) > .02 &&
            Math.abs(panel.getBoundingClientRect().top - rect.top) < 2,
          closedHit: hit?.mode === 'closed' ? hit.height : undefined,
        });
        if (performance.now() - start < duration) requestAnimationFrame(frame);
        else resolve(window.__frames);
      };
      requestAnimationFrame(frame);
    });
  };
}

function distinctInteriorHeights(frames, resting) {
  // Repeating a single intermediate layout is not evidence of smooth motion.
  const values = frames
    .filter(frame => frame.height > resting + 1 && frame.height < 329)
    .map(frame => Math.round(frame.height * 100) / 100);
  return [...new Set(values)];
}

(async () => {
  const root = path.resolve(__dirname, '..');
  const dist = path.join(root, 'dist');
  const negative = process.argv.includes('--expect-regression');
  const mode = negative ? 'negative-control' : 'fixed';
  const out = path.join(root, 'artifacts/verification/shell-motion', mode);
  fs.mkdirSync(out, {recursive: true});

  const server = serveBuild(dist);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({channel: 'msedge', headless: true});
  const errors = [];
  const cases = [];
  const variants = [
    {performance: 'balanced', profile: 'balanced', reduced: false},
    {performance: 'saver', profile: 'saver', reduced: false},
    {performance: 'auto', profile: 'saver', reduced: false},
    {performance: 'balanced', profile: 'balanced', reduced: true},
    {performance: 'saver', profile: 'saver', reduced: true},
  ];

  try {
    for (const {performance, profile, reduced} of variants) {
      for (const avoiding of [false, true]) {
        const label = `${performance}-${profile}-${reduced ? 'reduced' : 'motion'}-${avoiding ? 'chrome-strip' : 'clock'}`;
        const page = await browser.newPage({
          viewport: {width: 1100, height: 760},
          deviceScaleFactor: 1,
          reducedMotion: reduced ? 'reduce' : 'no-preference',
        });
        page.on('pageerror', error => errors.push({label, error: error.message}));

        try {
          const state = new StateStore(path.join(out, 'unused')).data;
          state.settings = {...state.settings, performance, theme: 'none', keepOpen: false, sensory: false, notchThickness: 32};
          state.performanceProfile = profile;
          state.media = null;
          state.notification = null;
          state.morph = null;
          state.flow = null;
          state.privacy = {camera: false, microphone: false};
          await page.addInitScript(installFixture, state);
          await page.goto(`http://127.0.0.1:${server.address().port}/`);
          await page.getByRole('button', {name: 'Open Notch', exact: true}).waitFor();
          await page.mouse.move(20, 700);
          await page.evaluate(value => window.__ui({type: 'avoidance', value}), avoiding);
          await page.waitForTimeout(360);

          const resting = avoiding ? 4 : 32;
          const restingBounds = await page.locator('.island').boundingBox();
          assert.ok(Math.abs(restingBounds.height - resting) < .5, label + ' starts at the correct compact height');

          // Start measuring before the real click so an instantaneous jump cannot
          // be mistaken for a transition whose early frames were simply missed.
          await page.evaluate(() => window.__startFrames(850));
          await page.getByRole('button', {name: 'Open Notch', exact: true}).click();
          const opened = await page.evaluate(() => window.__framesReady);
          await page.getByRole('tab', {name: 'Home', exact: true}).waitFor();
          const expandedBounds = await page.locator('.island').boundingBox();
          assert.ok(Math.abs(expandedBounds.height - 330) < .5, label + ' reaches the full Home height');

          // Exercise the ordinary pointer-leave timer, not forceCollapse or a
          // direct React state mutation. Its normal 220ms dwell is included.
          await page.evaluate(() => window.__startFrames(1100));
          await page.mouse.move(20, 700);
          const closed = await page.evaluate(() => window.__framesReady);
          await page.getByRole('button', {name: 'Open Notch', exact: true}).waitFor();
          const finalBounds = await page.locator('.island').boundingBox();
          assert.ok(Math.abs(finalBounds.height - resting) < .5, label + ' closes to its correct compact height');

          if (!negative) {
            // As soon as the open controls start fading away, their former
            // positions belong to the window behind the notch.
            assert.ok(closed.every(f => !f.exiting || f.inert), label + ' never leaves a live button on the departing panel');
            assert.ok(closed.every(f => f.closedHit === undefined || f.closedHit <= resting + 1), label + ' immediately releases the lower edge');
            assert.equal(await page.locator('.panel-layer').count(), 0, label + ' unmounts the outgoing panel');
            if (reduced) assert.ok(!closed.some(f => f.exiting), label + ' skips the exit layer entirely');
            if (!reduced && profile === 'balanced' && !avoiding) {
              // Record an interruption before a normal exit finishes. A second
              // expansion should reuse the panel without a stale inert state.
              const interrupted = await page.evaluate(async () => {
                const next = () => new Promise(r => requestAnimationFrame(r));
                window.__ui({type:'expand'});
                for(let i=0;i<5;i++) await next();
                window.__ui({type:'forceCollapse'});
                await next();
                const outgoing = document.querySelector('.panel-layer');
                const observed = !!outgoing?.inert && Number(getComputedStyle(outgoing).opacity) > 0 &&
                  Math.abs(outgoing.getBoundingClientRect().top - document.querySelector('.island').getBoundingClientRect().top) < 2;
                window.__ui({type:'expand'});
                return observed;
              });
              assert.ok(interrupted || closed.some(f => f.painted), 'Home remains painted on the first close frame');
              await page.waitForTimeout(630);
              await page.getByRole('tab',{name:'Home',exact:true}).waitFor();
              const restored = await page.locator('.panel-layer').evaluateAll(items => items.map(el =>
                !el.inert && !el.hasAttribute('aria-hidden') && getComputedStyle(el).opacity === '1'));
              assert.deepEqual(restored,[true],label + ' rapid reopen restores one operable panel');
              // Non-fading surfaces must be gone in the same commit that
              // shows the compact target, even without a subsequent update.
              for (const value of ['notifications', 'darch']) {
                await page.evaluate(value => window.__ui({type:'selectTab',value}), value);
                await page.locator('.panel-layer:not(.panel-fade)').waitFor();
                await page.evaluate(() => window.__ui({type:'forceCollapse'}));
                await page.locator('.island.is-closed').waitFor();
                assert.equal(await page.locator('.panel-layer').count(), 0, value + ' releases the header immediately');
              }
            }
          }
          const openHeights = distinctInteriorHeights(opened, resting);
          const closeHeights = distinctInteriorHeights(closed, resting);
          cases.push({
            label, performance, profile, reduced, avoiding, resting,
            openIntermediate: openHeights.length,
            closeIntermediate: closeHeights.length,
            openHeights, closeHeights, opened, closed,
          });
          if (performance === 'saver' && !reduced) {
            await page.screenshot({path: path.join(out, label + '-closed.png')});
          }
        } finally {
          await page.close();
        }
      }
    }

    // Collect every result before asserting so both opening and closing regressions
    // remain visible alongside balanced and reduced-motion control cases.
    const issues = [];
    for (const entry of cases) {
      const expectAnimated = !entry.reduced && !(negative && entry.profile === 'saver');
      for (const direction of ['open', 'close']) {
        const count = entry[direction + 'Intermediate'];
        if (expectAnimated ? count < 3 : count !== 0) {
          issues.push(`${entry.label} ${direction}: ${count} distinct interior heights (expected ${expectAnimated ? 'at least 3' : 'zero'})`);
        }
      }
    }
    const result = {
      at: new Date().toISOString(),
      evidence: 'Isolated built renderer; clicked Open Notch and moved the pointer outside. Chrome path uses its normal avoidance event; no installed profile or OS changes.',
      mode,
      assets: fs.readFileSync(path.join(dist, 'index.html'), 'utf8').match(/assets\/[^" ]+/g),
      cases, issues, errors,
    };
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(result, null, 2));
    assert.deepEqual(errors, []);
    assert.deepEqual(issues, []);
    console.log(JSON.stringify({
      mode, transitions: cases.length * 2,
      cases: cases.map(({label, openIntermediate, closeIntermediate}) => ({label, openIntermediate, closeIntermediate})),
      errors,
    }));
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
