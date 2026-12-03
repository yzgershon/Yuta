const {chromium}=require('playwright');const http=require('node:http');const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');const {StateStore}=require('../desktop/state.cjs');
(async()=>{
 const root=path.resolve(__dirname,'..'),dist=path.join(root,'dist'),dir=path.join(root,'artifacts/verification/shell');fs.mkdirSync(dir,{recursive:true});
 const server=http.createServer();
 // Isolated local fixture: no microphone, clipboard, device controls or native commands.
 server.removeAllListeners('request');server.on('request',(req,res)=>{const url=new URL(req.url,'http://localhost');const file=path.resolve(dist,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)));if(!file.startsWith(dist+path.sep)){res.writeHead(403).end();return;}try{res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:900,height:800},deviceScaleFactor:2});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  const initial=new StateStore(path.join(dir,'never-saved')).data;initial.settings.keepOpen=true;initial.settings.hiddenTabs=[];
  await page.addInitScript(state=>{let listeners=[],events=[];window.__fixture=(changes)=>{state={...state,...changes,settings:{...state.settings,...changes.settings}};listeners.forEach(fn=>fn(structuredClone(state)));};window.__ui=event=>events.forEach(fn=>fn(event));window.notch={getState:async()=>structuredClone(state),subscribe:fn=>{listeners.push(fn);return()=>listeners=listeners.filter(x=>x!==fn);},onUi:fn=>{events.push(fn);return()=>events=events.filter(x=>x!==fn);},command:async(name,args)=>{if(name==='settings.update')window.__fixture({settings:args});return{ok:true};}};},initial);
  await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.getByRole('button',{name:'Open Notch',exact:true}).waitFor();
  const flow={protocol:1,connected:true,ready:true,phase:'listening',text:'This is a display fixture, not a recorded transcript.',level:.2,elapsed:12,captureId:1,owner:'hotkey',hotkey:'Ctrl + Space',error:''};
  const receipts=[];
  const phases={listening:[326,98],processing:[260,60],complete:[304,60],cancelled:[234,60],error:[304,60]};
  for(const [phase,[width,height]] of Object.entries(phases)){
   await page.evaluate(data=>window.__fixture({flow:data}),{...flow,phase,error:phase==='error'?'Microphone permission is unavailable.':''});await page.waitForTimeout(500);
   const box=await page.locator('.island').boundingBox();assert.ok(Math.abs(box.width-width)<1&&Math.abs(box.height-height)<1,phase+' Flow bounds');assert.equal(await page.getByRole('tab',{name:/Flow/}).count(),0);assert.equal(await page.locator('.flow-surface').count(),1);
   receipts.push({phase,box});await page.screenshot({path:path.join(dir,`flow-${phase}.png`)});
  }
  await page.evaluate(()=>window.__fixture({flow:undefined}));await page.getByRole('button',{name:'Open Notch',exact:true}).click();await page.getByRole('tab',{name:'Home',exact:true}).waitFor();
  for(const position of['top','left','right']){
   await page.evaluate(position=>window.__fixture({settings:{position},layout:{side:position!=='top',edge:position,anchor:position==='top'?450:400,displayWidth:900,displayHeight:800}}),position);
   for(const tab of['Home','Controls','System stats','Clipboard','Focus timer','Weather','Teleprompter','Now playing']){
    await page.getByRole('tab',{name:tab,exact:true}).click();await page.waitForTimeout(500);const box=await page.locator('.island').boundingBox();assert.ok(box.x>=-1&&box.y>=-1&&box.x+box.width<=901&&box.y+box.height<=801,`${position}/${tab} fits viewport`);
    await page.screenshot({path:path.join(dir,`${position}-${tab.replaceAll(' ','-')}.png`)});receipts.push({position,tab,box});
   }
  }
  for(const position of['top','left','right']){
   await page.evaluate(position=>window.__fixture({settings:{position,shape:'bar'},layout:{side:position!=='top',edge:position,anchor:position==='top'?450:400,displayWidth:900,displayHeight:800}}),position);await page.waitForTimeout(500);const box=await page.locator('.island').boundingBox();assert.ok(box.x>=-1&&box.y>=-1&&box.x+box.width<=901&&box.y+box.height<=801,`${position} bar fits`);await page.screenshot({path:path.join(dir,`${position}-bar.png`)});
  }
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(dir,'results.json'),JSON.stringify({at:new Date().toISOString(),evidence:'headless renderer fixtures only; not Windows interaction',receipts,errors},null,2));console.log(JSON.stringify({views:receipts.length+3,errors}));
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exit(1);});
