'use strict';

const hidden = Object.freeze({x:0,y:0,width:0,height:0,visible:false});

class MirrorHost {
  constructor(mirror, onLeave = () => {}) {
    this.mirror = mirror;
    this.onLeave = onLeave;
    this.owner = null;
    this.views = new WeakMap();
  }

  view(window) {
    let view = this.views.get(window);
    if (view) return view;
    view = {present:false, bounds:null};
    this.views.set(window, view);
    const release = () => {
      view.present = false;
      view.bounds = null;
      this.onLeave(window);
      if (this.owner === window) this.stop();
    };
    window.once('closed', release);
    window.webContents.on('render-process-gone', release);
    window.webContents.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => {
      if (mainFrame && !inPlace) release();
    });
    window.on('minimize', () => {
      if (this.owner === window) this.mirror.setBounds(hidden);
    });
    window.on('restore', () => this.apply(window));
    return view;
  }

  present(window, value) {
    const view = this.view(window);
    view.present = value;
    if (value) this.apply(window);
    if (!value) {
      view.bounds = null;
      this.onLeave(window);
      if (window === this.owner) return this.stop();
    }
  }

  viewport(window, rect) {
    const view = this.view(window);
    const {x,y,width,height} = rect;
    const size = window.getContentBounds();
    const zoom = window.webContents.getZoomFactor?.() || 1;
    const inside = [x,y,width,height].every(Number.isFinite) &&
      x >= -1 && y >= -1 && width > 1 && height > 1 &&
      (x + width) * zoom <= size.width + 1 && (y + height) * zoom <= size.height + 1;
    view.bounds = rect.visible !== false && inside ? {x,y,width,height,visible:true} : null;
    this.apply(window);
  }

  apply(window) {
    if (window !== this.owner || window.isDestroyed()) return;
    const view = this.view(window);
    this.mirror.setBounds(view.present && !window.isMinimized() && view.bounds || hidden);
  }

  async start(window, id) {
    if (!this.view(window).present) throw new Error('Open Phone mirror before starting.');
    if (this.owner && this.owner !== window) throw new Error('Phone mirror is already open in another window.');
    this.owner = window;
    try {
      const result = await this.mirror.start({id,host:window});
      if (this.owner) this.apply(this.owner);
      return result;
    } catch (error) {
      if (this.owner === window) this.owner = null;
      throw error;
    }
  }

  move(window) {
    if (!this.owner || this.owner === window) return;
    this.mirror.setBounds(hidden);
    this.mirror.attach(window);
    this.owner = window;
    this.apply(window);
  }

  stop() {
    this.owner = null;
    return this.mirror.stop();
  }
}

module.exports = {MirrorHost};
