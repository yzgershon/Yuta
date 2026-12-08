'use strict';
// Isolated fixtures: no account tokens, real microphone, system mutations or agent replies.
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {StateStore}=require('../desktop/state.cjs');
(async()=>{
 const root=path.resolve(__dirname,'..'),dist=path.join(root,'dist'),out=path.join(root,'artifacts/verification/lean');fs.mkdirSync(out,{recursive:true});
 const server=http.createServer((req,res)=>{const relative=new URL(req.url,'http://local').pathname;const file=path.resolve(dist,'.'+(relative==='/'?'/index.html':relative));if(!file.startsWith(dist+path.sep))return res.writeHead(403).end();try{res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1000,height:750},deviceScaleFactor:2});const errors=[],views=[];page.on('pageerror',e=>errors.push(e.message));
 const state=new StateStore(path.join(out,'unused')).data;state.settings.keepOpen=true;state.darch={status:'connected',message:'',snapshot:{tabs:['today','assignments','calendar','focus','grades'].map(id=>({id,available:true}))},clockOffset:0};state.audio={volume:30,muted:false,output:'Fixture headphones',devices:[{id:'test',name:'Fixture headphones',active:true}],levels:Array(24).fill(0)};state.privacy={camera:false,microphone:false};state.gatedspace={status:'connected'};
 await page.addInitScript(initial=>{let state=initial;const updates=[],events=[],levels=[];window.__calls=[];window.__fixture=changes=>{state={...state,...changes,settings:{...state.settings,...changes.settings}};updates.forEach(fn=>fn(structuredClone(state)));};window.__ui=e=>events.forEach(fn=>fn(e));window.__levels=(data,voice)=>levels.forEach(fn=>fn(data,voice));window.notch={getState:async()=>structuredClone(state),subscribe:fn=>{updates.push(fn);return()=>{};},subscribeLevels:fn=>{levels.push(fn);return()=>{const i=levels.indexOf(fn);if(i>=0)levels.splice(i,1);};},onUi:fn=>{events.push(fn);return()=>{const i=events.indexOf(fn);if(i>=0)events.splice(i,1);};},command:async(name,args)=>{window.__calls.push({name,args});if(name==='settings.update')window.__fixture({settings:args});return{ok:true,data:name==='darch.frame'?{url:'https://darch-rho.vercel.app/yuta#dt.'+'a'.repeat(32)+'.'+'b'.repeat(43)}:null};}};},state);
 await page.route('https://darch-rho.vercel.app/yuta',route=>route.fulfill({contentType:'text/html',body:`<html><body style="background:#0c0a12;color:white;font:14px system-ui"><button id="draft">Retained draft: 0</button><button id="assignments">Assignments</button><p id="section">today</p><script>document.querySelector('#assignments').onclick=()=>{document.querySelector('#section').textContent='assignments';parent.postMessage({source:'darch-yuta',type:'section',section:'assignments'},'*');};let count=0;document.querySelector('#draft').onclick=()=>document.querySelector('#draft').textContent='Retained draft: '+(++count);window.addEventListener('message',e=>{if(e.data.type==='section')document.querySelector('#section').textContent=e.data.section;});parent.postMessage({source:'darch-yuta',type:'ready'},'*');</script></body></html>`}));
 const capture=async name=>{await page.waitForTimeout(500);await page.screenshot({path:path.join(out,name+'.png')});views.push(name);};
 try{
  await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.getByRole('button',{name:'Open Notch',exact:true}).click();
  assert.deepEqual(await page.getByRole('tab').evaluateAll(items=>items.map(e=>e.getAttribute('aria-label'))),['Home','Darch','Now playing','Notifications']);
  await page.waitForTimeout(600);
  const rail=page.getByRole('tablist',{name:'Notch panels'});
  const tabOrder=state.settings.tabOrder.filter(tab=>tab!=='shelf');
  for(const count of [1,4,5,tabOrder.length]){
   await page.evaluate(hiddenTabs=>window.__fixture({settings:{hiddenTabs}}),tabOrder.slice(count));
   await page.waitForFunction(n=>document.querySelectorAll('.notch-tabs [role=tab]').length===n,count);
   const geometry=await rail.evaluate(el=>{
    const header=el.closest('header').getBoundingClientRect(),rect=el.getBoundingClientRect();
    return {offset:header.right-rect.right,buttons:[...el.querySelectorAll('button')].map(btn=>({
     label:btn.getAttribute('aria-label'),text:btn.textContent.trim(),w:btn.offsetWidth,h:btn.offsetHeight,
     radius:parseFloat(getComputedStyle(btn).borderRadius)
    }))};
   });
   assert.ok(geometry.offset>=-1&&geometry.offset<28,'Tab rail stays inside the right edge for '+count+' tabs');
   assert.ok(geometry.buttons.every(btn=>btn.label&&!btn.text&&btn.w===btn.h&&btn.radius>=btn.w/2),'Circular named icons for '+count+' tabs');
  }
  await page.evaluate(hiddenTabs=>window.__fixture({settings:{hiddenTabs,batteryPercent:false},stats:{battery:86,charging:true}}),state.settings.hiddenTabs);
  assert.equal(await page.locator('.battery-short').innerText(),'');
  assert.equal(await page.locator('.battery-short .battery-ring').count(),1);
  await page.evaluate(()=>window.__ui({type:'settings'}));
  await page.getByRole('switch',{name:'Battery percentage',exact:true}).click();
  await page.evaluate(()=>window.__ui({type:'closeSettings'}));
  assert.equal(await page.locator('.battery-short').innerText(),'86%');
  assert.equal(await page.getByRole('button',{name:'Quick launch',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Tools',exact:true}).locator('svg.lucide-wrench').count(),1);
  assert.equal(await page.getByRole('button',{name:'Open Now widget',exact:true}).locator('svg.lucide-picture-in-picture2').count(),1);
  await page.getByRole('tab',{name:'Now playing',exact:true}).click();
  await page.evaluate(()=>window.__ui({type:'settings'}));
  await page.getByRole('button',{name:'Tools',exact:true}).click();
  await page.getByRole('switch',{name:'Show Now playing',exact:true}).click();
  await page.evaluate(()=>window.__ui({type:'closeSettings'}));
  await page.waitForFunction(()=>document.querySelector('[role=tab][aria-label=Home]')?.getAttribute('aria-selected')==='true');
  assert.equal(await page.getByRole('tab',{name:'Now playing',exact:true}).count(),0);
  await page.evaluate(hiddenTabs=>window.__fixture({settings:{hiddenTabs}}),state.settings.hiddenTabs);
  await capture('home');
  await page.evaluate(()=>window.__fixture({quickApps:[{id:'one',name:'Fixture app',icon:null,available:true},null,null,null,null,null]}));await page.getByRole('button',{name:'Edit pinned apps',exact:true}).click();await page.locator('.yh-apps.is-editing').waitFor();await page.evaluate(()=>window.__fixture({quickApps:[]}));await page.locator('.yh-apps.is-editing').waitFor({state:'detached'});assert.equal(await page.getByRole('button',{name:'Edit pinned apps',exact:true}).isDisabled(),true,'Removing the final app exits edit mode');
  await page.getByRole('tab',{name:'Darch',exact:true}).click();await page.waitForTimeout(650);const frame=page.frameLocator('iframe[title=Darch]');await frame.locator('#draft').click();await frame.getByText('Retained draft: 1',{exact:true}).waitFor();await frame.getByRole('button',{name:'Assignments',exact:true}).click();await frame.locator('#section').getByText('assignments',{exact:true}).waitFor();
  await page.getByRole('tab',{name:'Now playing',exact:true}).click();await capture('media-empty');await page.getByRole('tab',{name:'Darch',exact:true}).click();await frame.getByText('Retained draft: 1',{exact:true}).waitFor();assert.equal((await page.evaluate(()=>window.__calls)).filter(c=>c.name==='darch.frame').length,1,'Tab changes preserve the original embedded workspace');
  await page.evaluate(()=>window.__fixture({settings:{keepOpen:false}}));await frame.locator('body').evaluate(()=>parent.postMessage({source:'darch-yuta',type:'dialog',open:true},'*'));await page.waitForTimeout(50);await page.evaluate(()=>window.__ui({type:'collapse'}));assert.equal(await page.getByRole('tab',{name:'Darch',exact:true}).isVisible(),true,'Active Darch dialog protects against hover collapse');
  await frame.locator('body').evaluate(()=>parent.postMessage({source:'darch-yuta',type:'dialog',open:false},'*'));await page.waitForTimeout(50);await page.evaluate(()=>window.__ui({type:'collapse'}));await page.getByRole('button',{name:'Open Notch',exact:true}).waitFor();
  assert.equal(await page.getByRole('tab',{name:'Darch',exact:true}).count(),0,'Closing the Darch dialog releases the collapse hold');
  // The unpinned collapse case is complete. Restore the initial layout fixture
  // before testing unrelated controls: tab-width transitions can move the notch
  // away from a stationary pointer while Playwright waits for a stable target.
  await page.evaluate(()=>window.__fixture({settings:{keepOpen:true}}));
  await page.getByRole('button',{name:'Open Notch',exact:true}).click();await frame.getByText('Retained draft: 1',{exact:true}).waitFor();
  await page.evaluate(()=>window.dispatchEvent(new MessageEvent('message',{origin:'https://foreign.invalid',source:window,data:{source:'darch-yuta',type:'open',section:'today'}})));assert.equal((await page.evaluate(()=>window.__calls)).some(c=>c.name==='darch.open'),false,'Untrusted messages cannot launch Chrome');await capture('darch-retained-fixture');
  await page.getByRole('tab',{name:'Home',exact:true}).click();await page.getByRole('button',{name:'Tools',exact:true}).click();await capture('tools');const menu=await page.locator('.yuta-tools-menu').boundingBox(),island=await page.locator('.island').boundingBox();assert.ok(menu.y+menu.height<=island.y+island.height+1,'Tools fit inside compact Home');
  await page.getByRole('dialog',{name:'Tools'}).getByRole('button',{name:'Teleprompter',exact:true}).click();await page.getByRole('button',{name:'Follow my voice',exact:true}).click();await page.getByRole('button',{name:'Start',exact:true}).click();await page.waitForTimeout(600);assert.equal((await page.getByRole('slider').inputValue()),'0','Voice-follow does not scroll in silence');
  for(let i=0;i<12;i++){await page.evaluate(()=>window.__levels(Array(24).fill(0),.1));await page.waitForTimeout(50);}assert.ok(Number(await page.getByRole('slider').inputValue())>0,'Voice energy advances the script');await page.getByRole('button',{name:'Pause',exact:true}).click();assert.equal((await page.evaluate(()=>window.__calls)).filter(c=>c.name==='teleprompter.voice').at(-1).args.enabled,false,'Pause releases the input stream');await capture('teleprompter-voice');
  await page.evaluate(()=>window.__ui({type:'forceCollapse'}));await page.evaluate(()=>window.__fixture({flow:{connected:true,ready:true,phase:'listening',text:'',level:.34,elapsed:4,captureId:1,owner:'hotkey',hotkey:'Ctrl + Space',error:''}}));await capture('flow-listening');const transient=await page.evaluate(()=>{const root=document.querySelector('.island').getBoundingClientRect(),clip=document.querySelector('.island-clip');return {scroll:clip.scrollTop,parts:[...document.querySelectorAll('.flow-header,.flow-voice,.flow-surface p')].map(e=>{const r=e.getBoundingClientRect();return r.top>=root.top&&r.left>=root.left&&r.right<=root.right+1&&r.bottom<=root.bottom;})};});assert.equal(transient.scroll,0,'Transient surfaces cannot inherit scrolling from a previous panel');assert.ok(transient.parts.every(Boolean),'Flow content stays inside its notch');
  await page.evaluate(()=>window.__fixture({flow:null,hud:{kind:'volume',value:46,label:'Headphones',muted:false,expires:Date.now()+30000}}));await capture('volume-glow');
  const request={id:'fixture-pending',sessionId:'fixture',provider:'claude',kind:'question',tool:'',detail:'',expires:Date.now()+60000,alwaysLabel:null,questions:[{header:'Output',question:'Which output should we produce?',multiSelect:false,options:[{label:'Desktop app',description:'Use the native app.'}]}]};
  await page.evaluate(request=>{window.__ui({type:'avoidance',value:true});window.__fixture({hud:null,agents:{sessions:[],requests:[request],providers:{claude:'connected'},observing:true,error:''}});},request);await page.waitForTimeout(600);assert.equal(Math.round((await page.locator('.island').boundingBox()).height),4,'Agent requests do not undo browser avoidance');
  await page.evaluate(()=>window.__ui({type:'avoidance',value:false}));await capture('agent-brief-preview');assert.equal(Math.round((await page.locator('.island').boundingBox()).height),68);assert.equal(await page.getByRole('radio').count(),0,'Preview contains no approval controls');
  await page.evaluate(()=>window.__ui({type:'expand',value:'hover'}));await page.waitForTimeout(100);assert.ok(await page.locator('.agent-peek').isVisible(),'Hover cannot replace the Review target with Home');
  const wheelBefore=(await page.evaluate(()=>window.__calls)).filter(c=>c.name==='hud.adjust').length;await page.locator('.agent-peek').hover();await page.mouse.wheel(0,120);await page.waitForTimeout(100);assert.equal((await page.evaluate(()=>window.__calls)).filter(c=>c.name==='hud.adjust').length,wheelBefore,'Scrolling an agent preview does not change volume');
  await page.evaluate(()=>window.__fixture({hud:{kind:'volume',value:42,label:'Fixture headphones',muted:false,expires:Date.now()+2000}}));await page.locator('.system-hud').waitFor();assert.equal(await page.locator('.agent-peek').count(),0,'Hardware feedback takes priority');await page.evaluate(()=>window.__fixture({hud:null}));await page.locator('.agent-peek').waitFor();
  await page.getByRole('button',{name:'Review',exact:true}).click();await page.getByRole('radio').first().waitFor();await capture('agent-review');
  await page.evaluate(()=>window.__ui({type:'forceCollapse'}));await page.waitForTimeout(600);assert.equal(await page.locator('.agent-peek').count(),0,'Review consumes its brief preview');await page.waitForTimeout(4600);assert.ok((await page.locator('.island').boundingBox()).height<=40,'Agent preview expires while request remains in the agent panel');
  await page.evaluate(()=>window.__ui({type:'expand'}));await page.getByRole('tab',{name:'Home',exact:true}).waitFor();
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({at:new Date().toISOString(),evidence:'Isolated renderer fixtures, simulated Darch and microphone levels only',views,tabCounts:[1,4,5,tabOrder.length],errors},null,2));console.log(JSON.stringify({views,tabCounts:[1,4,5,tabOrder.length],errors}));
 }catch(e){await page.screenshot({path:path.join(out,'failure.png')});throw e;}finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
