'use strict';
const fs = require('node:fs');
const path = require('node:path');

const {providerOf,validProvider,verificationCode}=require('./notification-actions.cjs');
const MAX_ITEMS = 100;
const RETENTION = 7 * 24 * 60 * 60 * 1000;
const empty = () => ({items: [], unread: 0});
const clean = (text, limit) => String(text || '').replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, limit);
const phoneApps = new Map(Object.entries({
  'com.anthropic.aibo': 'Claude Duet', 'claude duet': 'Claude Duet',
  'com.google.android.apps.messaging': 'Messages', 'com.samsung.android.messaging': 'Messages',
  'google messages': 'Messages', 'samsung messages': 'Messages', 'messages': 'Messages',
  'com.whatsapp': 'WhatsApp', 'whatsapp': 'WhatsApp', 'com.whatsapp.w4b': 'WhatsApp Business', 'whatsapp business': 'WhatsApp Business',
  'com.google.android.gm': 'Gmail', 'gmail': 'Gmail', 'com.microsoft.office.outlook': 'Outlook', 'outlook': 'Outlook'
}));

function sourceOf(item) {
  const app = clean(item.app, 60) || 'Windows';
  const phoneLink = /^Microsoft\.YourPhone_8wekyb3d8bbwe$/i.test(item.packageFamily || '');
  const attribution = clean(item.attribution, 120);
  const reported = phoneLink ? phoneApps.get(attribution.toLowerCase()) || phoneApps.get(app.toLowerCase()) : null;
  if (/^Claude Duet$/i.test(app) || reported === 'Claude Duet') {
    return {app: 'Claude Duet', source: 'claude-duet'};
  }
  return {app: reported || app, source: phoneLink ? 'phone-link' : 'windows'};
}

function retained(item, now) {
  if (!item || typeof item.id !== 'string' || !/^\d{1,10}:\d{1,15}$/.test(item.id) ||
      !Number.isSafeInteger(item.createdAt) || item.createdAt <= now - RETENTION || item.createdAt > now + 2000) return null;
  let title = clean(item.title, 180), body = clean(item.body, 240);
  // Copyable codes belong to the ephemeral toast. Never retain a recognized challenge,
  // even when its code is alphanumeric, separated by punctuation, or contained in a URL.
  const text = title+' '+body;
  if (verificationCode(title, body) || /\b(?:otp|2fa|mfa|one[\s-]*time|passcode|authenticator|verification|security code|login code|sign[ -]?in code|confirmation code|authentication code|pin code)\b/i.test(text) ||
      /\bcode\b.{0,45}\d|\d.{0,45}\bcode\b/i.test(text) ||
      /^\s*\d(?:[ -]?\d){3,7}\s*$/.test(title) || /^\s*\d(?:[ -]?\d){3,7}\s*$/.test(body)) {
    title = 'Verification code'; body = '';
  } else {
    // A numeric challenge may arrive with no recognizable language or label.
    const mask = value => value.replace(/(?<![\p{L}\p{N}])\d(?:[ -]?\d){5,7}(?![\p{L}\p{N}])/gu, '••••••');
    title = mask(title); body = mask(body);
  }
  const provider = providerOf(item);
  return {id: item.id, ...sourceOf(item), ...(provider ? {provider} : {}), title, body, createdAt: item.createdAt, read: false};
}

class NotificationInbox {
  constructor({directory, protection, onUpdate, onError = () => {}, now = Date.now}) {
    this.file = path.join(directory, 'notification-inbox.bin');
    this.protection = protection;
    this.onUpdate = onUpdate;
    this.onError = onError;
    this.now = now;
    this.items = [];
    this.visible = false;
    this.loaded = false;
    this.synced = false;
  }
  publish() {
    this.onUpdate(this.visible && this.synced ? {items: this.items, unread: this.items.filter(row => !row.read).length} : empty());
  }
  access(preference, access) {
    if (!preference || access?.status === 'denied') {
      this.clear();
      return;
    }
    const allowed = access?.enabled === true && access.status === 'allowed' && access.previewAllowed === true;
    if (allowed === this.visible) return;
    this.visible = allowed;
    this.synced = false;
    if (allowed && !this.loaded) this.restore();
    this.publish();
  }
  clear() {
    this.items = [];
    this.loaded = false;
    this.visible = false;
    this.synced = false;
    try {
      fs.rmSync(this.file, {force: true});
      fs.rmSync(this.file+'.tmp', {force: true});
    } catch { this.onError('Could not clear saved notification history.'); }
    this.publish();
  }
  restore() {
    this.loaded = true;
    if (!fs.existsSync(this.file) || !this.protection.isEncryptionAvailable()) return;
    try {
      if (fs.statSync(this.file).size > 1024 * 1024) throw Error();
      const {items} = JSON.parse(this.protection.decryptString(fs.readFileSync(this.file)));
      if (!Array.isArray(items)) throw Error();
      const seen = new Set();
      this.items = items.flatMap(item => {
        const row = retained(item, this.now());
        if (!row || seen.has(row.id)) return [];
        seen.add(row.id);
        const source = ['phone-link', 'claude-duet'].includes(item.source) ? item.source : 'windows';
        return [{...row, ...(validProvider(item.provider) ? {provider:item.provider} : {}), source, read: item.read === true}];
      }).sort((a,b) => b.createdAt-a.createdAt).slice(0, MAX_ITEMS);
      if (this.items.length !== items.length) this.persist();
    } catch { this.onError('Saved notification history could not be opened.'); }
  }
  persist() {
    try {
      if (!this.protection.isEncryptionAvailable()) throw Error();
      const bytes = this.protection.encryptString(JSON.stringify({version: 1, items: this.items}));
      fs.writeFileSync(this.file+'.tmp', bytes, {mode: 0o600});
      fs.renameSync(this.file+'.tmp', this.file);
    } catch { this.onError('Windows could not save encrypted notification history.'); }
  }
  // The native service sends full, successful identity inventories with content only for new rows.
  // Permission errors, disconnection, a locked desktop and missing samples are never read receipts.
  sync(snapshot) {
    if (!this.visible || !Array.isArray(snapshot?.activeIds) || !Array.isArray(snapshot.items)) return;
    const first = !this.synced;
    this.synced = true;
    const active = new Set(snapshot.activeIds), now = this.now();
    const rows = new Map();
    for (const item of this.items) {
      if (item.createdAt > now - RETENTION) rows.set(item.id, active.has(item.id) || item.read ? item : {...item, read: true});
    }
    for (const item of snapshot.items) {
      const row = retained(item, now);
      if (row && active.has(row.id)) rows.set(row.id, {...row, read: rows.get(row.id)?.read === true});
    }
    const items = [...rows.values()].sort((a,b) => b.createdAt-a.createdAt || b.id.localeCompare(a.id)).slice(0, MAX_ITEMS);
    if (JSON.stringify(this.items) === JSON.stringify(items)) {
      if (first) this.publish();
      return;
    }
    this.items = items;
    this.persist();
    this.publish();
  }
  read(id) {
    if (!this.visible || !this.synced) throw Error('Notification access is paused.');
    if (id !== undefined && !this.items.some(row => row.id === id)) throw Error('That notification is no longer in your inbox.');
    let changed = false;
    this.items = this.items.map(row => {
      if (row.read || (id !== undefined && row.id !== id)) return row;
      changed = true;
      return {...row, read: true};
    });
    if (changed) {this.persist();this.publish();}
  }
}

module.exports = {NotificationInbox, sourceOf};
