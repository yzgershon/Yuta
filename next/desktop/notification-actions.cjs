'use strict';

// Windows exposes the visual payload of another app's toast, but not its activation
// arguments or reply callback. No sender name, message text or reply goes into a URL.
const destinations = new Map([
  ['messages', 'https://messages.google.com/web/'],
  ['whatsapp', 'https://web.whatsapp.com/'],
  ['gmail', 'https://mail.google.com/mail/'],
  ['outlook', 'https://outlook.office.com/mail/']
]);
function providerOf(item) {
  const family = String(item.packageFamily || '').toLowerCase();
  if (family === 'microsoft.yourphone_8wekyb3d8bbwe') {
    switch (String(item.attribution || item.app || '').trim().toLowerCase()) {
      case 'com.google.android.apps.messaging': case 'google messages': case 'messages': return 'messages';
      case 'com.whatsapp': case 'whatsapp': return 'whatsapp';
      case 'com.google.android.gm': case 'gmail': return 'gmail';
      case 'com.microsoft.office.outlook': case 'outlook': return 'outlook';
    }
  }
  if (family === '5319275a.whatsappdesktop_cv1g1gvanyjgm') return 'whatsapp';
  if (family === 'microsoft.outlookforwindows_8wekyb3d8bbwe') return 'outlook';
  return null;
}
const challengeLabel = /\b(?:verif(?:y|ication)|one[- ]?time|sign[- ]?in|log[- ]?in|security|authenticat(?:e|ion|or)|confirmation|passcode|otp|[2m]fa|two[- ](?:factor|step))\b/i;
const normalize = value => String(value || '').normalize('NFKC').replace(/[‐‑‒–—]/g,'-').trim();
function verificationCode(title, body) {
  const subject=normalize(title), message=normalize(body);
  const text=[subject,message].filter(Boolean).join('\n');
  const bare=/^(?:G-)?(?:\d{4,8}|\d{2}([ -])\d{2}\1\d{2}|\d{2,4}[- ]\d{2,4})$/i;
  const labelled=challengeLabel.test(text) || /\b(?:your (?:[\w.-]+ ){0,3}(?:code|pin)\b|(?:code|pin)\s*[:=]|(?:code|pin) (?:is|for)\b)|\bis (?:your|the) (?:[\w.-]+ ){0,3}code\b/i.test(text);
  if (!labelled && !bare.test(message || subject)) return null;
  const candidates=[];
  // Match complete tokens. Preserve leading zeroes and the case of mixed codes.
  for (const part of [message,subject]) {
    for (const m of part.matchAll(/(?<![\p{L}\p{N}+\-])(?:G-)?(\d{2}[- ]\d{2}[- ]\d{2}|\d{2,4}[- ]\d{2,4}|[A-Za-z0-9]{4,8})(?![\p{L}\p{N}\-])/gu)) {
      const code=m[1].replace(/[- ]/g,'');
      if (!/\d/.test(code) || !/^\d+$/.test(code) && (!/[A-Z]/.test(code) || !labelled)) continue;
      const before=part.slice(0,m.index), after=part.slice(m.index+m[0].length);
      if (/^\s*(?:minutes?|seconds?|hours?|days?)\b/i.test(after) || /(?:ending in|order|ticket|reference|account)\s*#?\s*$/i.test(before)) continue;
      const anchored=/(?:\bcode|\bpin|\botp|\bpassword)\s*(?:is\s*)?[:=#-]?\s*$/i.test(before)
        || /^\s+is (?:your|the)\b.{0,42}\b(?:code|otp|pin|passcode|password)\b/i.test(after) || (part===message||!message)&&bare.test(part);
      candidates.push({code,anchored});
    }
  }
  const distinct=new Set(candidates.map(c=>c.code));
  if (distinct.size===1) return [...distinct][0];
  // A sender's short number may appear in the title. Never choose between alternatives.
  if (/\b(?:or|either)\b/i.test(text)) return null;
  const anchored=new Set(candidates.filter(c=>c.anchored).map(c=>c.code));
  return anchored.size===1 ? [...anchored][0] : null;
}
const chat = provider => provider === 'messages' || provider === 'whatsapp';

async function runAction(name, args, {previews, inbox, allowed, writePrivate, open, hasWhatsApp}) {
  if (!allowed || !args || typeof args.id !== 'string') throw Error('Notification access is paused.');
  const active = previews.active?.id === args.id && previews.active.expires > previews.now() && previews.allowed ? previews.active : null;
  const saved = inbox.visible && inbox.synced && inbox.items.find(row => row.id === args.id);
  const item = active || saved;
  if (!item) throw Error('This notification is no longer available.');
  if (name === 'notifications.copyCode') {
    const code = (saved && inbox.codeFor?.(args.id)) || active?.code;
    if (!code) throw Error('Windows no longer has a copyable code for this notification.');
    return writePrivate(code);
  }
  if (name === 'notifications.compose') {
    if (!active || !(chat(active.provider) || active.chooseChat) || typeof args.open !== 'boolean') throw Error('This draft is unavailable.');
    active.composing = args.open;
    active.expires = previews.now() + (args.open ? 3*60*1000 : 5000);
    previews.onUpdate({...active});
    return;
  }
  // An unattributed phone toast cannot identify its messaging app. Only an
  // explicit selection in Yuta may route it to one of the two supported clients.
  const canChoose = !item.provider && (item.source === 'phone-link' || item.chooseChat);
  const provider = canChoose && chat(args.destination) ? args.destination : item.provider;
  const destination = destinations.get(provider);
  if (!destination) throw Error('This notification has no supported app shortcut.');
  if (name === 'notifications.continueDraft') {
    if (!chat(provider) || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 1500)
      throw Error('Enter a reply of up to 1,500 characters.');
    await writePrivate(args.text.trim());
  } else if (name !== 'notifications.openApp') throw Error('Unknown notification action.');
  if (provider === 'whatsapp' && hasWhatsApp()) {
    try { await open('whatsapp://'); }
    catch { await open(destination); }
  } else await open(destination);
  if (saved && inbox.visible && inbox.synced && inbox.items.some(row=>row.id===item.id)) inbox.read(item.id);
  previews.dismiss(item.id);
}
module.exports = {providerOf, verificationCode, runAction, validProvider: provider => destinations.has(provider)};
