'use strict';
const fs = require('node:fs');
const path = require('node:path');

const WIDGET_PROFILES = {
  now: {size: [380, 340], min: [320, 280], title: 'Now'},
  media: {size: [380, 290], min: [320, 250], title: 'Music'},
  focus: {size: [360, 330], min: [320, 280], title: 'Focus'},
  checklist: {size: [360, 360], min: [300, 240], title: 'Tasks'},
  lyrics: {size: [400, 430], min: [300, 260], title: 'Lyrics'},
  stats: {size: [390, 370], min: [340, 280], title: 'System'},
  network: {size: [320, 220], min: [280, 190], title: 'Network'},
  agents: {size: [440, 440], min: [360, 300], title: 'Work'},
  teleprompter: {size: [480, 330], min: [360, 260], title: 'Teleprompter'},
  mirror: {size: [400, 640], min: [320, 220], title: 'Phone mirror'},
};
const VIEWS = Object.keys(WIDGET_PROFILES);
const sameBounds = (a, b) => a && b && ['x', 'y', 'width', 'height'].every(key => a[key] === b[key]);
const mirrorLiveSize = value => value && ['width','height'].every(key => Number.isFinite(value[key]) && value[key] >= 100 && value[key] <= 10000) ? {width:value.width,height:value.height} : null;
function minimum(view, area) {
  const [width, height] = (WIDGET_PROFILES[view] || WIDGET_PROFILES.now).min;
  return [Math.min(area.width, width), Math.min(area.height, height)];
}
function safeBounds(saved, area, view) {
  const profile = WIDGET_PROFILES[view] || WIDGET_PROFILES.now;
  const [minWidth, minHeight] = minimum(view, area);
  const width = Math.round(Math.min(area.width, Math.max(minWidth, Number(saved?.width) || profile.size[0])));
  const height = Math.round(Math.min(area.height, Math.max(minHeight, Number(saved?.height) || profile.size[1])));
  return {width, height,
    x: Math.round(Math.max(area.x, Math.min(area.x + area.width - width, Number.isFinite(saved?.x) ? saved.x : area.x + area.width - width - 24))),
    y: Math.round(Math.max(area.y, Math.min(area.y + area.height - height, Number.isFinite(saved?.y) ? saved.y : area.y + 80))),
  };
}
class Widgets {
  constructor({directory, options, secure, route, settings, onDock, diagnostic = () => {}, electron = require('electron')}) {
    Object.assign(this, {options, secure, route, settings, onDock, diagnostic, BrowserWindow: electron.BrowserWindow, screen: electron.screen});
    this.file = path.join(directory, 'widgets.json'); this.saved = {}; this.live = new Set(); this.jobs = new Map();
    try {
      const read = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const view of VIEWS) if (read[view] && ['x', 'y', 'width', 'height'].every(key => Number.isFinite(read[view][key]))) this.saved[view] = read[view];
    } catch {}
  }
  windows() {return [...this.live].filter(window => !window.isDestroyed());}
  clearSave(window) {clearTimeout(this.jobs.get(window)); this.jobs.delete(window);}
  save(window) {
    this.clearSave(window); if (window.isDestroyed()) return;
    const bounds = window.getBounds();
    // A temporary smaller display must not replace the user's preferred size.
    const preferred = sameBounds(bounds, window.widgetProgrammatic) && this.saved[window.widgetView];
    this.saved[window.widgetView] = {...(preferred || bounds), pinned: window.isAlwaysOnTop(), userResized: !!window.widgetUserResized,
      ...(window.widgetView === 'mirror' ? {mirrorSetup:!!window.widgetMirrorSetup,mirrorLiveSize:mirrorLiveSize(window.widgetMirrorLiveSize)} : {})};
    fs.mkdirSync(path.dirname(this.file), {recursive: true});
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.saved)); fs.renameSync(this.file + '.tmp', this.file);
  }
  valid(view) {if (!VIEWS.includes(view)) throw new Error('Choose a supported widget'); return view;}
  protect(window) {window.setContentProtection(!!this.settings().hideFromCapture || window.widgetView === 'teleprompter' && !!this.settings().teleHideFromCapture);}
  applyBounds(window, preferred, area) {
    const bounds = safeBounds(preferred, area, window.widgetView); window.widgetProgrammatic = bounds;
    window.widgetApplying = true;
    try {window.setMinimumSize(...minimum(window.widgetView, area)); window.setBounds(bounds);}
    finally {window.widgetApplying = false;}
  }
  title(window) {window.setTitle(`Yuta — ${WIDGET_PROFILES[window.widgetView].title} widget`);}
  async open(view) {
    this.valid(view);
    const found = this.windows().find(window => window.widgetView === view);
    if (found) {found.show(); found.focus(); return found;}
    if (this.windows().length >= 6) throw new Error('Close a widget before opening another');
    const stored = this.saved[view], area = this.screen.getDisplayMatching(stored || this.screen.getPrimaryDisplay().workArea).workArea;
    const [minWidth, minHeight] = minimum(view, area), bounds = safeBounds(stored, area, view);
    const window = new this.BrowserWindow(this.options({...bounds, minWidth, minHeight, resizable: true, transparent: false, backgroundColor: '#101015', roundedCorners: true, skipTaskbar: false, alwaysOnTop: stored?.pinned !== false, title: 'Yuta widget'}));
    this.live.add(window); window.widgetView = view; window.widgetProgrammatic = bounds;
    window.widgetUserResized = stored ? stored.userResized !== false : false;
    if (view === 'mirror') {window.widgetMirrorSetup=!!stored?.mirrorSetup;window.widgetMirrorLiveSize=mirrorLiveSize(stored?.mirrorLiveSize);}
    this.secure(window); this.protect(window);
    const schedule = resized => {
      if (window.widgetApplying || sameBounds(window.getBounds(), window.widgetProgrammatic)) return;
      if (resized) window.widgetUserResized = true;
      window.widgetProgrammatic = null; this.clearSave(window);
      this.jobs.set(window, setTimeout(() => this.save(window), 180));
    };
    window.on('move', () => schedule(false)); window.on('resize', () => schedule(true));
    window.on('close', () => this.save(window));
    window.on('closed', () => {this.clearSave(window); this.live.delete(window);});
    try {await this.route(window, `#widget/${view}`);} catch (error) {if (!window.isDestroyed()) window.destroy(); throw error;}
    this.title(window); window.setAlwaysOnTop(stored?.pinned !== false, 'pop-up-menu'); window.showInactive(); window.focus();
    this.diagnostic('widget-shown', {id: window.id, view, bounds: window.getBounds(), visible: window.isVisible(), topmost: window.isAlwaysOnTop(), opacity: window.getOpacity(), handle: window.getNativeWindowHandle().toString('hex')});
    return window;
  }
  async command(name, args, sender) {
    if (name === 'widget.open') {await this.open(args.view); return;}
    const window = this.windows().find(candidate => candidate.webContents === sender);
    if (!window) throw new Error('This command belongs to a widget');
    if (name === 'widget.resize') {
      if (!Number.isFinite(args.width) || !Number.isFinite(args.height)) throw new Error('Invalid widget size');
      const current = window.getBounds(), area = this.screen.getDisplayMatching(current).workArea;
      if (args.automatic === true) {
        if (window.widgetUserResized) return {applied:false,userSized:true};
        let target={width:args.width,height:args.height};
        if (args.mirrorState !== undefined) {
          if (window.widgetView !== 'mirror' || !['setup','live'].includes(args.mirrorState)) throw new Error('Choose a supported phone sizing state');
          if (args.mirrorState === 'setup') {
            if (!window.widgetMirrorSetup) window.widgetMirrorLiveSize={width:current.width,height:current.height};
            window.widgetMirrorSetup=true;
          } else {
            if (!window.widgetMirrorSetup) return {applied:false};
            target=mirrorLiveSize(window.widgetMirrorLiveSize)||{width:WIDGET_PROFILES.mirror.size[0],height:WIDGET_PROFILES.mirror.size[1]};
            window.widgetMirrorSetup=false;
          }
        } else if (window.widgetView === 'mirror' && window.widgetMirrorSetup) return {applied:false,setupSized:true};
        const bounds = safeBounds({...current,...target},area,window.widgetView);
        if (window.widgetView === 'mirror' && !window.widgetMirrorSetup) window.widgetMirrorLiveSize={width:bounds.width,height:bounds.height};
        this.saved[window.widgetView] = {...bounds,pinned:window.isAlwaysOnTop(),userResized:false};
        this.applyBounds(window,bounds,area);this.save(window);return {applied:true,bounds};
      }
      window.widgetUserResized = true;window.widgetProgrammatic = null;
      window.setBounds(safeBounds({...current, width: args.width, height: args.height}, area, window.widgetView)); this.save(window); return {applied:true,bounds:window.getBounds()};
    }
    if (name === 'widget.close') {window.close(); return;}
    if (name === 'widget.pin') {window.setAlwaysOnTop(!window.isAlwaysOnTop(), 'pop-up-menu'); this.save(window); return window.isAlwaysOnTop();}
    if (name === 'widget.dock') {this.onDock(window.widgetView); window.close(); return;}
    if (name === 'widget.navigate') {
      const view = this.valid(args.view);
      if (window.widgetView === 'mirror' || view === 'mirror') throw new Error('Open Phone mirror from Tools');
      if (view === window.widgetView) return;
      const existing = this.windows().find(candidate => candidate !== window && candidate.widgetView === view);
      if (existing) {existing.show(); existing.focus(); return;}
      this.save(window); // Save the source before changing its identity or dimensions.
      const current = window.getBounds(), stored = this.saved[view], target = stored || {x: current.x, y: current.y};
      const area = this.screen.getDisplayMatching(stored || current).workArea;
      window.widgetView = view;window.widgetUserResized = stored ? stored.userResized !== false : false; this.applyBounds(window, target, area);
      if (stored) window.setAlwaysOnTop(stored.pinned !== false, 'pop-up-menu');
      this.protect(window); this.title(window);
      window.webContents.send('notch:ui', {type: 'widgetView', value: view}); this.save(window); return;
    }
    if (name === 'widget.state') return {pinned: window.isAlwaysOnTop(), view: window.widgetView};
    throw new Error('Unknown widget action');
  }
  configure() {for (const window of this.windows()) this.protect(window);}
  displaysChanged() {
    for (const window of this.windows()) {this.save(window);const current = window.getBounds(), area = this.screen.getDisplayMatching(current).workArea; this.applyBounds(window, this.saved[window.widgetView] || current, area);}
  }
  close() {for (const window of this.windows()) window.close();}
}
module.exports = {Widgets, safeBounds, WIDGET_PROFILES};
