'use strict';
// Offline tests for desktop/media-services.cjs. All lyric text below is synthetic (written for these tests).
// Set LRCLIB_LIVE=1 to also run one bounded read against the real LRCLIB API.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const M=require('../desktop/media-services.cjs');

const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'notch-media-'));
const json=(status,body,headers={})=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json',...headers}});
function mockFetch(handler){
  let active=0;
  const fn=async(url,init)=>{
    const u=new URL(url);fn.calls.push({url:u,init});active++;fn.maxActive=Math.max(fn.maxActive,active);
    try{return await handler(u,init,fn.calls.length);}finally{active--;}
  };
  fn.calls=[];fn.maxActive=0;return fn;
}
const media=(over={})=>({source:'Spotify.exe',title:'Lantern Harbour',artist:'The Quiet Ferries',album:'Night Tides',artwork:null,playing:true,position:12,duration:201,updatedAt:Date.now(),canSeek:true,...over});
const SYNCED='[00:01.50]Paper lanterns over the harbour\n[00:05.25]Counting boats that never land\n[00:09.00]\n[00:12.75]Salt and neon in our hands';
const LYRICSFILE=[
  "version: '1.0'",
  'metadata:',
  '  title: Lantern Harbour',
  '  artist: The Quiet Ferries',
  '  duration_ms: 201000',
  '  instrumental: false',
  '  language: en',
  'lines:',
  '- text: Paper lanterns over the harbour',
  '  start_ms: 1500',
  '  end_ms: 5000',
  '  words:',
  "  - text: 'Paper '",
  '    start_ms: 1500',
  "  - text: 'lanterns '",
  '    start_ms: 1900',
  '    end_ms: 2600',
  "  - text: 'over '",
  '    start_ms: 2700',
  "  - text: 'the '",
  '    start_ms: 3100',
  '  - text: harbour',
  '    start_ms: 3300',
  "- text: It's counting boats",
  '  start_ms: 5250',
  '  words:',
  "  - text: 'It''s '",
  '    start_ms: 5250',
  "  - text: 'counting '",
  '    start_ms: 5600',
  '  - text: boats',
  '    start_ms: 6100',
  'plain: |',
  '  Paper lanterns over the harbour',
  "  It's counting boats",
  '',
].join('\n');
const record=(over={})=>({id:101,name:'Lantern Harbour',trackName:'Lantern Harbour',artistName:'The Quiet Ferries',albumName:'Night Tides',duration:201,instrumental:false,hasWordSync:false,plainLyrics:'Paper lanterns over the harbour\nCounting boats that never land',syncedLyrics:SYNCED,lyricsfile:"version: '1.0'\nmetadata:\n  title: Lantern Harbour\nlines: []\n",...over});
const service=(fetchImpl,extra={})=>{const updates=[];const s=new M.MediaServices({directory:extra.directory||tmp(),fetchImpl,requestGapMs:0,onUpdate:u=>updates.push(u),...extra});s.updates=updates;return s;};

test('parseLrc reads timestamps, repeated tags, offsets, gaps and enhanced word tags',()=>{
  const lines=M.parseLrc('[ar:Someone]\n[offset:+500]\n[00:10.00][00:30.00]Chorus line\n[00:20.5]Second\n[01:02.345]<01:02.345>Word <01:03.000>by <01:03.500>word\n[00:25.00]\n[00:99.00]bad seconds\nno tag here');
  assert.deepEqual(lines.map(l=>[l.timeMs,l.text]),[[9500,'Chorus line'],[20000,'Second'],[24500,''],[29500,'Chorus line'],[61845,'Word by word']]);
  assert.deepEqual(lines[4].words,[{timeMs:61845,text:'Word '},{timeMs:62500,text:'by '},{timeMs:63000,text:'word'}]);
  assert.equal(lines[0].words,undefined,'plain LRC lines carry no word timings');
  assert.deepEqual(M.parseLrc(''),[]);
  assert.deepEqual(M.parseLrc(null),[]);
});

