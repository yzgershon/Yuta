'use strict';

const path = require('node:path');
const {MirrorTools} = require('./mirror-tools.cjs');
const {AndroidMirror} = require('./mirror.cjs');
const {MirrorHost} = require('./mirror-host.cjs');
const {isWirelessAddress} = require('./mirror-wireless.cjs');

const wirelessCommands = ['mirror.pair','mirror.connect','mirror.cancel','mirror.disconnect'];
const commands = ['mirror.open','mirror.present','mirror.viewport','mirror.scan','mirror.install','mirror.start','mirror.stop', ...wirelessCommands];

class MirrorRouter {
  constructor({directory, publish, getIsland, widgets, reveal, ui, captureRestriction = () => null,
    restoredEndpoint, rememberEndpoint = () => {}}) {
    Object.assign(this, {publish, getIsland, widgets, reveal, ui, captureRestriction, rememberEndpoint});
    this.lastWirelessAddress = isWirelessAddress(restoredEndpoint) ? restoredEndpoint : undefined;
    this.tools = new MirrorTools({
      directory:path.join(directory,'mirror-tools'),
      onUpdate:({status,progress}) => {
        if (this.state?.phase !== 'installing') return;
        const percent = Math.round(progress*100)/100;
        if (this.state.tools?.status===status && this.state.tools.progress===percent) return;
        this.update({...this.state,tools:{status,progress:percent}});
      }
    });
    this.mirror = new AndroidMirror({tools:this.tools,restoredEndpoint:this.lastWirelessAddress,onUpdate:state => this.update(state)});
    this.host = new MirrorHost(this.mirror, window => {
      if (window === this.wirelessOwner) this.mirror.cancelWireless();
    });
    this.update({phase:'idle',devices:[],activeDevice:null,error:''});
  }

  update(state) {
    if (this.disposed) return;
    const connection = state.wireless;
    if (connection?.phase === 'connected' && isWirelessAddress(connection.address) && connection.address !== this.lastWirelessAddress) {
      this.lastWirelessAddress = connection.address;
      this.rememberEndpoint(connection.address);
    }
    this.state = {...state,lastWirelessAddress:this.lastWirelessAddress};
    this.publish(this.state);
  }

  install() {
    if (!this.installing) {
      this.update({...this.state,phase:'installing',error:''});
      this.installing = this.tools.ensure()
        .then(() => { if (!this.disposed) return this.mirror.listDevices(); })
        .catch(error => {
          this.update({...this.state,tools:undefined,phase:'missing',error:error.message});
          throw error;
        })
        .finally(() => { this.installing = null; });
    }
    return this.installing;
  }

  async command(name, args, source) {
    const widget = this.widgets.windows().find(w => w.widgetView === 'mirror');
    if (!source || (source !== this.getIsland() && source !== widget)) throw new Error('Open Phone mirror in Yuta.');
    switch (name) {
      case 'mirror.open':
        if (widget) { widget.show(); widget.focus(); }
        else { this.reveal(); this.ui('openMirror'); }
        return;
      case 'mirror.present': return this.host.present(source,args.value === true);
      case 'mirror.viewport': return this.host.viewport(source,args);
    }
    if (widget && widget !== source) throw new Error('Use the detached phone window.');
    if (wirelessCommands.includes(name)) {
      if (!this.host.views.get(source)?.present) throw new Error('Open Phone mirror before setting up Wi-Fi.');
      if (name === 'mirror.cancel') { await this.mirror.cancelWireless(); return; }
      if (this.wirelessOwner) throw new Error('Finish or cancel the current Wi-Fi step first.');
      this.wirelessOwner = source;
      try {
        let result;
        if (name === 'mirror.pair') result = await this.mirror.pairWireless({address:args.address,code:args.code});
        else if (name === 'mirror.connect') result = await this.mirror.connectWireless({address:args.address});
        else result = await this.mirror.disconnectWireless({address:args.address});
        const wireless = result.wireless;
        if (wireless.phase === 'error') throw new Error(wireless.error);
        const expected = {'mirror.pair':'paired','mirror.connect':'connected','mirror.disconnect':'disconnected'};
        if (wireless.phase !== expected[name]) throw new Error('Wi-Fi setup was canceled.');
      } finally {
        this.wirelessOwner = null;
      }
      return;
    }
    switch (name) {
      case 'mirror.install': await this.install(); return;
      case 'mirror.scan': if (!this.installing) await this.mirror.listDevices(); return;
      case 'mirror.start': {
        const reason = this.captureRestriction(source);
        if (reason) throw new Error(reason);
        await this.host.start(source,args.id);
        return;
      }
      case 'mirror.stop': await this.host.stop(); return;
      default: throw new Error('Unknown mirror action');
    }
  }

  async detach() {
    const window = await this.widgets.open('mirror');
    if (!window || window.isDestroyed()) return;
    this.host.move(window);
    this.ui('mirrorDetached');
  }

  dock() {
    this.host.move(this.getIsland());
    this.protect();
    this.reveal();
    this.ui('openMirror');
  }

  protect() {
    const owner = this.host.owner;
    if (!owner) return;
    const reason = this.captureRestriction(owner);
    if (!reason) return;
    // The separately owned video window cannot inherit Electron's display affinity.
    this.mirror.native?.hide();
    void this.host.stop().then(() => {
      if (!this.host.owner) this.update({...this.state,phase:'error',error:reason});
    });
  }

  async dispose() {
    this.disposed = true;
    this.tools.cancel();
    await Promise.allSettled([this.installing, this.mirror.dispose()]);
  }
}

module.exports = {MirrorRouter,commands};
