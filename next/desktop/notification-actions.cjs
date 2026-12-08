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
    switch (String(item.attribution || '').trim().toLowerCase()) {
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
function verificationCode(title, body) {
  const text = [title, body].filter(Boolean).join(' ');
  if (!/\b(?:verification|one[ -]?time|sign[ -]?in|login|security|authentication|confirmation)\s+(?:code|pin|password)\b|\b(?:passcode|otp|2fa code|your code)\b/i.test(text)) return null;
  const codes = new Set([...text.matchAll(/(?<![\p{L}\p{N}+\d-])(\d{4,8}|\d{3}[ -]\d{3})(?![\p{L}\p{N}-])/gu)].map(match => match[1].replace(/[ -]/g, '')));
  return codes.size === 1 ? [...codes][0] : null;
}
const chat = provider => provider === 'messages' || provider === 'whatsapp';

async function runAction(name, args, {previews, inbox, allowed, writePrivate, open, hasWhatsApp}) {
  if (!allowed || !args || typeof args.id !== 'string') throw Error('Notification access is paused.');
  const active = previews.active?.id === args.id && previews.active.expires > previews.now() && previews.allowed ? previews.active : null;
  const saved = inbox.visible && inbox.synced && inbox.items.find(row => row.id === args.id);
  const item = active || saved;
  if (!item) throw Error('This notification is no longer available.');
  if (name === 'notifications.copyCode') {
    const code = active && verificationCode(active.title, active.body);
    if (!code) throw Error('This verification code is no longer on screen.');
    return writePrivate(code);
  }
  if (name === 'notifications.compose') {
    if (!active || !chat(active.provider) || typeof args.open !== 'boolean') throw Error('This draft is unavailable.');
    active.composing = args.open;
    active.expires = previews.now() + (args.open ? 3*60*1000 : 5000);
    previews.onUpdate({...active});
    return;
  }
  const destination = destinations.get(item.provider);
  if (!destination) throw Error('This notification has no supported app shortcut.');
  if (name === 'notifications.continueDraft') {
    if (!chat(item.provider) || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 1500)
      throw Error('Enter a reply of up to 1,500 characters.');
    await writePrivate(args.text.trim());
  } else if (name !== 'notifications.openApp') throw Error('Unknown notification action.');
  if (item.provider === 'whatsapp' && hasWhatsApp()) {
    try { await open('whatsapp://'); }
    catch { await open(destination); }
  } else await open(destination);
  if (saved && inbox.visible && inbox.synced && inbox.items.some(row=>row.id===item.id)) inbox.read(item.id);
  previews.dismiss(item.id);
}
module.exports = {providerOf, verificationCode, runAction, validProvider: provider => destinations.has(provider)};
