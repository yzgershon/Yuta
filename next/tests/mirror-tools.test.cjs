const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { MirrorTools, ASSETS, parseArchive, extractArchive, downloadPinned } = require('../desktop/mirror-tools.cjs');

const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const contents = {
  'scrcpy.exe': Buffer.from('fixture-scrcpy'),
  'adb.exe': Buffer.from('fixture-adb'),
  'scrcpy-server': Buffer.from('fixture-server'),
  'LICENSE.txt': Buffer.from('fixture-license'),
};

function fixture({ mutate = () => {}, architecture = 'arm64' } = {}) {
  const folder = 'scrcpy-fixture';
  const records = Object.entries(contents).map(([name, data]) => ({
    name: folder + '/' + name, data, flags: 0, method: 8, attributes: 0x81a40000,
  }));
  mutate(records);
  const locals = [], central = [];
  let offset = 0;
  for (const record of records) {
    const name = Buffer.from(record.name), localName = Buffer.from(record.localName || record.name);
    const packed = record.method === 0 ? record.data : zlib.deflateRawSync(record.data);
    const crc = record.crc ?? zlib.crc32(record.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(record.localFlags ?? record.flags, 6);
    local.writeUInt16LE(record.method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(record.size ?? record.data.length, 22);
    local.writeUInt16LE(localName.length, 26);
    locals.push(local, localName, packed);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50);
    header.writeUInt16LE(0x0314, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(record.flags, 8);
    header.writeUInt16LE(record.method, 10);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(packed.length, 20);
    header.writeUInt32LE(record.size ?? record.data.length, 24);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt32LE(record.attributes >>> 0, 38);
    header.writeUInt32LE(offset, 42);
    central.push(header, name);
    offset += local.length + localName.length + packed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(records.length, 8);
  end.writeUInt16LE(records.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  const buffer = Buffer.concat([...locals, directory, end]);
  const asset = {
    architecture, version: '5.0.1', folder, url: 'https://github.com/Genymobile/scrcpy/fixture.zip',
    bytes: buffer.length, sha256: sha(buffer),
    files: Object.fromEntries(Object.entries(contents).map(([name, data]) => [name, { bytes: data.length, sha256: sha(data) }])),
  };
  return { buffer, asset };
}

async function context(t, options = {}) {
  const temp = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuta-mirror-test-'));
  t.after(async () => {
    assert.ok(path.resolve(temp).startsWith(path.resolve(os.tmpdir()) + path.sep));
    assert.match(path.basename(temp), /^yuta-mirror-test-/);
    await fsp.rm(temp, { recursive: true, force: true });
  });
  const { buffer, asset } = fixture(options);
  let downloads = 0;
  const states = [];
  const mirror = new MirrorTools({ directory: path.join(temp, 'tools'), architecture: asset.architecture, onUpdate: state => states.push(state) }, {
    assets: { [asset.architecture]: asset }, platform: 'win32',
    download: async (_, destination, { signal, onProgress }) => {
      downloads++;
      if (options.download) return options.download(destination, { signal, onProgress, buffer });
      await fsp.writeFile(destination, buffer, { flag: 'wx' });
      onProgress(buffer.length, buffer.length);
    },
  });
  return { temp, mirror, states, buffer, asset, downloads: () => downloads };
}

test('official Windows packages pin every file and use separate native architectures', () => {
  assert.equal(ASSETS.arm64.sha256, '16c3fc2068df64946f670e3504b4752073ebae47a416a45b46e79a5ab19c689b');
  assert.equal(ASSETS.x64.sha256, 'b12a2c4ee8be317422451fc7dcf8ee20a71b5ea7ef9ad73ddd825a25316227a5');
  for (const architecture of ['arm64', 'x64']) {
    const asset = ASSETS[architecture];
    assert.equal(asset.architecture, architecture);
    assert.equal(Object.keys(asset.files).length, 16);
    assert.equal(Object.isFrozen(asset.files), true);
    for (const file of Object.values(asset.files)) assert.match(file.sha256, /^[a-f0-9]{64}$/);
  }
});

for (const architecture of ['arm64', 'x64']) test(`explicit provisioning and later inspection work for ${architecture}`, async t => {
  const c = await context(t, { architecture });
  assert.equal(await c.mirror.inspect(), null);
  assert.equal(c.downloads(), 0);
  assert.equal(fs.existsSync(c.mirror.root), false);
  const result = await c.mirror.ensure();
  assert.equal(result.architecture, architecture);
  assert.equal(result.adbArchitecture, 'ia32');
  assert.equal(result.server, path.join(result.directory, 'scrcpy-server'));
  assert.equal(c.downloads(), 1);
  assert.deepEqual(await c.mirror.inspect(), result);
  assert.deepEqual(await c.mirror.ensure(), result);
  assert.equal(c.downloads(), 1);
  assert.equal(c.mirror.state.status, 'ready');
  assert.deepEqual((await fsp.readdir(c.mirror.root)), [path.basename(result.directory)]);
});

test('a receipt cannot authorize a changed binary, unexpected file or missing dependency', async t => {
  const c = await context(t);
  const ready = await c.mirror.ensure();
  await fsp.writeFile(ready.adb, 'modified-adb');
  await fsp.writeFile(path.join(ready.directory, 'kit.json'), JSON.stringify({ sha256: sha(Buffer.from('modified-adb')) }));
  assert.equal(await c.mirror.inspect(), null);
  await c.mirror.ensure();
  assert.equal(c.downloads(), 2);
  await fsp.writeFile(path.join(ready.directory, 'injected.dll'), 'unexpected');
  assert.equal(await c.mirror.inspect(), null);
  await fsp.unlink(path.join(ready.directory, 'injected.dll'));
  await fsp.unlink(ready.server);
  assert.equal(await c.mirror.inspect(), null);
});

test('wrong archive SHA fails before extraction and cleans incomplete setup', async t => {
  const c = await context(t, { download: (destination, { buffer }) => fsp.writeFile(destination, Buffer.concat([buffer, Buffer.from('x')]), { flag: 'wx' }) });
  await assert.rejects(c.mirror.ensure(), /SHA-256/);
  assert.equal(await c.mirror.inspect(), null);
  assert.deepEqual(await fsp.readdir(c.mirror.root), []);
});

const unsafeCases = {
  traversal: rows => { rows[0].name = 'scrcpy-fixture/../scrcpy.exe'; },
  backslash: rows => { rows[0].name = 'scrcpy-fixture\\scrcpy.exe'; },
  reserved: rows => { rows[0].name = 'scrcpy-fixture/CON.exe'; },
  trailingDot: rows => { rows[0].name += '.'; },
  caseDuplicate: rows => { rows.push({ ...rows[0], name: rows[0].name.toUpperCase() }); },
  symlink: rows => { rows[0].attributes = 0xa1ff0000; },
  reparsePoint: rows => { rows[0].attributes |= 0x400; },
  encryption: rows => { rows[0].flags = 1; },
  unexpectedFile: rows => { rows[0].name = 'scrcpy-fixture/extra.exe'; },
  missingFile: rows => { rows.pop(); },
  localNameMismatch: rows => { rows[0].localName = 'scrcpy-fixture/elsewhere'; },
  localFlagsMismatch: rows => { rows[0].localFlags = 1; },
  impossibleSize: rows => { rows[0].size = 0xffffffff; },
};
for (const [name, mutate] of Object.entries(unsafeCases)) test(`archive validation rejects ${name} before writing files`, async t => {
  const c = await context(t), { buffer, asset } = fixture({ mutate });
  const destination = path.join(c.temp, 'unsafe');
  await assert.rejects(extractArchive(buffer, destination, asset));
  assert.equal(fs.existsSync(destination), false);
});

test('CRC and pinned per-file hash are both checked during extraction', async t => {
  const c = await context(t);
  const crc = fixture({ mutate: rows => { rows[0].crc = 0; } });
  await assert.rejects(extractArchive(crc.buffer, path.join(c.temp, 'bad-crc'), crc.asset), /integrity/);
  const hash = fixture({ mutate: rows => { rows[0].data = Buffer.from('fixture-evilxx'); } });
  assert.equal(hash.asset.files['scrcpy.exe'].bytes, 'fixture-evilxx'.length);
  await assert.rejects(extractArchive(hash.buffer, path.join(c.temp, 'bad-hash'), hash.asset), /integrity/);
});

test('concurrent callers share one atomic setup', async t => {
  const c = await context(t);
  const first = c.mirror.ensure(), second = c.mirror.ensure();
  assert.equal(first, second);
  const [a, b] = await Promise.all([first, second]);
  assert.deepEqual(a, b);
  assert.equal(c.downloads(), 1);
});

test('cancellation removes staging and lock and allows an explicit retry', async t => {
  const c = await context(t, { download: async (destination, { signal, buffer }) => {
    await fsp.writeFile(destination, buffer.subarray(0, 10), { flag: 'wx' });
    c.mirror.cancel();
    assert.equal(signal.aborted, true);
  } });
  await assert.rejects(c.mirror.ensure(), error => error.name === 'AbortError');
  assert.equal(await c.mirror.inspect(), null);
  assert.deepEqual(await fsp.readdir(c.mirror.root), []);
  c.mirror.download = (_, destination) => fsp.writeFile(destination, c.buffer, { flag: 'wx' });
  assert.ok(await c.mirror.ensure());
});

test('live setup lock is never reclaimed merely because its timestamp is old', async t => {
  const c = await context(t);
  await fsp.mkdir(c.mirror.root);
  const lock = path.join(c.mirror.root, 'setup.lock');
  await fsp.writeFile(lock, JSON.stringify({ pid: process.pid }));
  await fsp.utimes(lock, new Date(0), new Date(0));
  await assert.rejects(c.mirror.ensure(), /Another Yuta window/);
  assert.equal(c.downloads(), 0);
  assert.equal(JSON.parse(await fsp.readFile(lock)).pid, process.pid);
});

test('old malformed lock and abandoned stage recover without touching unrelated directories', async t => {
  const c = await context(t);
  await fsp.mkdir(c.mirror.root);
  const lock = path.join(c.mirror.root, 'setup.lock');
  await fsp.writeFile(lock, 'incomplete');
  await fsp.utimes(lock, new Date(0), new Date(0));
  await fsp.mkdir(path.join(c.mirror.root, '.prepare-Abc123'));
  await fsp.mkdir(path.join(c.mirror.root, 'personal'));
  await fsp.writeFile(path.join(c.mirror.root, 'personal', 'keep'), 'preserved');
  assert.ok(await c.mirror.ensure());
  assert.equal(fs.existsSync(path.join(c.mirror.root, '.prepare-Abc123')), false);
  assert.equal(await fsp.readFile(path.join(c.mirror.root, 'personal', 'keep'), 'utf8'), 'preserved');
});

test('valid recovery backup is restored without another download', async t => {
  const c = await context(t), ready = await c.mirror.ensure();
  const backup = path.join(c.mirror.root, '.previous-' + crypto.randomUUID());
  await fsp.rename(ready.directory, backup);
  assert.deepEqual(await c.mirror.ensure(), ready);
  assert.equal(c.downloads(), 1);
  assert.equal(fs.existsSync(backup), false);
});

test('failed promotion restores previous target and never leaves half a kit', async t => {
  const c = await context(t), ready = await c.mirror.ensure();
  await fsp.writeFile(ready.adb, 'previous');
  const rename = fsp.rename;
  fsp.rename = async (source, destination) => {
    if (path.basename(source) === 'kit') throw Object.assign(new Error('fixture promotion failure'), { code: 'EPERM' });
    return rename(source, destination);
  };
  try { await assert.rejects(c.mirror.ensure(), /Close any phone mirror/); }
  finally { fsp.rename = rename; }
  assert.equal(await fsp.readFile(ready.adb, 'utf8'), 'previous');
  assert.deepEqual(await fsp.readdir(c.mirror.root), [path.basename(ready.directory)]);
});

test('unsupported platform and architecture fail without creating a directory', async t => {
  const c = await context(t);
  for (const [platform, architecture] of [['linux', 'arm64'], ['win32', 'ia32']]) {
    const mirror = new MirrorTools({ directory: path.join(c.temp, platform + architecture), architecture }, { platform });
    await assert.rejects(mirror.ensure(), /Windows ARM64 and x64/);
    assert.equal(fs.existsSync(mirror.root), false);
  }
});

test('a failed rollback preserves its backup for recovery', async t => {
  const c = await context(t), ready = await c.mirror.ensure();
  await fsp.writeFile(ready.adb, 'previous');
  const rename = fsp.rename;
  fsp.rename = async (source, destination) => {
    if (path.basename(source) === 'kit' || path.basename(source).startsWith('.previous-'))
      throw new Error('fixture rename failure');
    return rename(source, destination);
  };
  try { await assert.rejects(c.mirror.ensure(), /fixture rename failure/); }
  finally { fsp.rename = rename; }
  const names = await fsp.readdir(c.mirror.root);
  assert.equal(names.length, 1);
  assert.match(names[0], /^\.previous-/);
  assert.equal(await fsp.readFile(path.join(c.mirror.root, names[0], 'adb.exe'), 'utf8'), 'previous');
});

test('recovery removes an abandoned junction itself without traversing its target', async t => {
  const c = await context(t);
  await fsp.mkdir(c.mirror.root);
  const outside = path.join(c.temp, 'outside');
  await fsp.mkdir(outside);
  await fsp.writeFile(path.join(outside, 'keep'), 'untouched');
  await fsp.symlink(outside, path.join(c.mirror.root, '.prepare-Abc123'), 'junction');
  await c.mirror.ensure();
  assert.equal(await fsp.readFile(path.join(outside, 'keep'), 'utf8'), 'untouched');
});

test('inspection does not accept a version directory that is a junction', async t => {
  const c = await context(t), ready = await c.mirror.ensure();
  const outside = path.join(c.temp, 'outside');
  await fsp.rename(ready.directory, outside);
  await fsp.symlink(outside, ready.directory, 'junction');
  assert.equal(await c.mirror.inspect(), null);
  await c.mirror.ensure();
  assert.equal((await fsp.lstat(ready.directory)).isSymbolicLink(), false);
  assert.equal(await fsp.readFile(path.join(outside, 'adb.exe'), 'utf8'), contents['adb.exe'].toString());
});

test('setup cleanup survives a disconnected progress subscriber', async t => {
  const c = await context(t);
  c.mirror.onUpdate = () => { throw new Error('renderer closed'); };
  assert.ok(await c.mirror.ensure());
  assert.equal(c.mirror.state.status, 'ready');
  assert.equal(fs.existsSync(path.join(c.mirror.root, 'setup.lock')), false);
});

test('unchanged repeated inspection reads no contents; force and provisioning rehash every file', async t => {
  const c = await context(t), ready = await c.mirror.ensure();
  const readFile = fsp.readFile;
  let reads = [];
  fsp.readFile = async (file, ...args) => {
    reads.push(path.basename(String(file)));
    return readFile(file, ...args);
  };
  try {
    assert.deepEqual(await c.mirror.inspect(), ready);
    assert.equal(reads.length, Object.keys(contents).length);
    reads = [];
    assert.deepEqual(await c.mirror.inspect(), ready);
    assert.deepEqual(reads, []);
    assert.deepEqual(await c.mirror.inspect({ force: true }), ready);
    assert.equal(reads.length, Object.keys(contents).length);
    reads = [];
    assert.deepEqual(await c.mirror.ensure(), ready);
    assert.equal(reads.length, Object.keys(contents).length);
  } finally { fsp.readFile = readFile; }
});

test('a same-size mutation invalidates cached integrity even with original mtime restored', async t => {
  const c = await context(t), ready = await c.mirror.ensure();
  await c.mirror.inspect();
  const stat = await fsp.stat(ready.scrcpy);
  await fsp.writeFile(ready.scrcpy, 'fixture-evilxx');
  await fsp.utimes(ready.scrcpy, stat.atime, stat.mtime);
  assert.equal(await c.mirror.inspect(), null);
  await fsp.writeFile(ready.scrcpy, contents['scrcpy.exe']);
  assert.deepEqual(await c.mirror.inspect(), ready);
});

test('a file changed during verification is never added to the cache', async t => {
  const c = await context(t), ready = await c.mirror.ensure();
  const readFile = fsp.readFile;
  fsp.readFile = async (file, ...args) => {
    const data = await readFile(file, ...args);
    if (file === ready.adb) await fsp.writeFile(file, 'fixture-bad');
    return data;
  };
  try { assert.equal(await c.mirror.inspect({ force: true }), null); }
  finally { fsp.readFile = readFile; }
  assert.equal(await c.mirror.inspect(), null);
});

function chromiumFixture({ data, redirects = [], status = 200, length = data.length, error, beforeResponse } = {}) {
  const { EventEmitter } = require('node:events');
  const { Readable } = require('node:stream');
  const observed = { options: null, partitions: [], followed: [], aborted: false };
  const electron = {
    session: { fromPartition: (...args) => { observed.partitions.push(args); return {}; } },
    net: { request: options => {
      observed.options = options;
      const request = new EventEmitter();
      let next = '', followed = false;
      request.followRedirect = () => { followed = true; observed.followed.push(next); };
      request.abort = () => { if (!observed.aborted) { observed.aborted = true; request.emit('abort'); } };
      request.end = () => queueMicrotask(() => {
        // Electron 45 Writable close can precede all network activity.
        request.emit('finish'); request.emit('close');
        if (error) { request.emit('error', new Error(error)); return; }
        for (next of redirects) {
          followed = false; request.emit('redirect', 302, 'GET', next, {});
          if (!followed || observed.aborted) return;
        }
        beforeResponse?.();
        if (observed.aborted) return;
        const response = Readable.from([data]);
        response.statusCode = status;
        response.headers = length === null ? {} : { 'content-length': String(length) };
        request.emit('response', response);
      });
      return request;
    } },
  };
  return { electron, observed };
}

test('Chromium download ignores early Writable close and validates manual redirects and hashes', async t => {
  const c = await context(t), remote = chromiumFixture({ data: c.buffer, redirects: ['https://release-assets.githubusercontent.com/fixture'] });
  const destination = path.join(c.temp, 'chromium.zip');
  await downloadPinned(c.asset, destination, { electron: remote.electron });
  assert.equal(sha(await fsp.readFile(destination)), c.asset.sha256);
  assert.equal(remote.observed.options.redirect, 'manual');
  assert.equal(remote.observed.options.credentials, 'omit');
  assert.equal(remote.observed.options.bypassCustomProtocolHandlers, true);
  assert.deepEqual(remote.observed.partitions, [['yuta-phone-tools', { cache: false }]]);
  assert.equal(remote.observed.followed.length, 1);
});

for (const url of ['http://github.com/fixture', 'https://github.com.evil.test/fixture', 'https://user:secret@github.com/fixture', 'https://github.com:444/fixture'])
  test(`Chromium rejects unsafe redirect ${url.split('@').pop()} before following it`, async t => {
    const c = await context(t), remote = chromiumFixture({ data: c.buffer, redirects: [url] });
    const destination = path.join(c.temp, 'rejected.zip');
    await assert.rejects(downloadPinned(c.asset, destination, { electron: remote.electron }), /official host/);
    assert.deepEqual(remote.observed.followed, []);
    assert.equal(fs.existsSync(destination), false);
  });

test('Chromium rejects excess redirects and reports connection failures', async t => {
  const c = await context(t);
  for (const options of [{ redirects: Array(5).fill('https://github.com/again') }, { error: 'network unavailable' }]) {
    const remote = chromiumFixture({ data: c.buffer, ...options });
    await assert.rejects(downloadPinned(c.asset, path.join(c.temp, 'rejected.zip'), { electron: remote.electron }), /redirects|network unavailable/);
  }
});

test('Chromium cancellation settles before response without writing a partial file', async t => {
  const c = await context(t), controller = new AbortController();
  const remote = chromiumFixture({ data: c.buffer, beforeResponse: () => controller.abort() });
  const destination = path.join(c.temp, 'cancelled.zip');
  await assert.rejects(downloadPinned(c.asset, destination, { electron: remote.electron, signal: controller.signal }), error => error.name === 'AbortError');
  assert.equal(remote.observed.aborted, true);
  assert.equal(fs.existsSync(destination), false);
});

test('Chromium transport preserves status, size, streaming bound and SHA checks', async t => {
  const c = await context(t);
  const cases = [
    [{ status: 503 }, /HTTP 503/],
    [{ length: c.buffer.length + 1 }, /unexpected size/],
    [{ length: null, data: Buffer.concat([c.buffer, Buffer.from('x')]) }, /exceeded/],
    [{ data: Buffer.alloc(c.buffer.length) }, /SHA-256/],
  ];
  for (let i = 0; i < cases.length; i++) {
    const [options, pattern] = cases[i], remote = chromiumFixture({ data: c.buffer, ...options });
    await assert.rejects(downloadPinned(c.asset, path.join(c.temp, `invalid-${i}.zip`), { electron: remote.electron }), pattern);
  }
});
