'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript'), vm = require('node:vm');
const box = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(require.resolve('../src/mirror-geometry.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, box);
const g = box.exports;
// Objects from the vm realm have a different Object prototype; compare plain copies.
const plain = value => JSON.parse(JSON.stringify(value));
const portrait = { width: 736, height: 1600 }, landscape = { width: 1600, height: 736 };
const live = video => ({ phase: 'live', video });
// Root's notch caps (src/ui.tsx): top 408, side 520, and never taller than the display allows.
const caps = { top: { side: false, maxHeight: 408 }, side: { side: true, maxHeight: 520 } };
const near = (a, b, tolerance, message) => assert.ok(Math.abs(a - b) <= tolerance, `${message}: ${a} vs ${b}`);
const frameAspectMatches = (fit, video) => {
  // The frame is the video plus a fixed pad; the video itself keeps the phone's aspect within one pixel of rounding.
  assert.equal(fit.frame.width - fit.video.width, 2 * g.FRAME_PAD); assert.equal(fit.frame.height - fit.video.height, 2 * g.FRAME_PAD);
  near(fit.video.height * video.width / video.height, fit.video.width, 1, 'video aspect');
};

test('video aspect accepts only plausible sizes; the portrait default applies until the first frame', () => {
  assert.equal(g.videoAspect(portrait), 736 / 1600);
  for (const bad of [null, undefined, { width: 0, height: 100 }, { width: 10, height: 100 }, { width: 2000, height: 100 }, { width: NaN, height: 100 }]) assert.equal(g.videoAspect(bad), null);
  assert.equal(g.mirrorAspect(live(landscape)), 1600 / 736);
  assert.equal(g.mirrorAspect({ phase: 'starting', video: null }), g.DEFAULT_ASPECT);
  assert.equal(g.mirrorAspect({ phase: 'devices', video: landscape }), g.DEFAULT_ASPECT, 'a stale size outside a session is ignored');
  assert.equal(g.mirrorAspect(null), g.DEFAULT_ASPECT);
});

test('fitAspect returns whole pixels inside the box at the requested aspect', () => {
  for (const [aspect, w, h] of [[0.46, 400, 400], [2.17, 400, 400], [1, 10, 900], [0.4615, 237.4, 515.9]]) {
    const s = g.fitAspect(aspect, w, h);
    assert.ok(Number.isInteger(s.width) && Number.isInteger(s.height)); assert.ok(s.width <= w && s.height <= h);
    near(s.width / aspect, s.height, 1, 'fit aspect');
    assert.ok(s.width >= Math.floor(w) - 1 || s.height >= Math.floor(h) - 1, 'touches one side');
  }
  assert.deepEqual(plain(g.fitAspect(0, 100, 100)), { width: 0, height: 0 }); assert.deepEqual(plain(g.fitAspect(1, 0, 100)), { width: 0, height: 0 });
});

test('an upright phone sits beside a narrow rail in wide spaces; landscape video takes the full width above the toolbar', () => {
  const wide = g.mirrorFit({ width: 448, height: 333 }, g.videoAspect(portrait));
  assert.equal(wide.mode, 'beside'); frameAspectMatches(wide, portrait);
  assert.ok(wide.rail >= g.RAIL && wide.rail <= g.RAIL_MAX); assert.ok(wide.rail + g.GAP + wide.frame.width <= 448);
  near(wide.frame.height, 333, 1, 'frame fills the height');

  const flat = g.mirrorFit({ width: 599, height: 333 }, g.videoAspect(landscape));
  assert.equal(flat.mode, 'below'); frameAspectMatches(flat, landscape);
  assert.equal(flat.frame.width, 599); assert.ok(flat.frame.height + g.GAP + g.BAR <= 333);

  const tall = g.mirrorFit({ width: 380, height: 600 }, g.videoAspect(portrait));
  assert.equal(tall.mode, 'below', 'a tall widget keeps the toolbar under the phone'); frameAspectMatches(tall, portrait);

  // The mode never depends on the measured toolbar, only the frame size does.
  const wrapped = g.mirrorFit({ width: 599, height: 333 }, g.videoAspect(landscape), 72);
  assert.equal(wrapped.mode, 'below'); assert.ok(wrapped.frame.height + g.GAP + 72 <= 333); frameAspectMatches(wrapped, landscape);
});

test('notch size wraps the live video for both orientations within the shell caps and agrees with the panel layout', () => {
  for (const [where, cap] of Object.entries(caps)) {
    const chrome = g.CHROME[where];
    for (const video of [portrait, landscape, { width: 1600, height: 1600 }, { width: 720, height: 1600 }]) {
      const size = g.mirrorNotchSize(live(video), cap);
      assert.ok(size.height <= cap.maxHeight, `${where} height cap`);
      if (where === 'side') assert.equal(size.width, g.SIDE_WIDTH);
      else assert.ok(size.width >= g.TOP_MIN_WIDTH && size.width <= g.TOP_MAX_WIDTH, `top width ${size.width}`);
      const panel = { width: size.width - chrome.x, height: size.height - chrome.y };
      const fit = g.mirrorFit(panel, g.videoAspect(video));
      frameAspectMatches(fit, video);
      // No more than a few pixels of the panel are left over around the frame along its limiting side.
      const used = fit.mode === 'beside' ? { w: fit.rail + g.GAP + fit.frame.width, h: fit.frame.height } : { w: fit.frame.width, h: fit.frame.height + g.GAP + g.BAR };
      assert.ok(used.w <= panel.width + 0.5 && used.h <= panel.height + 0.5, `${where} ${video.width}x${video.height} overflows`);
      assert.ok(panel.height - used.h <= 3 || panel.width - used.w <= 3 || size.width === g.TOP_MIN_WIDTH, `${where} ${video.width}x${video.height} leaves empty space`);
    }
  }
  const topPortrait = g.mirrorNotchSize(live(portrait), caps.top), topLandscape = g.mirrorNotchSize(live(landscape), caps.top);
  assert.equal(g.mirrorFit({ width: topPortrait.width - 32, height: topPortrait.height - 75 }, g.videoAspect(portrait)).mode, 'beside');
  assert.equal(g.mirrorFit({ width: topLandscape.width - 32, height: topLandscape.height - 75 }, g.videoAspect(landscape)).mode, 'below');
  assert.ok(topLandscape.width > topPortrait.width, 'landscape video widens the island');
});

test('ready and ended sizes wrap one phone while preserving the full shell header width', () => {
  for (const phase of ['idle', 'ready']) {
    const mirror={phase,devices:[{status:'device'}],video:landscape};
    assert.deepEqual(plain(g.mirrorNotchSize(mirror, { side: false })), plain(g.SETUP.top));
    assert.deepEqual(plain(g.mirrorNotchSize(mirror, { side: true })), plain(g.SETUP.side));
    assert.ok(g.SETUP.top.width>=600,'room for the existing tabs and shell actions');
  }
  assert.deepEqual(plain(g.mirrorNotchSize(null, { side: false, maxHeight: 300, maxWidth: 500 })), { width: 500, height: 127 });
  // Starting without a first frame uses the upright default, so the island does not jump for the common case.
  const starting = g.mirrorNotchSize({ phase: 'starting', video: null }, caps.top);
  assert.deepEqual(plain(starting), plain(g.mirrorNotchSize(live({ width: 1080, height: 2340 }), caps.top)));
});

test('multi-phone catalogues grow to three rows then keep a bounded scroll viewport',()=>{
 const size=n=>g.mirrorNotchSize({phase:'ready',devices:Array.from({length:n},()=>({status:'device'}))},caps.top);
 assert.equal(size(2).height-size(1).height,66);assert.equal(size(3).height-size(2).height,66);
 assert.deepEqual(plain(size(30)),plain(size(3)));
 const chooser=g.mirrorNotchSize({phase:'ready',wireless:{phase:'choosing',choices:[{},{}]}},caps.top);
 assert.deepEqual(plain(chooser),plain(size(2)));
});

test('an empty catalogue and initial check do not reserve space for nonexistent phone rows',()=>{
 const empty={phase:'ready',devices:[]};
 assert.equal(g.mirrorNotchSize(empty,caps.top).height,75+104);
 assert.equal(g.mirrorNotchSize(empty,caps.side).height,102+124);
 for(const phase of ['checking','idle']){
  assert.equal(g.mirrorNotchSize({phase,devices:[]},caps.top).height,75+52);
  assert.ok(g.mirrorNotchSize({phase,devices:[],error:'Phone check failed. Retry.'},caps.top).height>75+52,'a visible error has its own space');
 }
});

test('connection progress stays compact; setup and failure receive space with display caps enforced',()=>{
 const ready={phase:'ready',devices:[{status:'device'}]};
 for(const phase of ['discovering','connecting'])assert.equal(g.mirrorNotchSize({...ready,wireless:{phase}},caps.top).height,g.SETUP.top.height);
 assert.deepEqual(plain(g.mirrorNotchSize(ready,{side:false,setupOpen:true})),plain(g.WIRELESS_SETUP.top));
 assert.deepEqual(plain(g.mirrorNotchSize(ready,{side:true,setupOpen:true})),plain(g.WIRELESS_SETUP.side));
 for(const phase of ['missing','installing','error']){
  const result=g.mirrorNotchSize({phase,error:'A bounded actionable message '.repeat(20)},caps.top);
  assert.ok(result.height>g.SETUP.top.height&&result.height<=caps.top.maxHeight);
 }
 const clipped=g.mirrorNotchSize(ready,{side:true,setupOpen:true,maxHeight:300});assert.equal(clipped.height,300);
 assert.deepEqual(plain(g.mirrorNotchSize(live(portrait),{...caps.top,setupOpen:true})),plain(g.mirrorNotchSize(live(portrait),caps.top)),'a stale setup flag cannot shrink live video');
});

test('detached setup wraps content without taking over the video sizing policy',()=>{
 const ready={phase:'ready',devices:[{status:'device'}]};
 assert.deepEqual(plain(g.mirrorSetupWidgetSize(ready,{width:400})),{width:400,height:220});
 assert.deepEqual(plain(g.mirrorSetupWidgetSize(ready,{width:400,setupOpen:true})),{width:400,height:478});
 assert.deepEqual(plain(g.mirrorSetupWidgetSize(ready,{width:600,setupOpen:true})),{width:600,height:335});
 const many=g.mirrorSetupWidgetSize({...ready,devices:Array.from({length:20},()=>({status:'device'}))},{width:400});
 assert.equal(many.height,302);assert.equal(many.width,400);
});

test('a short display shrinks the live island instead of overflowing it', () => {
  const size = g.mirrorNotchSize(live(portrait), { side: true, maxHeight: 300 });
  assert.ok(size.height <= 300);
  const fit = g.mirrorFit({ width: size.width - 32, height: size.height - 102 }, g.videoAspect(portrait));
  assert.ok(fit.video.height > 100); frameAspectMatches(fit, portrait);
});

test('widget size wraps the current fit, and keeps the long side across a rotation', () => {
  const window = { width: 400, height: 640 }, panel = { width: 380, height: 580 };
  const aspect = g.videoAspect(portrait), fit = g.mirrorFit(panel, aspect);
  const wrapped = g.mirrorWidgetSize(aspect, window, panel);
  assert.ok(wrapped.width <= window.width && wrapped.height <= window.height + 1, 'first fit only shrinks');
  near(wrapped.height, fit.video.height + 10 + g.GAP + g.BAR + 60, 1, 'height wraps video and toolbar');

  const long = Math.max(fit.video.width, fit.video.height);
  const rotated = g.mirrorWidgetSize(g.videoAspect(landscape), window, panel, long);
  near(rotated.width - 20, long + 10, 1, 'landscape keeps the long side as width');
  assert.ok(rotated.height < rotated.width);
  const back = g.mirrorWidgetSize(aspect, rotated, { width: rotated.width - 20, height: rotated.height - 60 }, long);
  near(back.height - 60 - g.GAP - g.BAR - 10, long, 1, 'rotating back restores the same phone height');
});
