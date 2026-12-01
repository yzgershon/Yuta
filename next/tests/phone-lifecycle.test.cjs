const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {PhoneLink} = require('../desktop/phone.cjs');

async function phone(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuta-link-lifecycle-'));
  const service = new PhoneLink(dir, () => {}, () => {}, {host:'127.0.0.1',advertise:['127.0.0.1']});
  t.after(async () => { await service.stop(); await fs.rm(dir,{recursive:true,force:true}); });
  return service;
}

test('turning Phone link off while it starts leaves the listener off', async t => {
  const service = await phone(t);
  await Promise.all([service.start(),service.stop()]);
  assert.equal(service.state.enabled,false);
  assert.equal(service.server,null);
});

test('a failed new file offer preserves the previous phone downloads', async t => {
  const service = await phone(t);
  const original = path.join(service.directory,'original.txt');
  await fs.writeFile(original,'original');
  service.offer([{id:'original',name:'original.txt',path:original}]);
  assert.throws(() => service.offer([
    {id:'replacement',name:'replacement.txt',path:original},
    {id:'gone',name:'gone.txt',path:path.join(service.directory,'removed.txt')}
  ]));
  assert.deepEqual([...service.offered.keys()], ['original']);
});

test('Phone Link prefers the physical Wi-Fi address over VPN and VM adapters for its QR', () => {
  const {localAddresses} = require('../desktop/phone.cjs');
  const entry = address => [{address,family:'IPv4',internal:false}];
  const observed = {
    Tailscale: entry('100.64.0.40'),
    'vEthernet (Default Switch)': entry('172.19.16.1'),
    'Wi-Fi': entry('192.168.0.23'),
    Ethernet: entry('10.50.0.42')
  };
  assert.deepEqual(localAddresses(observed), ['192.168.0.23','10.50.0.42','100.64.0.40','172.19.16.1']);
});