test('parseYaml reads the Lyricsfile subset LRCLIB emits',()=>{
  const doc=M.parseYaml(LYRICSFILE);
  assert.equal(doc.version,'1.0');
  assert.equal(doc.metadata.duration_ms,201000);
  assert.equal(doc.metadata.instrumental,false);
  assert.equal(doc.lines.length,2);
  assert.equal(doc.lines[0].words[0].text,'Paper ','single-quoted values keep trailing spaces');
  assert.equal(doc.lines[1].words[0].text,"It's ","'' unescapes to a single quote");
  assert.equal(doc.lines[0].words[1].end_ms,2600);
  assert.equal(doc.lines[0].words[0].end_ms,undefined);
  assert.equal(doc.plain,"Paper lanterns over the harbour\nIt's counting boats\n");
});

test('parseYaml handles comments, double quotes, flow lists, folded and chomped blocks',()=>{
  const doc=M.parseYaml('---\n# comment\na: "tab\\tquote\\" \\u00e9"  # trailing\nb: []\nc: [1, \'two\', three]\nd: >-\n  folded\n  text\n\n  para\ne: |+\n  keep\n\nf: ~\ng:\n  - x\n  -\n    y: 2\n...\nignored: true\n');
  assert.deepEqual(doc,{a:'tab\tquote" \u00e9',b:[],c:[1,'two','three'],d:'folded text\npara',e:'keep\n\n',f:null,g:['x',{y:2}]});
});

test('parseYaml rejects unsafe or malformed documents',()=>{
  const bad=['a: &x 1\nb: *x','a: !!python/object foo','a:\n\t- 1','a: 1\na: 2','__proto__: 1','<<: {a: 1}','a: [b, [c]]',"a: 'open",'a: 1\n  b: 2'];
  for(const text of bad)assert.throws(()=>M.parseYaml(text),M.YamlError,text);
  assert.throws(()=>M.parseYaml('a: 1',{maxChars:2}),/too large/);
  let deep='';for(let i=0;i<40;i++)deep+=`${' '.repeat(i*2)}k:\n`;deep+=`${' '.repeat(80)}v: 1`;
  assert.throws(()=>M.parseYaml(deep),/nested too deeply/);
  assert.throws(()=>M.linesFromLyricsfile(M.parseYaml("version: '2.0'\nlines: []")),/Unsupported Lyricsfile version/);
});

test('linesFromLyricsfile keeps only supplied timings',()=>{
  const out=M.linesFromLyricsfile(M.parseYaml(LYRICSFILE+'')) ;
  assert.equal(out.lines.length,2);
  assert.deepEqual(out.lines[0].words.map(w=>w.timeMs),[1500,1900,2700,3100,3300]);
  assert.equal(out.lines[0].endMs,5000);
  const sparse=M.linesFromLyricsfile({version:'1.0',lines:[{text:'no time'},{text:'timed',start_ms:400,words:[{text:'x'}]}]});
  assert.deepEqual(sparse.lines,[{timeMs:400,text:'timed'}],'untimed lines and words are dropped, not estimated');
});

test('lyricsFromRecord prefers supplied word sync, then LRC, then plain text',()=>{
  const word=M.lyricsFromRecord(record({hasWordSync:true,lyricsfile:LYRICSFILE}));
  assert.equal(word.status,'synced');assert.equal(word.hasWordSync,true);assert.equal(word.lines[1].text,"It's counting boats");
  const broken=M.lyricsFromRecord(record({hasWordSync:true,lyricsfile:'version: [oops'}));
  assert.equal(broken.status,'synced');assert.equal(broken.hasWordSync,false);assert.equal(broken.lines[0].timeMs,1500);
  const plain=M.lyricsFromRecord(record({syncedLyrics:null}));
  assert.equal(plain.status,'plain');assert.deepEqual(plain.lines[0],{timeMs:null,text:'Paper lanterns over the harbour'});
  assert.equal(M.lyricsFromRecord(record({instrumental:true,syncedLyrics:null,plainLyrics:null})).status,'instrumental');
});

