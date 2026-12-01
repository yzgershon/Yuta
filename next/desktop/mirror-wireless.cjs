'use strict';

const net = require('node:net');
const { spawn } = require('node:child_process');

// Only explicit numeric LAN destinations are accepted. Never resolve names,
// discover a subnet, activate legacy tcpip, or fall back to ADB's default port.
function wirelessAddress(value) {
  if (typeof value !== 'string' || value.length > 140 || value.trim() !== value) throw new Error('Enter the phone’s local IP address and port from Wireless debugging.');
  const match = /^(?:([0-9.]+)|\[([0-9a-fA-F:]+(?:%[A-Za-z0-9_-]{1,32})?)\]):([0-9]{1,5})$/.exec(value);
  if (!match) throw new Error('Use an IP address and port, for example 192.168.1.20:37123.');
  const address = match[1] || match[2], port = Number(match[3]), ip = address.split('%')[0], family = net.isIP(ip);
  if (!family || port < 1 || port > 65535) throw new Error('The phone address or port is invalid.');
  let local = false;
  if (family === 4) { const octets = ip.split('.').map(Number); local = octets[0] === 10 || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) || (octets[0] === 192 && octets[1] === 168); }
  else local = /^(?:f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/i.test(ip);
  if (!local) throw new Error('Use the phone’s private Wi-Fi address on your local network.');
  const normalized = family === 6 ? new URL(`http://[${ip}]/`).hostname.slice(1, -1) + (address.includes('%') ? '%' + address.split('%')[1] : '') : ip;
  return family === 6 ? `[${normalized}]:${port}` : `${normalized}:${port}`;
}

function isWirelessAddress(value) { try { return wirelessAddress(value) === value; } catch { return false; } }

// ADB reads the pairing password from stdin when the optional code argument is
// omitted. Keep it out of argv, errors, diagnostics, snapshots and persistence.
function wirelessCommand(file, args, options, input, launch = spawn) {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) { const error = new Error('Wireless connection canceled.'); error.name = 'AbortError'; reject(error); return; }
    let child, settled = false, output = '', bytes = 0;
    const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); options.signal?.removeEventListener('abort', abort); input = undefined; error ? reject(error) : resolve(value); };
    const terminate = error => { try { child?.kill(); } catch {} finish(error); };
    const abort = () => { const error = new Error('Wireless connection canceled.'); error.name = 'AbortError'; terminate(error); };
    const timer = setTimeout(() => { const error = new Error('The wireless connection timed out. Keep Wireless debugging open and check its address and port.'); error.code = 'ETIMEDOUT'; terminate(error); }, options.timeout || 20000); timer.unref?.();
    try {
      child = launch(file, args, { cwd: options.cwd, env: options.env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      child.once('error', () => finish(new Error('Could not run the Android connection tools.')));
      child.stdout?.on('data', chunk => { bytes += chunk.length; if (bytes > 16384) return terminate(new Error('Unexpected response from the Android connection tools.')); output += String(chunk); });
      // Drain stderr without retaining device or pairing details.
      child.stderr?.on('data', () => {});
      child.once('close', code => code === 0 ? finish(null, output) : finish(new Error('The phone rejected the connection. Check the address, pairing code and Wireless debugging screen.')));
      child.stdin?.on('error', () => {});
      options.signal?.addEventListener('abort', abort, { once: true });
      if (options.signal?.aborted) { abort(); return; }
      child.stdin?.end(input == null ? undefined : `${input}\n`); input = undefined;
    } catch { terminate(new Error('Could not run the Android connection tools.')); }
  });
}

module.exports = { wirelessAddress, isWirelessAddress, wirelessCommand };
