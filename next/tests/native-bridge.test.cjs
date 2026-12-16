const{test}=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events'),{PassThrough}=require('node:stream');const{NativeBridge}=require('../desktop/native.cjs');
function child(){const c=new EventEmitter();c.stdout=new PassThrough();c.stderr=new PassThrough();c.stdin=new PassThrough();c.exitCode=null;c.kill=()=>{c.exitCode=1;c.emit('close',1);};return c;}
test('Native helper restarts after failure but never replays a hardware mutation',async()=>{const children=[],events=[],sent=[];const bridge=new NativeBridge('',e=>events.push(e),{resolveFile:()=>'/fixture',retryBase:10,launch:()=>{const c=child();c.stdin.on('data',data=>sent.push(JSON.parse(data)));children.push(c);return c;}});bridge.start();const mutation=bridge.command('audio.volume',{volume:25});children[0].kill();await assert.rejects(mutation,/closed/);await new Promise(r=>setTimeout(r,30));assert.equal(children.length,2);assert.equal(sent.filter(x=>x.command==='audio.volume').length,1);children[1].stdout.write(JSON.stringify({type:'ready'})+'\n');await new Promise(r=>setTimeout(r,5));const profile=sent.find(x=>x.command==='runtime.profile');children[1].stdout.write(JSON.stringify({type:'reply',id:profile.id,ok:true})+'\n');assert.ok(events.some(e=>e.type==='disconnected'));bridge.close();children[1].kill();await new Promise(r=>setTimeout(r,25));assert.equal(children.length,2);});

test('only a continuous stream can reuse the preceding cover',()=>{
  const stream=child(),events=[];
  const b=new NativeBridge('',e=>events.push(e),{launch:()=>stream,resolveFile:()=>'/fixture'});
  b.start();
  for(const [data,reuseArtwork] of [[{},true],[{artwork:'cover'}],[{},true],[null],[{},true],[{artwork:'other'}],[{},true]]){
    stream.stdout.write(JSON.stringify({type:'media',data,reuseArtwork})+'\n');
  }
  assert.deepEqual(events.map(e=>e.data?.artwork??null),[null,'cover','cover',null,null,'other','other']);
  assert.ok(events.every(e=>!('reuseArtwork' in e)));
  b.close();
});
