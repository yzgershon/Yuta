'use strict';
// Darch host placement (B3) and dialog-hold (L2) regression on a built renderer.
// Isolated fixture: fake native bridge plus a stub Darch page. No Darch account, network, desktop or system changes.
// Usage: node scripts/verify-darch-layout.cjs [--dist <built renderer dir>] [--out <artifact dir>]
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {StateStore}=require('../desktop/state.cjs');
const root=path.resolve(__dirname,'..');
const option=(name,fallback)=>{const i=process.argv.indexOf(name);return i>0&&process.argv[i+1]?path.resolve(process.argv[i+1]):fallback;};
const dist=option('--dist',path.join(root,'dist')),out=option('--out',path.join(root,'artifacts/verification/darch-layout'));
const VIEWPORT={width:1100,height:800},SETTLE=900,TOLERANCE=1;
const stub='<!doctype html><html><head><style>html,body{margin:0;height:100%;background:#0c0a12;color:#f7f4ff;font:13px system-ui}body{box-sizing:border-box;box-shadow:inset 0 0 0 2px #c4a5ef;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px}</style></head><body><button id="draft">Retained draft: 0</button><p id="doc"></p><script>let count=0;const draft=document.getElementById("draft");draft.onclick=()=>{draft.textContent="Retained draft: "+(++count);};window.__send=m=>parent.postMessage(Object.assign({source:"darch-yuta"},m),"*");document.getElementById("doc").textContent="Document "+Math.random().toString(36).slice(2,8);window.__send({type:"ready"});</script></body></html>';

// Runs in the page. Host rect against the live panel body (content box, except the top padding, which the Darch card uses).
function installProbe(){
 window.__darchGeometry=()=>{
  const rect=e=>{const r=e.getBoundingClientRect();return{x:r.left,y:r.top,r:r.right,b:r.bottom};};
  const host=document.querySelector('.darch-host'),clip=document.querySelector('.island-clip'),content=document.querySelector('.island-clip>.expanded-content'),body=content?.querySelector('.panel-body');
  if(!host||!clip||!body)return null;
  const p=v=>parseFloat(v)||0,cs=getComputedStyle(clip),bs=getComputedStyle(body),c=rect(clip),b=rect(body),h=rect(host),k=(c.r-c.x)/p(cs.width);
  const expected={x:b.x+(p(bs.borderLeftWidth)+p(bs.paddingLeft))*k,y:b.y+p(bs.borderTopWidth)*k,r:b.r-(p(bs.borderRightWidth)+p(bs.paddingRight))*k,b:b.b-(p(bs.borderBottomWidth)+p(bs.paddingBottom))*k};
  return {clip:c,body:b,host:h,scale:k,expected,delta:Math.max(...['x','y','r','b'].map(key=>Math.abs(h[key]-expected[key]))),visible:getComputedStyle(host).visibility==='visible'};
 };
}