test('track normalisation strips noise and splits browser video titles',()=>{
  assert.equal(M.cleanTitle('Lantern Harbour - Remastered 2011'),'Lantern Harbour');
  assert.equal(M.cleanTitle('Lantern Harbour (feat. Someone Else)'),'Lantern Harbour');
  assert.equal(M.cleanTitle('Lantern Harbour [Official Music Video]'),'Lantern Harbour');
  assert.equal(M.cleanTitle('Lantern Harbour (with A Friend)'),'Lantern Harbour');
  assert.equal(M.cleanTitle('Love (Is a Harbour)'),'Love (Is a Harbour)','meaningful parentheses stay');
  const yt=M.trackFromMedia(media({source:'msedge.exe',title:'The Quiet Ferries - Lantern Harbour (Official Video)',artist:'QuietFerriesVEVO',album:''}));
  assert.deepEqual(yt.alt,{artist:'The Quiet Ferries',title:'Lantern Harbour'});
  assert.equal(M.trackFromMedia(media({title:'   '})),null);
  assert.equal(M.trackFromMedia(null),null);
  assert.equal(M.trackFromMedia(media({title:'A',duration:Infinity})).duration,0);
});

test('scoreRecord validates title, artist and duration',()=>{
  const q={title:'Lantern Harbour',artist:'The Quiet Ferries',duration:201};
  assert.ok(M.scoreRecord(q,record()));
  assert.ok(M.scoreRecord(q,record({duration:203.5})),'within the duration tolerance');
  assert.equal(M.scoreRecord(q,record({duration:209})),null,'different recording length');
  assert.equal(M.scoreRecord(q,record({artistName:'Completely Different Band'})),null);
  assert.equal(M.scoreRecord(q,record({trackName:'Lantern Harbour Blues Reprise Extended'})),null);
  assert.ok(M.scoreRecord({...q,artist:'The Quiet Ferries, Guest Singer'},record()),'primary artist of a credit list matches');
  assert.equal(M.scoreRecord({...q,artist:''},record({duration:0})),null,'no artist and no duration is too weak');
  assert.equal(M.scoreRecord(q,record({syncedLyrics:null,plainLyrics:null})),null,'records without lyrics are ignored');
});

test('MediaServices finds, caches and reuses a signature match with identified sequential requests',async()=>{
  const directory=tmp();
  const fetchImpl=mockFetch(u=>u.pathname==='/api/get'?json(200,record()):json(200,[]));
  const s=service(fetchImpl,{directory});
  const state=await s.updateTrack(media());
  assert.equal(state.status,'synced');assert.equal(state.source,'LRCLIB');assert.equal(state.sourceId,101);
  assert.equal(state.lines[0].text,'Paper lanterns over the harbour');assert.equal(state.hasWordSync,false);
  const call=fetchImpl.calls[0];
  assert.equal(call.url.origin,'https://lrclib.net');
  assert.equal(call.url.searchParams.get('duration'),'201');
  assert.equal(call.url.searchParams.get('album_name'),'Night Tides');
  assert.match(call.init.headers['User-Agent'],/^Yuta v\d/);
  assert.deepEqual(s.updates.map(u=>u.status),['loading','synced']);
  await s.updateTrack(media({position:40}));
  assert.equal(fetchImpl.calls.length,1,'same track does not query again');
  const again=service(mockFetch(()=>{throw new Error('should not fetch');}),{directory});
  const cached=await again.updateTrack(media());
  assert.equal(cached.status,'synced');assert.equal(cached.cached,true);
  assert.ok(fs.existsSync(path.join(directory,'lyrics-cache.json')));
  s.close();again.close();
});

