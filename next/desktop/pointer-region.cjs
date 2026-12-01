'use strict';
const { triggerRect } = require('./placement.cjs');

const modes = new Set(['expanded', 'closed', 'preview', 'flattened']);
function finiteRect(rect) { return !!rect && ['x', 'y', 'width', 'height'].every(key => Number.isFinite(rect[key])) && rect.width >= 0 && rect.height >= 0; }
function intersect(rect, clip) {
  const x = Math.max(rect.x, clip.x), y = Math.max(rect.y, clip.y);
  return { x, y, width: Math.max(0, Math.min(rect.x + rect.width, clip.x + clip.width) - x), height: Math.max(0, Math.min(rect.y + rect.height, clip.y + clip.height) - y) };
}
function containsPoint(point, rect, padding = 0) {
  return finiteRect(rect) && rect.width > 0 && rect.height > 0 && point.x >= rect.x - padding && point.x < rect.x + rect.width + padding && point.y >= rect.y - padding && point.y < rect.y + rect.height + padding;
}
function pointerRegion({ bounds, windowBounds, display, settings, layout, avoiding = false, flowActive = false }) {
  const mode = modes.has(bounds?.mode) ? bounds.mode : bounds?.hoverOpen === true ? 'closed' : 'expanded';
  const collapsed = mode === 'closed' || mode === 'flattened';
  const flattened = !flowActive && (mode === 'flattened' || avoiding && collapsed);
  const edge = triggerRect(display, settings, layout, { windowBounds, bounds });
  const measured = finiteRect(bounds) ? intersect(intersect({ x: windowBounds.x + bounds.x, y: windowBounds.y + bounds.y, width: bounds.width, height: bounds.height }, windowBounds), display.bounds) : { x: 0, y: 0, width: 0, height: 0 };
  const rect = flattened ? edge : measured;
  // Expanded controls retain their small leave grace area. Closed, flattened
  // and transient previews never catch input outside their visible bounds.
  const padding = mode === 'expanded' && !flattened ? 4 : 0;
  const hoverOpen = bounds?.hoverOpen === true && collapsed && !flowActive;
  const key = [flattened ? 'flattened' : mode, rect.x, rect.y, rect.width, rect.height, hoverOpen].map(value => typeof value === 'number' ? Math.round(value * 10) / 10 : value).join('|');
  return { mode, flattened, rect, edge, padding, hoverOpen, key };
}
function pointerPresence(region, point, { hidden = false, hideUntilHover = false } = {}) {
  const within = containsPoint(point, region.rect, region.padding), atEdge = containsPoint(point, region.edge);
  return { within, atEdge, current: within && !hidden || !!hideUntilHover && atEdge };
}

module.exports = { finiteRect, containsPoint, pointerRegion, pointerPresence };
