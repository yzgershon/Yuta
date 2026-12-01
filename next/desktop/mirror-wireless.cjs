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
  if (family === 4) {
    const [a, b, c] = ip.split('.').map(Number);
    // Android can advertise RFC6598 shared addresses on managed Wi-Fi/hotspots,
    // in addition to RFC1918. RFC3927 reserves the first/last link-local /24.
    local = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254 && c >= 1 && c <= 254);
  }
  else local = /^(?:f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/i.test(ip);
  if (!local) throw new Error('Use the local, shared or link-local IP address and port shown in the phone’s Wireless debugging screen. Public internet and loopback addresses are not supported.');
  const normalized = family === 6 ? new URL(`http://[${ip}]/`).hostname.slice(1, -1) + (address.includes('%') ? '%' + address.split('%')[1] : '') : ip;
  return family === 6 ? `[${normalized}]:${port}` : `${normalized}:${port}`;
}

function isWirelessAddress(value) { try { return wirelessAddress(value) === value; } catch { return false; } }

function wirelessErrorMessage(error, action) {
  const reason = error?.wirelessReason;
  if (reason === 'missing') return 'Install the Android mirror tools before connecting over Wi-Fi.';
  if (reason === 'timeout' || error?.code === 'ETIMEDOUT') return 'The phone did not respond in time. Check that both devices are on the same network and use its current Wireless debugging address. Guest Wi-Fi or a VPN can block the connection.';
  if (reason === 'unreachable') return 'The phone is unreachable from this PC. Check the same Wi-Fi network, VPN routing and guest-network device isolation.';
  if (reason === 'refused') return action === 'pair' ? 'The phone is not accepting connections at that pairing port. Keep “Pair device with pairing code” open and use the address currently shown there.' : 'The phone is not accepting connections at that port. Turn on Wireless debugging and use the address on its main screen, not the pairing port.';
  if (reason === 'authentication') return 'The phone did not authorize this PC. Pair it first, then connect using the address on the main Wireless debugging screen.';
  if (reason === 'code') return 'The phone rejected the pairing code. Use the current six-digit code from “Pair device with pairing code”.';
  if (reason === 'interrupted') return 'The phone connection closed before it completed. Keep Wireless debugging open and check that the address belongs to the selected pairing or connection step.';
  if (reason === 'offline') return 'The phone connection was created, but Android is not ready yet. Keep the phone unlocked and Wireless debugging open, then reconnect.';
  return action === 'pair' ? 'Could not pair with the phone. Keep the pairing screen open and check its current address and code.' : action === 'connect' ? 'Could not connect to the phone. Check its current Wireless debugging address and that both devices are on the same network.' : 'Could not disconnect this phone. Refresh devices and try again.';
}

function wirelessFailure(output, action) {
  // Classify bounded process output in memory. Never return raw ADB output,
  // which can contain a pairing secret, address, GUID or other private details.
  const text = String(output).slice(0, 16384);
  const reason = /timed?\s*out|timeout|10060/i.test(text) ? 'timeout'
    : /unreachable|no route|10065|10051/i.test(text) ? 'unreachable'
      : /refused|10061/i.test(text) ? 'refused'
        : /wrong password|(?:incorrect|invalid|wrong) pairing code|pairing code[^\r\n]*(?:incorrect|invalid|wrong)/i.test(text) ? 'code'
          : /failed to authenticate|authentication failed|unauthorized|not authorized/i.test(text) ? 'authentication'
            : /connection reset|forcibly closed|10054|protocol fault|connection closed/i.test(text) ? 'interrupted' : 'unknown';
  const error = new Error(wirelessErrorMessage({ wirelessReason: reason }, action)); error.wirelessReason = reason; return error;
}

// ADB reads the pairing password from stdin when the optional code argument is
// omitted. Keep it out of argv, errors, diagnostics, snapshots and persistence.
function wirelessCommand(file, args, options, input, launch = spawn) {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) { const error = new Error('Wireless connection canceled.'); error.name = 'AbortError'; reject(error); return; }
    let child, settled = false, output = '', diagnostic = '', bytes = 0;
    const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); options.signal?.removeEventListener('abort', abort); input = undefined; output = ''; diagnostic = ''; error ? reject(error) : resolve(value); };
    const terminate = error => { try { child?.kill(); } catch {} finish(error); };
    const abort = () => { const error = new Error('Wireless connection canceled.'); error.name = 'AbortError'; terminate(error); };
    const timer = setTimeout(() => { const error = new Error('The wireless connection timed out. Keep Wireless debugging open and check its address and port.'); error.code = 'ETIMEDOUT'; terminate(error); }, options.timeout || 20000); timer.unref?.();
    try {
      child = launch(file, args, { cwd: options.cwd, env: options.env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      child.once('error', () => finish(new Error('Could not run the Android connection tools.')));
      child.stdout?.on('data', chunk => { if (settled) return; bytes += chunk.length; if (bytes > 16384) return terminate(new Error('Unexpected response from the Android connection tools.')); output += String(chunk); });
      child.stderr?.on('data', chunk => { if (settled) return; bytes += chunk.length; if (bytes > 16384) return terminate(new Error('Unexpected response from the Android connection tools.')); diagnostic += String(chunk); });
      child.once('close', code => code === 0 ? finish(null, output + (diagnostic ? '\n' + diagnostic : '')) : finish(wirelessFailure(output + '\n' + diagnostic, args[0])));
      child.stdin?.on('error', () => {});
      options.signal?.addEventListener('abort', abort, { once: true });
      if (options.signal?.aborted) { abort(); return; }
      child.stdin?.end(input == null ? undefined : `${input}\n`); input = undefined;
    } catch { terminate(new Error('Could not run the Android connection tools.')); }
  });
}

module.exports = { wirelessAddress, isWirelessAddress, wirelessCommand, wirelessFailure, wirelessErrorMessage };