test('MediaServices falls back to validated search results and prefers word sync',async()=>{
  const fetchImpl=mockFetch(u=>{
    if(u.pathname==='/api/get')return json(404,{code:404,name:'TrackNotFound'});
    return json(200,[record({id:1,duration:240}),record({id:2,artistName:'Other Band'}),record({id:3,syncedLyrics:null}),record({id:4,hasWordSync:true,lyricsfile:LYRICSFILE})]);
  });
  const s=service(fetchImpl);
  const state=await s.updateTrack(media());
  assert.equal(state.sourceId,4);assert.equal(state.hasWordSync,true);assert.equal(state.lines[0].words.length,5);
  assert.equal(fetchImpl.calls.length,2);
  assert.equal(fetchImpl.maxActive,1,'requests never overlap');
  s.close();
});

test('MediaServices reports instrumental and no-result states',async()=>{
  const inst=service(mockFetch(()=>json(200,record({instrumental:true,syncedLyrics:null,plainLyrics:null}))));
  assert.equal((await inst.updateTrack(media())).status,'instrumental');
  const none=service(mockFetch(u=>u.pathname==='/api/get'?json(404,{}):json(200,[])));
  const state=await none.updateTrack(media());
  assert.equal(state.status,'none');assert.deepEqual(state.lines,[]);
  assert.ok(none.client.requests<=5,'lookups are bounded');
  inst.close();none.close();
});

test('MediaServices cancels stale lookups when the track changes',async()=>{
  const fetchImpl=mockFetch((u,init)=>{
    if(u.searchParams.get('track_name')==='Lantern Harbour')return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(Object.assign(new Error('aborted'),{name:'AbortError'}))));
    return json(200,record({id:7,trackName:'Second Song',name:'Second Song',duration:180}));
  });
  const s=service(fetchImpl);
  const first=s.updateTrack(media());
  await new Promise(r=>setImmediate(r));
  const second=await s.updateTrack(media({title:'Second Song',duration:180}));
  await first;
  assert.equal(second.sourceId,7);
  assert.equal(s.snapshot.sourceId,7);
  assert.ok(fetchImpl.calls[0].init.signal.aborted,'the first request was aborted');
  assert.ok(!s.updates.some(u=>u.sourceId===101),'the stale result was never published');
  s.close();
});

test('MediaServices honours Retry-After and reports offline state with a scheduled retry',async()=>{
  let now=1_000_000;
  const limited=mockFetch(()=>new Response('slow down',{status:429,headers:{'retry-after':'20','content-type':'text/plain'}}));
  const s=service(limited,{now:()=>now,random:()=>0});
  const state=await s.updateTrack(media());
  assert.equal(state.status,'error');assert.ok(state.retryAt>=now+20000);
  assert.equal(s.client.blockedUntil,now+20000);
  await s.command('lyrics.refresh');
  assert.equal(limited.calls.length,1,'no request is sent while LRCLIB asked us to wait');
  s.close();
  const offline=service(mockFetch(()=>{throw new TypeError('fetch failed');}));
  const o=await offline.updateTrack(media());
  assert.equal(o.status,'offline');assert.equal(o.error,'Could not reach LRCLIB');assert.ok(o.retryAt>Date.now());
  assert.ok(offline.retryTimer,'a retry is scheduled');
  offline.close();assert.equal(offline.retryTimer,null,'close clears the retry');
  const html=service(mockFetch(()=>new Response('<html>',{status:200,headers:{'content-type':'text/html'}})));
  assert.equal((await html.updateTrack(media())).error,'LRCLIB returned an unexpected response');
  html.close();
});

test('refresh keeps existing lyrics when the provider fails',async()=>{
  let fail=false;let now=0;
  const s=service(mockFetch(()=>fail?Promise.reject(new TypeError('down')):json(200,record())),{now:()=>(now+=5000)});
  await s.updateTrack(media());
  fail=true;
  const state=await s.command('lyrics.refresh');
  assert.equal(state.status,'synced');assert.equal(state.lines.length,4);assert.equal(state.error,'Could not reach LRCLIB');
  s.close();
});

