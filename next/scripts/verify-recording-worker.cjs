// Synthetic canvas + oscillator fixture. Does not capture a real screen or microphone.
const{chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=path.join(root,'artifacts/verification/recording'),assets=path.join(root,'desktop/capture');fs.mkdirSync(dir,{recursive:true});
 const server=http.createServer((req,res)=>{const filename=req.url==='/worker.js'?'worker.js':'worker.html';res.setHeader('content-type',filename.endsWith('.js')?'application/javascript':'text/html');res.end(fs.readFileSync(path.join(assets,filename)));});await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({channel:'msedge',headless:true,args:['--autoplay-policy=no-user-gesture-required']});
 try{
  for(const region of[null,{x:40,y:30,width:160,height:100}]){
   const page=await browser.newPage();const chunks=[],states=[];let stop;
   await page.exposeFunction('collectChunk',bytes=>{chunks.push(Buffer.from(bytes));});await page.exposeFunction('collectStatus',data=>states.push(data));
   await page.addInitScript(region=>{
    const stream=()=>{const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const ctx=canvas.getContext('2d');let n=0;setInterval(()=>{ctx.fillStyle='#121220';ctx.fillRect(0,0,320,180);ctx.fillStyle='#b6b8df';ctx.fillRect((n++*4)%260,50,60,50);},33);const media=canvas.captureStream(30),audio=new AudioContext(),tone=audio.createOscillator(),gain=audio.createGain(),dest=audio.createMediaStreamDestination();gain.gain.value=.015;tone.frequency.value=220;tone.connect(gain).connect(dest);tone.start();void audio.resume();media.addTrack(dest.stream.getAudioTracks()[0]);return media;};
    navigator.mediaDevices.getDisplayMedia=async()=>stream();navigator.mediaDevices.getUserMedia=async()=>{throw new Error('A real microphone must never be opened in this fixture');};
    window.capture={config:async()=>({systemAudio:true,microphone:false,region,displayWidth:320,displayHeight:180}),chunk:async bytes=>window.collectChunk([...new Uint8Array(bytes)]),status:window.collectStatus,onStop:fn=>window.stopFixture=fn};
   },region);
   await page.goto(`http://127.0.0.1:${server.address().port}/worker.html`);const deadline=Date.now()+10000;while(!states.some(s=>s.type==='started')){if(states.some(s=>s.type==='error'))throw new Error(JSON.stringify(states));if(Date.now()>deadline)throw new Error('Recorder fixture did not start');await page.waitForTimeout(100);}
   await page.waitForTimeout(2300);await page.evaluate(()=>window.stopFixture());while(!states.some(s=>s.type==='stopped')){if(Date.now()>deadline)throw new Error('Recorder fixture did not stop');await page.waitForTimeout(50);}
   const file=path.join(dir,region?'area.webm':'screen.webm'),buffer=Buffer.concat(chunks);assert.ok(buffer.length>1000);assert.equal(buffer.subarray(0,4).toString('hex'),'1a45dfa3');fs.writeFileSync(file,buffer);
   // Decode the exported bytes through Chromium rather than trusting the recorder callback.
   const result=await page.evaluate(async({base64})=>{const blob=new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],{type:'video/webm'}),url=URL.createObjectURL(blob),video=document.createElement('video');video.muted=true;video.src=url;await new Promise((resolve,reject)=>{video.onloadeddata=resolve;video.onerror=()=>reject(new Error('Exported WebM did not decode'));});await video.play();const output={width:video.videoWidth,height:video.videoHeight,ready:video.readyState};video.pause();URL.revokeObjectURL(url);return output;},{base64:buffer.toString('base64')});assert.equal(result.width,region?160:320);assert.equal(result.height,region?100:180);
   fs.writeFileSync(file+'.json',JSON.stringify({at:new Date().toISOString(),source:'synthetic canvas plus oscillator, no device capture',bytes:buffer.length,chunks:chunks.length,states,decode:result},null,2));console.log(JSON.stringify({file:path.basename(file),...result,bytes:buffer.length}));await page.close();
  }
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exit(1);});
