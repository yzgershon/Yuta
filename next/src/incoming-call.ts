import type {NotificationPreview} from './notifications';

// Windows supplies display text, and some providers use their own call window.
// Only explicit ringing language from a calling app receives the call treatment.
export function incomingCaller({app,title,body}:NotificationPreview):string|null {
  if(!/WhatsApp|Discord|Teams|Google Meet|Zoom|Phone Link|Signal|Telegram|Skype/i.test(app))return null;
  const ringing=/^Incoming (?:voice |video |audio |group )?call[.!\u2026]?$/i;
  const from=/^Incoming (?:voice |video |audio |group )?call from (.{1,128})$/i;
  const calling=/^(.{1,128}?) is calling(?: you)?[.!\u2026]*$/i;
  const match=title.match(from)||title.match(calling);
  if(match)return match[1];
  if(ringing.test(body))return title||app;
  if(ringing.test(title))return body.match(calling)?.[1]||body.match(from)?.[1]||body||app;
  return null;
}