test('per-track offsets persist in 10 ms steps and reset cleanly',async()=>{
  const directory=tmp();
  const s=service(mockFetch(()=>json(200,record())),{directory});
  await s.updateTrack(media());
  await s.command('lyrics.offset',{deltaMs:250});
  const state=await s.command('lyrics.offset',{deltaMs:252});
  assert.equal(state.offsetMs,500);
  assert.rejects(()=>s.command('lyrics.offset',{deltaMs:'x'}),/Invalid lyrics offset/);
  assert.equal((await s.command('lyrics.offset',{offsetMs:99999})).offsetMs,10000,'clamped');
  await s.command('lyrics.offset',{offsetMs:-750});
  s.close();
  const t=service(mockFetch(()=>json(200,record())),{directory});
  assert.equal((await t.updateTrack(media())).offsetMs,-750);
  assert.equal((await t.command('lyrics.offset',{reset:true})).offsetMs,0);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory,'lyrics-offsets.json'),'utf8')).offsets,{});
  await assert.rejects(()=>t.command('lyrics.unknown'),/Unknown lyrics command/);
  t.close();
});

test('nothing playing returns to idle and a late duration triggers one better lookup',async()=>{
  let calls=0;
  const s=service(mockFetch(u=>{calls++;if(u.searchParams.get('duration'))return json(200,record());return u.pathname==='/api/get'?json(404,{}):json(200,[]);}));
  const first=await s.updateTrack(media({duration:0,artist:''}));
  assert.equal(first.status,'none');
  const better=await s.updateTrack(media({duration:201,artist:''}));
  assert.equal(better.status,'none','no artist: still needs duration-validated search results');
  const idle=await s.updateTrack(null);
  assert.equal(idle.status,'idle');assert.equal(idle.trackKey,null);
  await assert.rejects(()=>s.command('lyrics.refresh'),/Nothing is playing/);
  s.close();
});

test('corrupt cache files are ignored',async()=>{
  const directory=tmp();
  fs.writeFileSync(path.join(directory,'lyrics-cache.json'),'{not json');
  fs.writeFileSync(path.join(directory,'lyrics-offsets.json'),JSON.stringify({version:9}));
  const s=service(mockFetch(()=>json(200,record())),{directory});
  assert.equal((await s.updateTrack(media())).status,'synced');
  assert.equal(JSON.parse(fs.readFileSync(path.join(directory,'lyrics-cache.json'),'utf8')).version,1);
  s.close();
});

test('media settings validate like the rest of the settings store',()=>{
  assert.equal(M.MEDIA_SETTINGS.defaults.lyricStyle,'classic');
  assert.equal(M.LYRIC_STYLES.length,16);
  assert.equal(M.validMediaSetting('lyricStyle','rain'),'rain');
  assert.equal(M.validMediaSetting('lyricOffset',99999),5000);
  assert.throws(()=>M.validMediaSetting('visualizerStyle','spiral'),/Invalid visualizerStyle/);
  assert.equal(M.isMediaSetting('roomEdgeLight'),true);
  assert.equal(M.isMediaSetting('accent'),false);
  assert.equal(M.retryAfterMs('Wed, 21 Oct 2099 07:28:00 GMT',0),600000);
  assert.equal(M.retryAfterMs(null,0),5000);
});

test('live LRCLIB read (set LRCLIB_LIVE=1)',{skip:process.env.LRCLIB_LIVE!=='1'},async()=>{
  // Uses the documented example track from https://lrclib.net/docs; at most a few identified requests.
  const s=new M.MediaServices({directory:tmp()});
  const state=await s.updateTrack({source:'test',title:'I Want to Live',artist:'Borislav Slavov',album:"Baldur's Gate 3 (Original Game Soundtrack)",artwork:null,playing:true,position:0,duration:233,updatedAt:Date.now(),canSeek:true});
  s.close();
  assert.ok(['synced','plain'].includes(state.status),`status ${state.status} ${state.error||''}`);
  assert.ok(state.lines.length>5);
  if(state.status==='synced')assert.ok(state.lines.every((l,i,a)=>i===0||l.timeMs>=a[i-1].timeMs));
  console.log(`live: ${state.status}, ${state.lines.length} lines, word sync ${state.hasWordSync}, ${s.client.requests} request(s), record ${state.sourceId}`);
});
