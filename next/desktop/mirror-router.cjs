'use strict';

const path = require('node:path');
const {MirrorTools} = require('./mirror-tools.cjs');
const {AndroidMirror} = require('./mirror.cjs');
const {MirrorHost} = require('./mirror-host.cjs');
const {isWirelessAddress} = require('./mirror-wireless.cjs');

const wirelessCommands = ['mirror.pair','mirror.connect','mirror.cancel','mirror.disconnect'];
const commands = ['mirror.open','mirror.quickOpen','mirror.quickSelect','mirror.present','mirror.viewport','mirror.scan','mirror.install','mirror.start','mirror.stop', ...wirelessCommands];

class MirrorRouter {
  constructor({directory, publish, getIsland, widgets, reveal, ui, captureRestriction = () => null,
    restoredEndpoint, restoredIdentity, smoothWifiVideo, rememberEndpoint = () => {}}) {
    Object.assign(this, {publish, getIsland, widgets, reveal, ui, captureRestriction, rememberEndpoint});
    this.lastWirelessAddress = isWirelessAddress(restoredEndpoint) ? restoredEndpoint : undefined;
    this.lastIdentity = restoredIdentity;
    this.tools = new MirrorTools({
      directory:path.join(directory,'mirror-tools'),
      onUpdate:({status,progress}) => {
        if (this.state?.phase !== 'installing') return;
        const percent = Math.round(progress*100)/100;
        if (this.state.tools?.status===status && this.state.tools.progress===percent) return;
        this.update({...this.state,tools:{status,progress:percent}});
      }
    });
    this.mirror = new AndroidMirror({tools:this.tools,smoothWifiVideo,restoredEndpoint:this.lastWirelessAddress,restoredIdentity,onUpdate:state => this.update(state)});
    this.host = new MirrorHost(this.mirror, window => {
      if (this.quick?.window === window) this.cancelQuick();
      else if (window === this.wirelessOwner) this.mirror.cancelWireless();
    });
    this.update({phase:'idle',devices:[],activeDevice:null,error:''});
  }

  update(state) {
    if (this.disposed) return;
    const connection = state.wireless;
    const identityChanged = connection && Object.hasOwn(connection,'identity') &&
      (['guid','serial','name'].some(key => connection.identity?.[key] !== this.lastIdentity?.[key]) ||
        ['mac','interfaceGuid','learnedAt'].some(key => connection.identity?.neighbor?.[key] !== this.lastIdentity?.neighbor?.[key]));
    if (connection?.phase === 'connected' && isWirelessAddress(connection.address) &&
        (connection.address !== this.lastWirelessAddress || identityChanged)) {
      this.lastWirelessAddress = connection.address;
      this.lastIdentity = connection.identity;
      this.rememberEndpoint(connection.address, connection.identity);
    }
    this.state = {...state,lastWirelessAddress:this.lastWirelessAddress};
    if (connection && Object.hasOwn(connection,'identity')) {
      const {identity, ...publicConnection} = connection;
      this.state.wireless = publicConnection;
    }
    this.publish(this.state);
  }

  cancelQuick() {
    const request = this.quick;
    if (!request) return;
    this.quick = null;
    clearTimeout(request.timer);
    this.mirror.cancelWireless();
    if (this.state.wireless?.phase === 'discovering')
      this.update({...this.state,wireless:{phase:'idle',address:null,error:''}});
  }

  requestQuick(window, address) {
    if (this.quick || this.wirelessOwner || this.installing || ['starting','live'].includes(this.state.phase)) return;
    const request = {window,address};
    this.quick = request;
    // A renderer that never presents its panel must not start mirroring on a later visit.
    request.timer = setTimeout(() => { if (this.quick === request) this.cancelQuick(); }, 6000);
    request.timer.unref?.();
    this.update({...this.state,error:'',wireless:{phase:'discovering',address:null,error:''}});
    if (this.host.views.get(window)?.present) return this.runQuick(request);
  }

  async runQuick(request) {
    if (request.running || this.quick !== request) return;
    clearTimeout(request.timer);
    request.running = true;
    const {window,address} = request;
    try {
      const restriction = this.captureRestriction(window);
      if (restriction) throw new Error(restriction);
      const result = await this.mirror.resolveWireless({address});
      if (this.quick !== request || !this.host.views.get(window)?.present) return;
      if (result.wireless?.phase !== 'connected') return;
      const reason = this.captureRestriction(window);
      if (reason) throw new Error(reason);
      await this.host.start(window,result.wireless.address);
    } catch (error) {
      if (this.quick === request)
        this.update({...this.state,wireless:{phase:'error',address:null,error:error.message}});
    } finally {
      if (this.quick === request) this.quick = null;
    }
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
      case 'mirror.quickOpen': {
        const pending = name === 'mirror.quickOpen' ? this.requestQuick(widget || source) : undefined;
        if (widget) { widget.show(); widget.focus(); }
        else { this.reveal(); this.ui('openMirror'); }
        return pending;
      }
      case 'mirror.present': {
        const present = args.value === true;
        const result = this.host.present(source,present);
        if (present && this.quick?.window === source) return this.runQuick(this.quick);
        return result;
      }
      case 'mirror.viewport': return this.host.viewport(source,args);
    }
    if (widget && widget !== source) throw new Error('Use the open phone widget.');
    if (name === 'mirror.quickSelect') {
      const {wireless} = this.state;
      if (!this.host.views.get(source)?.present || wireless?.phase !== 'choosing' ||
          !wireless.choices?.some(choice => choice.address === args.address))
        throw new Error('Choose a phone from the current list.');
      return this.requestQuick(source,args.address);
    }
    if (wirelessCommands.includes(name)) {
      if (!this.host.views.get(source)?.present) throw new Error('Open Phone mirror before setting up Wi-Fi.');
      if (name === 'mirror.cancel') {
        if (this.quick || this.state.wireless?.phase === 'choosing') {
          this.cancelQuick();
          this.mirror.cancelWireless();
          await this.mirror.listDevices();
        } else await this.mirror.cancelWireless();
        return;
      }
      if (this.quick) this.cancelQuick();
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
      case 'mirror.scan': if (!this.installing && !this.quick) await this.mirror.listDevices(); return;
      case 'mirror.start': {
        if (this.quick) this.cancelQuick();
        const reason = this.captureRestriction(source);
        if (reason) throw new Error(reason);
        await this.host.start(source,args.id);
        return;
      }
      case 'mirror.stop': this.cancelQuick(); await this.host.stop(); return;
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
    this.cancelQuick();
    this.tools.cancel();
    await Promise.allSettled([this.installing, this.mirror.dispose()]);
  }
}

module.exports = {MirrorRouter,commands};
