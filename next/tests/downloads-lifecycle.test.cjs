const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {Downloads} = require('../desktop/downloads.cjs');

test('re-enabling download tracking while the previous worker exits preserves the new worker',async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'yuta-download-toggle-'));
  const tracker=new Downloads({directory,dataDirectory:directory,roots:[]});
  const workers=[];
  t.after(async()=>{
    await tracker.stop();
    await Promise.all(workers.map(w=>w.terminate()));
    await fs.rm(directory,{recursive:true,force:true});
  });
  tracker.start();
  workers.push(tracker.worker);
  const stopping=tracker.stop();
  tracker.start();
  const replacement=tracker.worker;
  workers.push(replacement);
  await stopping;
  assert.ok(tracker.worker===replacement,'replacement worker still owns the tracker');
  assert.equal(tracker.state.enabled,true);
  await tracker.stop();
  assert.equal(tracker.state.enabled,false);
});
