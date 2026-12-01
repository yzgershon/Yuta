const {test}=require('node:test');const assert=require('node:assert/strict');const net=require('node:net');const os=require('node:os');const path=require('node:path');const crypto=require('node:crypto');
const {FlowBridge,sanitizeState}=require('../desktop/flow.cjs');
const packet={protocol:1,phase:'idle',ready:true,text:'',level:0,elapsed:0,captureId:1,hotkey:'Ctrl + Space',owner:'hotkey'};
const waitFor=async(fn)=>{const until=Date.now()+2500;while(!fn()){if(Date.now()>until)throw new Error('Timed out');await new Promise(r=>setTimeout(r,10));}};
test('Flow rejects foreign protocol and clamps transient data',()=>{assert.throws(()=>sanitizeState({...packet,protocol:2}));assert.throws(()=>sanitizeState({...packet,phase:'execute'}));const safe=sanitizeState({...packet,level:10,text:'s'.repeat(250000),apiKey:'secret'});assert.equal(safe.level,1);assert.equal(safe.text.length,200000);assert.equal(safe.apiKey,undefined);});
test('Flow display reconnects, keeps frame and reply streams separate, and rejects unfinished calls on disconnect',async t=>{
 const id=crypto.randomUUID(),pipe=process.platform==='win32'?`\\\\.\\pipe\\notch-flow-test-${id}`:path.join(os.tmpdir(),`notch-flow-test-${id}`);let serverSocket;
 const server=net.createServer(socket=>{serverSocket=socket;socket.write(JSON.stringify({type:'state',data:packet})+'\n');let text='';socket.on('data',chunk=>{text+=chunk;let i;while((i=text.indexOf('\n'))>=0){const request=JSON.parse(text.slice(0,i));text=text.slice(i+1);if(request.command==='cancel')socket.end();else if(request.command==='status')socket.write(JSON.stringify({type:'state',data:{...packet,phase:'listening',level:.23}})+'\n'+JSON.stringify({type:'reply',id:request.id,ok:true,data:{ready:true}})+'\n');}});});
 await new Promise(r=>server.listen(pipe,r));const frames=[];const client=new FlowBridge('',s=>frames.push(s),{pipeName:pipe,retryMs:40});t.after(async()=>{await client.close();serverSocket?.destroy();await new Promise(r=>server.close(r));});client.start({launch:false});await waitFor(()=>client.state.connected);
 assert.deepEqual(await client.command('status'),{ready:true});assert.equal(client.state.phase,'listening');assert.equal(client.state.level,.23);
 const stopped=client.command('stop');const cancelled=client.command('cancel');await assert.rejects(stopped,/disconnected/);await assert.rejects(cancelled,/disconnected/);
 await waitFor(()=>client.state.connected&&client.state.phase==='idle');assert.ok(frames.some(s=>!s.connected));assert.equal(client.pending.size,0);
});
