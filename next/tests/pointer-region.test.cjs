'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { placement } = require('../desktop/placement.cjs');
const { pointerRegion, pointerPresence, containsPoint } = require('../desktop/pointer-region.cjs');
const { HoverIntent } = require('../desktop/hover-intent.cjs');
const displays = [{ id: 1, bounds: { x: 0, y: 0, width: 1365, height: 910 } }, { id: 2, bounds: { x: -1920, y: -200, width: 1920, height: 1080 } }, { id: 3, bounds: { x: 1365, y: 150, width: 800, height: 600 } }];
function fixture({ display = displays[0], scale = 1, position = 'top', shape = 'notch', mode = 'closed', avoiding = true, flowActive = false } = {}) {
  const settings = { scale, position, shape, edgeOffset: .65, hideUntilHover: false }, placed = placement(display, settings), width = 195 * scale;
  const bounds = { x: placed.layout.anchor - width / 2 - 14 * scale, y: shape === 'pill' ? 12 : 0, width: width + 28 * scale, height: 40 * scale, hoverOpen: mode === 'closed' || mode === 'flattened', mode, edgeRect: { x: placed.layout.anchor - width / 2, y: 0, width, height: 4 * scale } };
  return { display, settings, layout: placed.layout, windowBounds: placed.window, bounds, avoiding, flowActive };
}

test('flattened native target is exactly the scaled screen edge across monitors and top placements', () => {
  for (const display of displays) for (const scale of [.7, .9, 1, 1.3]) for (const position of ['top', 'top-left', 'top-right']) for (const shape of ['notch', 'pill', 'bar']) {
    const f = fixture({ display, scale, position, shape }), region = pointerRegion(f), middle = region.edge.x + region.edge.width / 2;
    assert.equal(region.flattened, true); assert.equal(region.padding, 0); assert.equal(region.rect.y, display.bounds.y);
    assert.equal(region.rect.height, 4 * scale); assert.equal(region.rect.width, 195 * scale);
    assert.equal(containsPoint({ x: middle, y: display.bounds.y }, region.rect), true);
    assert.equal(containsPoint({ x: middle, y: display.bounds.y + region.rect.height }, region.rect), false);
    assert.equal(containsPoint({ x: middle, y: display.bounds.y + 28 }, region.rect), false);
    assert.equal(containsPoint({ x: region.rect.x - .01, y: display.bounds.y }, region.rect), false);
    assert.equal(containsPoint({ x: region.rect.x + region.rect.width, y: display.bounds.y }, region.rect), false);
  }
});

test('new closed mode immediately rejects stale expanded geometry during collapse', () => {
  const f = fixture(); Object.assign(f.bounds, { x: 100, y: 0, width: 640, height: 330 });
  const region = pointerRegion(f), point = { x: f.windowBounds.x + 350, y: f.windowBounds.y + 40 };
  assert.equal(pointerPresence(region, point).current, false);
  assert.equal(pointerPresence(region, point, { hideUntilHover: true }).current, false);
  assert.equal(region.rect.width, f.bounds.edgeRect.width);
});

test('hidden-until-hover uses the same narrow target, never a separate 28px reveal zone', () => {
  const f = fixture(), region = pointerRegion(f), x = region.edge.x + region.edge.width / 2;
  for (const y of [8, 20, 28, 40, 70]) assert.equal(pointerPresence(region, { x, y }, { hidden: true, hideUntilHover: true }).current, false);
  assert.equal(pointerPresence(region, { x, y: 1 }, { hidden: true, hideUntilHover: true }).current, true);
  assert.equal(pointerPresence(region, { x, y: 1 }, { hidden: true, hideUntilHover: false }).current, false);
});

test('explicitly opened or hotkey-opened panels remain interactive under avoidance', () => {
  const f = fixture({ mode: 'expanded' }); Object.assign(f.bounds, { x: 100, y: 0, width: 640, height: 330 });
  const region = pointerRegion(f);
  assert.equal(region.flattened, false); assert.equal(region.hoverOpen, false);
  assert.equal(pointerPresence(region, { x: f.windowBounds.x + 300, y: 150 }).current, true);
  assert.equal(pointerPresence(region, { x: f.windowBounds.x + 300, y: 340 }).current, false);
});

test('normal closed notch has no invisible four-pixel padding', () => {
  const f = fixture({ avoiding: false }), region = pointerRegion(f);
  const x = region.rect.x + region.rect.width / 2;
  assert.equal(region.padding, 0); assert.equal(region.hoverOpen, true);
  assert.equal(pointerPresence(region, { x, y: 39 }).current, true);
  assert.equal(pointerPresence(region, { x, y: 40 }).current, false);
});

test('notifications and Flow use their visible bodies without allowing hover expansion', () => {
  for (const mode of ['preview', 'flattened']) {
    const f = fixture({ mode, flowActive: mode === 'flattened' }); f.bounds.height = 132;
    const region = pointerRegion(f), x = region.rect.x + region.rect.width / 2;
    assert.equal(region.flattened, false); assert.equal(region.hoverOpen, false);
    assert.equal(pointerPresence(region, { x, y: 90 }).current, true);
  }
});

test('manual flattening and hidden pill gaps cannot create a detached trigger below the top', () => {
  const f = fixture({ mode: 'flattened', shape: 'pill', avoiding: false }); f.bounds.y = 60; f.bounds.edgeRect.y = 60;
  const region = pointerRegion(f), x = region.rect.x + region.rect.width / 2;
  assert.equal(region.rect.y, f.display.bounds.y); assert.equal(pointerPresence(region, { x, y: 61 }).current, false);
});

test('side targets use reported vertical geometry and exact monitor edge', () => {
  for (const position of ['left', 'right']) {
    const f = fixture({ display: displays[1], position, mode: 'flattened' });
    f.bounds.edgeRect = { x: 0, y: 250, width: 8, height: 120 };
    const region = pointerRegion(f);
    assert.equal(region.rect.y, displays[1].bounds.y + 250); assert.equal(region.rect.height, 120); assert.equal(region.rect.width, 8);
    assert.equal(region.rect.x, position === 'left' ? -1920 : -8);
  }
});

test('missing post-position report does not leave an old visible hit target', () => {
  const f = fixture({ avoiding: false }); f.bounds = { x: 0, y: 0, width: 0, height: 0, hoverOpen: true, mode: 'closed' };
  assert.equal(pointerPresence(pointerRegion(f), { x: f.windowBounds.x + 350, y: 40 }).current, false);
});

test('deliberate hover resets when native geometry or mode changes, and normal leave rearms it', () => {
  const h = new HoverIntent(), f = fixture(), flat = pointerRegion(f), normal = pointerRegion({ ...f, avoiding: false });
  const step = (region, now, inside = true) => h.update({ inside, x: 1, y: 1, now, delay: 450, region: region.key });
  assert.equal(step(normal, 0), false); assert.equal(step(flat, 440), false); assert.equal(step(flat, 450), false);
  assert.equal(step(flat, 890), true); assert.equal(step(flat, 1000), false); assert.equal(step(flat, 1050, false), false);
  assert.equal(step(flat, 1100), false); assert.equal(step(flat, 1550), true);
});