(async()=>{
 assert.ok(fs.existsSync(path.join(dist,'index.html')),`No built renderer at ${dist}`);fs.mkdirSync(out,{recursive:true});
 const server=http.createServer((req,res)=>{const relative=new URL(req.url,'http://local').pathname;const file=path.resolve(dist,'.'+(relative==='/'?'/index.html':relative));if(!file.startsWith(dist+path.sep))return res.writeHead(403).end();try{res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({channel:'msedge',headless:true});const failures=[],report={at:new Date().toISOString(),dist,viewport:VIEWPORT,cases:[],tracking:[],dialog:[],errors:[],failures};
 const expect=(ok,category,message)=>{if(!ok)failures.push(`[${category}] ${message}`);return ok;};
 try{
  const page=await browser.newPage({viewport:VIEWPORT,deviceScaleFactor:1.5});page.on('pageerror',e=>report.errors.push(e.message));
  const state=new StateStore(path.join(out,'unused-state')).data;Object.assign(state.settings,{keepOpen:true,hover:false});
  const connected={status:'connected',message:'',snapshot:{tabs:['today','assignments','calendar','focus','grades'].map(id=>({id,available:true}))},clockOffset:0};state.darch=connected;
  const base={position:'top',shape:'notch',scale:1,hiddenTabs:state.settings.hiddenTabs,barThickness:state.settings.barThickness,barLength:state.settings.barLength};
  await page.addInitScript(initial=>{let state=initial;const updates=[],events=[];window.__calls=[];
   window.__fixture=changes=>{state={...state,...changes,settings:{...state.settings,...(changes.settings||{})}};updates.forEach(fn=>fn(structuredClone(state)));};
   window.__ui=e=>events.forEach(fn=>fn(e));
   window.notch={getState:async()=>structuredClone(state),subscribe:fn=>{updates.push(fn);return()=>{};},subscribeLevels:()=>()=>{},onUi:fn=>{events.push(fn);return()=>{const i=events.indexOf(fn);if(i>=0)events.splice(i,1);};},
    command:async(name,args)=>{window.__calls.push(name);if(name==='settings.update')window.__fixture({settings:args});return{ok:true,data:name==='darch.frame'?{url:'https://darch-sepia.vercel.app/yuta#dt.'+'a'.repeat(32)+'.'+'b'.repeat(43)}:null};}};
  },state);
  await page.addInitScript(installProbe);
  await page.route('https://darch-sepia.vercel.app/yuta',route=>route.fulfill({contentType:'text/html',body:stub}));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.waitForSelector('.island');
  const header=()=>page.locator('.island-clip>.expanded-content .notch-header');
  const tab=name=>header().getByRole('tab',{name,exact:true});
  // Preserve the real pointer assertion. A failure can be collapse or movement,
  // not necessarily an overlay; capture the actual error before continuing.
  const press=async(name,label)=>{
   try{await tab(name).click({timeout:4000});}
   catch(error){
    const geometry=await page.evaluate(()=>({
     island:document.querySelector('.island')?.className,
     bounds:document.querySelector('.island')?.getBoundingClientRect().toJSON(),
     tabs:[...document.querySelectorAll('.notch-header [role=tab]')].map(element=>{
      const rect=element.getBoundingClientRect(),hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
      return {label:element.getAttribute('aria-label'),rect:rect.toJSON(),hit:hit?.outerHTML.slice(0,400)};
     })
    }));
    (report.clickFailures??=[]).push({name,label,error:error.stack||String(error),geometry});
    expect(false,'host',`${label}: ${name} pointer click failed: ${error.message.split('\n')[0]}`);
    await page.evaluate(value=>window.__ui({type:'selectTab',value}),name.toLowerCase());
   }
  };
  const darch=()=>page.frames().find(f=>f.url().startsWith('https://darch-sepia.vercel.app/'));
  const waitReady=async()=>{await page.waitForFunction(()=>{const f=document.querySelector('.darch-host iframe');return f&&!document.querySelector('.darch-host .darch-loading');},null,{timeout:10000});};
  const docId=()=>darch().evaluate(()=>document.getElementById('doc').textContent);
  const draftText=()=>darch().evaluate(()=>document.getElementById('draft').textContent);
  const markFrame=()=>page.evaluate(()=>{document.querySelector('.darch-host iframe').__mark='retained';});
  const settle=()=>page.waitForTimeout(SETTLE);

  // Open Darch the native way, then leave an unsaved "draft" in the frame.
  await page.evaluate(()=>window.__ui({type:'selectTab',value:'darch'}));await waitReady();await settle();
  await markFrame();await darch().evaluate(()=>document.getElementById('draft').click());assert.equal(await draftText(),'Retained draft: 1');
  const firstDoc=await docId();

  const inspect=async name=>page.evaluate(name=>{
   const g=window.__darchGeometry();const host=document.querySelector('.darch-host'),clip=document.querySelector('.island-clip'),content=clip.querySelector(':scope>.expanded-content');
   const head=content.querySelector('.notch-header'),bar=clip.querySelector(':scope>.bar-surface');
   const rect=e=>{const r=e.getBoundingClientRect();return{x:r.left,y:r.top,r:r.right,b:r.bottom};};
   const overlap=(a,z)=>!!z&&Math.min(a.r,z.r)-Math.max(a.x,z.x)>1&&Math.min(a.b,z.b)-Math.max(a.y,z.y)>1;
   const covered=[],coveredBar=[];let tested=0;
   for(const button of [...head.querySelectorAll('button'),...(bar?bar.querySelectorAll('button'):[])]){const r=button.getBoundingClientRect();if(!r.width||!r.height||getComputedStyle(button).visibility!=='visible')continue;const x=r.left+r.width/2,y=r.top+r.height/2;if(x<g.clip.x||x>g.clip.r||y<g.clip.y||y>g.clip.b)continue;tested++;const top=document.elementFromPoint(x,y);if(top?.closest('.darch-host'))(bar?.contains(button)?coveredBar:covered).push(button.getAttribute('aria-label')||button.textContent.trim());}
   // Independent expectation from the shell's own constants: 16 px side/bottom inset, card starts at the header's bottom.
   const side=!!clip.closest('.side-layout'),cw=content.offsetWidth,ch=content.offsetHeight,hs=getComputedStyle(host),local=v=>+parseFloat(hs[v]).toFixed(2);
   const ccs=getComputedStyle(content),cl=(parseFloat(ccs.left)||0)+(ccs.transform==='none'?0:new DOMMatrix(ccs.transform).m41),ct=(parseFloat(ccs.top)||0)+(ccs.transform==='none'?0:new DOMMatrix(ccs.transform).m42);
   const formula={left:cl+16,top:ct+head.offsetHeight,width:cw-32,height:ch-head.offsetHeight-16};
   return {name,side,visibleTabs:head.querySelectorAll('[role=tab]').length,bar:!!bar,scale:+g.scale.toFixed(4),delta:+g.delta.toFixed(2),visible:g.visible,ariaHidden:host.getAttribute('aria-hidden'),
    local:{left:local('left'),top:local('top'),width:local('width'),height:local('height')},formula,
    inside:g.host.x>=g.clip.x-1&&g.host.r<=g.clip.r+1&&g.host.y>=g.clip.y-1&&g.host.b<=g.clip.b+1,
    overlapHeader:overlap(g.host,rect(head)),overlapBar:overlap(g.host,bar&&rect(bar)),barUnderContent:overlap(rect(content),bar&&rect(bar)),covered,coveredBar,tested,
    retained:document.querySelector('.darch-host iframe')?.__mark==='retained'};
  },name);
  const referenceDensity=await darch().evaluate(()=>devicePixelRatio);
  const check=async(name,extra={})=>{
   const m=await inspect(name);m.draft=await draftText();m.sameDocument=(await docId())===firstDoc;Object.assign(m,extra);report.cases.push(m);
   m.documentDensity=await darch().evaluate(()=>devicePixelRatio);
   expect(Math.abs(m.documentDensity-referenceDensity*m.scale)<.02,'raster',`${name}: iframe density tracks displayed scale`);
   expect(await page.locator('.island').evaluate(el=>getComputedStyle(el).filter==='none'),'raster',`${name}: the glow does not filter the embedded document`);
   expect(m.visible&&m.ariaHidden==='false','host',`${name}: host visible`);
   expect(m.delta<=TOLERANCE,'host',`${name}: host matches panel body (delta ${m.delta}px)`);
   for(const k of ['left','top','width','height'])expect(Math.abs(m.local[k]-m.formula[k])<=TOLERANCE,'host',`${name}: ${k} ${m.local[k]} vs shell formula ${m.formula[k]}`);
   expect(m.inside,'host',`${name}: host stays inside the island`);expect(!m.overlapHeader,'host',`${name}: host clears the header`);
   expect(m.tested>=3,'fixture',`${name}: header targets tested`);expect(!m.covered.length,'host',`${name}: header controls under the Darch host: ${m.covered.join(', ')}`);
   // The host never extends past the panel body (delta check), so it can only cover the bar when the shell draws the bar under the panel.
   if(m.barUnderContent)expect(false,'shell',`${name}: side bar is drawn under the panel for every tab (${m.coveredBar.length} bar controls unreachable on Darch); .bar-surface keeps margin:auto on the left edge`);
   else expect(!m.overlapBar&&!m.coveredBar.length,'host',`${name}: host clears the bar`);
   expect(m.retained&&m.sameDocument&&m.draft==='Retained draft: 1','host',`${name}: same iframe and unsaved draft retained`);
   await page.screenshot({path:path.join(out,name+'.png')});return m;
  };

  // A. Layout changed while Darch is hidden, then reopened through real clicks on the header tabs.
  const cases=[
   ['top-notch',{}],['top-pill',{shape:'pill'}],['top-bar',{shape:'bar'}],['top-bar-short-thick',{shape:'bar',barLength:35,barThickness:110}],
   ['left-notch',{position:'left'}],['right-notch',{position:'right'}],['left-pill',{position:'left',shape:'pill'}],['right-pill',{position:'right',shape:'pill'}],
   ['left-bar',{position:'left',shape:'bar'}],['right-bar',{position:'right',shape:'bar'}],['left-bar-wide',{position:'left',shape:'bar',barThickness:170}],
   ['top-notch-full-header',{hiddenTabs:[]}],['top-bar-full-header',{shape:'bar',hiddenTabs:[]}],['left-notch-full-header',{position:'left',hiddenTabs:[]}],['right-bar-full-header',{position:'right',shape:'bar',hiddenTabs:[]}],
   ['top-notch-scale-70',{scale:.7}],['top-notch-scale-130',{scale:1.3}],['left-bar-scale-130',{position:'left',shape:'bar',scale:1.3}],['right-notch-scale-70',{position:'right',scale:.7}],
  ];
  let settingsClicks=0;
  for(const [name,changes] of cases){
   await press('Home',name);await page.waitForFunction(()=>getComputedStyle(document.querySelector('.darch-host')).visibility==='hidden');
   expect(await page.locator('.darch-host').getAttribute('aria-hidden')==='true','host',`${name}: hidden host is aria-hidden`);
   await page.evaluate(settings=>window.__fixture({settings}),{...base,...changes});await page.waitForTimeout(250);
   await press('Darch',name);await settle();
   const m=await check(name);
   if(name==='top-notch')expect(JSON.stringify(m.local)===JSON.stringify({left:16,top:46,width:728,height:304}),'host','top notch keeps the original Darch geometry 16,46 728x304');
   const clicked=await header().getByRole('button',{name:'Settings',exact:true}).click({timeout:4000}).then(()=>true,()=>false);if(clicked)settingsClicks++;
   expect(clicked&&(await page.evaluate(()=>window.__calls.filter(c=>c==='window.settings').length))===settingsClicks,'host',`${name}: Settings button receives a real pointer click`);
  }

  // B. Live changes while Darch is visible: the host must follow every painted frame of the island spring.
  const track=async(label,trigger)=>{
   const result=await page.evaluate(async trigger=>{
    if(trigger==='expand')window.__ui({type:'expand'});else window.__fixture({settings:trigger});
    const samples=[];for(let i=0;i<45;i++){await new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)));const g=window.__darchGeometry();if(g&&g.visible)samples.push(g.delta);}
    return {frames:samples.length,max:+Math.max(0,...samples).toFixed(2)};
   },trigger);
   report.tracking.push({label,...result});expect(result.frames>=10,'fixture',`${label}: sampled frames`);expect(result.max<=TOLERANCE,'host',`${label}: host tracked the panel on every painted frame (max ${result.max}px)`);
   await settle();await check('live-'+label);
  };
  await page.evaluate(settings=>window.__fixture({settings}),base);await settle();
  await track('top-to-left',{position:'left'});await track('left-to-left-bar',{shape:'bar'});await track('left-bar-to-right-bar',{position:'right'});
  await track('right-bar-wider',{barThickness:170});await track('right-bar-to-top-bar',{position:'top',barThickness:base.barThickness});
  await track('top-bar-thicker',{barThickness:100});await track('top-bar-shorter',{barLength:35});await track('top-bar-to-notch',{shape:'notch',barThickness:base.barThickness,barLength:base.barLength});
  await track('laptop-glass',{scale:.9,material:'glass',edgeGlow:'subtle'});
  await track('scale-down',{scale:.75});await track('scale-up',{scale:1.25});await track('scale-reset',{scale:1});
  await track('full-header',{hiddenTabs:[]});await track('default-tabs',{hiddenTabs:base.hiddenTabs});
  for(const [label,layout] of [['top',{}],['left',{position:'left'}],['right-bar',{position:'right',shape:'bar'}]]){
   await page.evaluate(settings=>window.__fixture({settings}),{...base,...layout});await settle();
   await page.evaluate(()=>window.__ui({type:'forceCollapse'}));await page.waitForFunction(()=>getComputedStyle(document.querySelector('.darch-host')).visibility==='hidden');await settle();
   await track('expand-'+label,'expand');
  }
  await page.evaluate(settings=>window.__fixture({settings}),base);await settle();

  // C. Dialog hold (L2): keeps the island open on Darch, survives tab switches, and is released when the frame errors,
  // is retried, reloads its document, or Darch disconnects.
  await page.evaluate(()=>window.__fixture({settings:{keepOpen:false}}));await settle();
  const box=await page.locator('.darch-host').boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  const open=()=>page.evaluate(()=>!!document.querySelector('.island-clip>.expanded-content'));
  const attemptCollapse=async()=>{await page.evaluate(()=>window.__ui({type:'collapse'}));await page.waitForTimeout(200);return open();};
  const reopen=async()=>{await page.evaluate(()=>window.__ui({type:'expand'}));await settle();assert.ok(await open(),'island reopened');};
  const send=message=>darch().evaluate(message=>window.__send(message),message);
  const step=async(label,expectOpen,extra={})=>{const stillOpen=await attemptCollapse();report.dialog.push({label,expectOpen,stillOpen,...extra});expect(stillOpen===expectOpen,'dialog',`${label}: island ${expectOpen?'held open':'collapsed'}`);};
  await send({type:'dialog',open:true});await step('dialog open holds the island',true);
  await press('Home','dialog');
  // Home is narrower than Darch and recenters under the pointer. The old Home
  // tab coordinate can end up outside the physical notch, correctly triggering
  // collapse. Move inside both header widths while the spring settles, then
  // make the real return click. This case tests dialog retention, not leaving.
  const returningHeader=await header().boundingBox();assert.ok(returningHeader,'Home header remains open for the return path');
  await page.mouse.move(returningHeader.x+returningHeader.width/2,returningHeader.y+returningHeader.height/2);
  await press('Darch','dialog');await settle();
  await step('hold survives a tab switch',true,{draft:await draftText(),sameDocument:(await docId())===firstDoc});
  expect(await draftText()==='Retained draft: 1','dialog','tab switch keeps the unsaved draft');
  await send({type:'dialog',open:false});await step('dialog closed releases the hold',false);await reopen();
  await send({type:'dialog',open:true});await send({type:'error',message:'Fixture frame error'});await step('frame error releases the hold',false);await reopen();
  assert.ok(await page.locator('.darch-host .darch-loading').getByRole('button',{name:'Try again'}).isVisible(),'error overlay offers Try again');
  await send({type:'dialog',open:true});const beforeRetry=await docId();
  await page.locator('.darch-host .darch-loading').getByRole('button',{name:'Try again'}).evaluate(b=>b.click());await waitReady();
  await step('retry releases the hold',false,{newDocument:(await docId())!==beforeRetry});await reopen();
  await send({type:'dialog',open:true});const beforeReload=await docId();
  await darch().evaluate(()=>{setTimeout(()=>location.reload(),0);});
  for(let i=0;i<50;i++){await page.waitForTimeout(100);const now=await docId().catch(()=>beforeReload);if(now!==beforeReload)break;}
  assert.notEqual(await docId(),beforeReload,'frame document reloaded');
  await step('reloaded Darch document (ready) releases the hold',false);await reopen();
  await send({type:'dialog',open:true});await page.evaluate(()=>window.__fixture({darch:{status:'unlinked',message:'',snapshot:null,clockOffset:0}}));await page.waitForTimeout(200);
  await step('disconnect releases the hold',false);
  await page.evaluate(darch=>window.__fixture({darch}),connected);await reopen();await waitReady();
  await send({type:'dialog',open:true});await step('hold works again after reconnect',true);await send({type:'dialog',open:false});

  expect(!report.errors.length,'page',`page errors: ${report.errors.join(' | ')}`);
  report.passed=!failures.length;
 }finally{
  fs.writeFileSync(path.join(out,'darch-layout.json'),JSON.stringify(report,null,1));await browser.close();server.close();
 }
 console.log(JSON.stringify({passed:report.passed===true,cases:report.cases.length,worstDelta:Math.max(...report.cases.map(c=>c.delta)),tracking:report.tracking.map(t=>`${t.label}:${t.frames}f/${t.max}px`),dialog:report.dialog.map(d=>`${d.label}:${d.stillOpen?'open':'closed'}`),failures,out},null,1));
 if(!report.passed)process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
