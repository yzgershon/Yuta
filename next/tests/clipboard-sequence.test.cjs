const {test}=require('node:test'),assert=require('node:assert/strict');
const {clipboardSequence}=require('../desktop/clipboard-sequence.cjs');
test('unchanged clipboard skips every image read, including after async capture',async()=>{
 let sequence=10,reads=0,finish;const poll=clipboardSequence(()=>sequence);
 const pending=poll(async()=>{reads++;await new Promise(r=>finish=r);});
 assert.equal(await poll(async()=>reads++),false);
 sequence=11;finish();await pending;
 assert.equal(await poll(async()=>reads++),true,'A change during capture remains pending');
 for(let i=0;i<100;i++)assert.equal(await poll(async()=>reads++),false);
 assert.equal(reads,2);
});
test('failed clipboard reads are retried and wrapped sequence numbers still work',async()=>{
 let sequence=0xffffffff,reads=0;const poll=clipboardSequence(()=>sequence);
 await assert.rejects(poll(async()=>{throw new Error('clipboard busy');}));
 await poll(async()=>reads++);sequence=1;await poll(async()=>reads++);
 assert.equal(reads,2);
});
