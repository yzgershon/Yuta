'use strict';
// Phone mirror renderer regression: every phase in the top notch, the side notch and the detached widget, the native
// viewport reports (placement, motion, overlays, resize, unmount, present ordering), auto-scan/polling, keyboard and
// reduced motion, and framing: the drawn frame matches the reported video size in portrait and landscape, follows a
// rotation and wraps the detached widget around it. Fake native bridge only: no adb, scrcpy, phone, account or desktop input.
//   node scripts/verify-mirror-ui.cjs [--dist <built renderer>] [--out <folder>]
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {StateStore}=require('../desktop/state.cjs');
const ts=require('typescript'),vm=require('node:vm');
// The same pure geometry the renderer uses, to check that the layout mode it shows is the predicted one.
const geometry=(()=>{const box={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/mirror-geometry.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,box);return box.exports;})();
const arg=name=>{const i=process.argv.indexOf(name);return i>0?process.argv[i+1]:null;};
const root=path.resolve(__dirname,'..'),dist=path.resolve(arg('--dist')||path.join(root,'dist')),out=path.resolve(arg('--out')||path.join(root,'artifacts/verification/mirror-ui'));
fs.mkdirSync(out,{recursive:true});
const failures=[],passes=[],shots=[];
const expect=(ok,label,detail)=>{(ok?passes:failures).push(detail===undefined?label:`${label}: ${typeof detail==='string'?detail:JSON.stringify(detail)}`);};
const phone={id:'38021FDH2000AB',name:'Pixel 8 Pro',status:'device'},serialOnly={id:'R58N12ABCDEF',name:'R58N12ABCDEF',status:'unauthorized'},galaxy={id:'RFCX1234567',name:'SM_S918B',status:'device'};
const M=(phase,extra={})=>({phase,devices:[],activeDevice:null,error:'',...extra});
// Synthetic decoded sizes as scrcpy reports them with --max-size=1600 (upright and rotated). Sizes only, no screen contents.
const portrait={width:736,height:1600},landscape={width:1600,height:736};
const fixtures={
 idle:M('idle'),checking:M('checking'),missing:M('missing'),missingError:M('missing',{error:'Phone tools download timed out. Check your connection and retry.'}),
 installing:M('installing'),installingProgress:M('installing',{tools:{status:'downloading',progress:.42}}),
 none:M('ready'),unauthorized:M('ready',{devices:[serialOnly]}),choose:M('ready',{devices:[phone,serialOnly,galaxy]}),
 starting:M('starting',{devices:[phone],activeDevice:phone.id}),startingUnknown:M('starting',{devices:[phone]}),live:M('live',{devices:[phone],activeDevice:phone.id,video:portrait}),
 liveLandscape:M('live',{devices:[phone],activeDevice:phone.id,video:landscape}),liveNoSize:M('live',{devices:[phone],activeDevice:phone.id}),
 disconnected:M('error',{devices:[phone],error:'The Android device disconnected. Reconnect it and start mirroring again.'}),
 ended:M('idle',{devices:[phone]}),
};
(async()=>{
 if(!fs.existsSync(path.join(dist,'index.html')))throw new Error('No built renderer at '+dist);
 const server=http.createServer((req,res)=>{const relative=new URL(req.url,'http://local').pathname;const file=path.resolve(dist,'.'+(relative==='/'?'/index.html':relative));if(!file.startsWith(dist+path.sep))return res.writeHead(403).end();try{res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
 const browser=await chromium.launch({channel:'msedge',headless:true});const errors=[];
 const base=new StateStore(path.join(out,'unused')).data;base.settings.keepOpen=true;base.mirror=fixtures.idle;
 const open=async({settings={},viewport={width:1000,height:750},reducedMotion='no-preference',route='/',mirror=null,clock=false}={})=>{
  const context=await browser.newContext({viewport,deviceScaleFactor:1.5,reducedMotion});const page=await context.newPage();if(clock)await page.clock.install();page.on('pageerror',e=>errors.push(e.message));
  const state=structuredClone(base);Object.assign(state.settings,settings);if(mirror)state.mirror=mirror;
  await page.addInitScript(initial=>{
   let state=initial;const updates=[],events=[];window.__calls=[];window.__raf=0;window.__reject={};
   const raf=window.requestAnimationFrame.bind(window);window.requestAnimationFrame=cb=>{window.__raf++;return raf(cb);};
   window.__fixture=changes=>{state={...state,...changes,settings:{...state.settings,...changes.settings}};updates.forEach(fn=>fn(structuredClone(state)));};
   window.__ui=e=>events.forEach(fn=>fn(e));
   window.notch={getState:async()=>structuredClone(state),subscribe:fn=>{updates.push(fn);return()=>{const i=updates.indexOf(fn);if(i>=0)updates.splice(i,1);};},subscribeLevels:()=>()=>{},
    onUi:fn=>{events.push(fn);return()=>{const i=events.indexOf(fn);if(i>=0)events.splice(i,1);};},
    command:async(name,args)=>{window.__calls.push({name,args:args===undefined?null:JSON.parse(JSON.stringify(args)),at:performance.now()});if(name==='settings.update')window.__fixture({settings:args});if(name==='mirror.quickOpen')events.forEach(fn=>fn({type:'openMirror'}));if(window.__reject[name])return{ok:false,error:window.__reject[name]};return{ok:true,data:null};}};
  },state);
  await page.goto(origin+route);return {page,context};
 };
 const calls=(page,name)=>page.evaluate(n=>window.__calls.filter(c=>c.name===n),name);
 const lastViewport=async page=>(await calls(page,'mirror.viewport')).at(-1)?.args||null;
 const nativeRect=page=>page.evaluate(()=>{const e=document.querySelector('.mirror-native');if(!e)return null;const r=e.getBoundingClientRect(),q=v=>Math.round(v*100)/100;return {x:q(r.left),y:q(r.top),width:q(r.width),height:q(r.height)};});
 const same=(a,b)=>!!a&&!!b&&['x','y','width','height'].every(k=>Math.abs(a[k]-b[k])<=.02);
 const shot=async(page,name)=>{await page.waitForTimeout(350);await page.screenshot({path:path.join(out,name+'.png')});shots.push(name);};
 const setMirror=async(page,mirror)=>{await page.evaluate(m=>window.__fixture({mirror:m}),mirror);await page.waitForTimeout(80);};
 const heading=page=>page.locator('.mirror-heading strong').textContent();
 const expected={idle:'Looking for your phone',checking:'Looking for your phone',missing:'Phone tools needed',missingError:'Phone tools needed',installing:'Setting up phone tools',installingProgress:'Setting up phone tools',none:'No phone found',unauthorized:'Allow this computer',choose:'Phone mirror',starting:'Pixel 8 Pro',startingUnknown:'Android phone',live:'Pixel 8 Pro',liveLandscape:'Pixel 8 Pro',liveNoSize:'Pixel 8 Pro',disconnected:'Phone disconnected'};
 // Framing: frame = video + 5 px each side at the video's exact aspect, the mode is the one mirror-geometry predicts, and
 // the space is used (the frame fills one side of the panel; in the notch the island wraps the content).
 const framing=async(page,label,video,mode,{notch=false,minWidth=0}={})=>{
  const m=await page.evaluate(()=>{const q=s=>document.querySelector(s),r=e=>{if(!e)return null;const b=e.getBoundingClientRect();return {l:b.left,t:b.top,r:b.right,b:b.bottom,width:b.width,height:b.height};};
   const panel=q('.mirror-panel'),layout=q('.mirror-layout');
   return {mode:layout?.classList.contains('is-beside')?'beside':layout?.classList.contains('is-below')?'below':null,panel:panel&&{width:panel.clientWidth,height:panel.clientHeight},screen:r(q('.mirror-screen')),native:r(q('.mirror-native')),rail:r(q('.mirror-rail')),island:r(q('.island-clip')),video:panel?.dataset.video||null};});
  if(!m.screen||!m.native||!m.rail||!m.panel){expect(false,label+': framing elements present',m);return m;}
  const aspect=video.width/video.height,predicted=geometry.mirrorFit(m.panel,aspect).mode;
  const used={width:Math.max(m.screen.r,m.rail.r)-Math.min(m.screen.l,m.rail.l),height:Math.max(m.screen.b,m.rail.b)-Math.min(m.screen.t,m.rail.t)};
  const left={width:Math.round(m.panel.width-used.width),height:Math.round(m.panel.height-used.height)};
  expect(m.video===`${video.width}x${video.height}`,label+': panel carries the reported video size',m.video);
  expect(m.mode===mode&&predicted===mode,label+': layout '+mode,{shown:m.mode,predicted});
  expect(Math.abs(m.native.height*aspect-m.native.width)<=1,label+': native view has the video aspect (no stretch or crop)',{native:[m.native.width,m.native.height],aspect});
  expect(Math.abs(m.screen.width-m.native.width-10)<=1&&Math.abs(m.screen.height-m.native.height-10)<=1,label+': frame hugs the video',{screen:[m.screen.width,m.screen.height],native:[m.native.width,m.native.height]});
  if(mode==='beside')expect(m.rail.r<=m.screen.l+.5||m.rail.l>=m.screen.r-.5,label+': rail beside the frame',m.rail);
  else expect(m.rail.t>=m.screen.b-.5,label+': toolbar under the frame',{rail:m.rail.t,screen:m.screen.b});
  expect(left.width>=-1&&left.height>=-1&&Math.min(left.width,left.height)<=4,label+': frame fills the panel along its limiting side',{panel:m.panel,left});
  if(notch)expect(left.height<=4&&(left.width<=4||Math.round(m.island.width)<=minWidth+1),label+': island wraps the content (no empty letterbox or rail)',{island:[m.island.width,m.island.height],left});
  return m;
 };
 try{
  // ---------- Top notch, opened from the header like a user ----------
  {
   const {page,context}=await open();
   await page.getByRole('button',{name:'Open Notch',exact:true}).waitFor();await page.evaluate(()=>window.__ui({type:'expand',value:'hotkey'}));
   await page.getByRole('button',{name:'Mirror phone',exact:true}).click();await page.locator('.mirror-panel').waitFor();
   expect((await calls(page,'mirror.present')).at(-1)?.args?.value===true,'top: surface reports mirror.present true');
   expect((await calls(page,'mirror.scan')).length===1,'top: opening the view scans once',(await calls(page,'mirror.scan')).length);
   for(const [key,mirror] of Object.entries(fixtures)){
    if(key==='ended')continue;
    await setMirror(page,mirror);const text=(await heading(page))||'';
    expect(text.startsWith(expected[key]),`top ${key}: heading`,text);
    await shot(page,'top-'+key);
   }
   // Layout: wide view puts the rail beside the screen and keeps both inside the island.
   await setMirror(page,fixtures.live);await page.waitForTimeout(400);
   const geo=await page.evaluate(()=>{const g=s=>document.querySelector(s)?.getBoundingClientRect();const rail=g('.mirror-rail'),screen=g('.mirror-screen'),clip=g('.island-clip');return {rail:rail&&{l:rail.left,r:rail.right},screen:screen&&{l:screen.left,r:screen.right,t:screen.top,b:screen.bottom},clip:clip&&{l:clip.left,r:clip.right,t:clip.top,b:clip.bottom}};});
   expect(geo.rail&&geo.screen&&geo.rail.r<=geo.screen.l,'top live: rail sits beside the screen',geo);
   expect(geo.clip&&geo.screen.l>=geo.clip.l&&geo.screen.r<=geo.clip.r&&geo.screen.t>=geo.clip.t&&geo.screen.b<=geo.clip.b,'top live: screen inside the island',geo);
   const v=await lastViewport(page),r=await nativeRect(page);
   expect(v?.visible===true&&same(v,r),'top live: last viewport report equals the native element',{v,r});
   expect(await page.evaluate(()=>document.querySelector('.mirror-native').querySelectorAll('img,canvas,video,svg,picture').length===0),'top live: no drawn phone picture inside the native viewport');
   // An app menu over the screen hides the native window, closing it restores the same rect.
   await page.getByRole('button',{name:'Tools',exact:true}).click();await page.locator('.yuta-tools-menu').waitFor();await page.waitForTimeout(150);
   const menu=await page.evaluate(()=>{const a=document.querySelector('.yuta-tools-menu').getBoundingClientRect(),b=document.querySelector('.mirror-native').getBoundingClientRect();return a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;});
   const covered=await lastViewport(page);
   expect(!menu||covered?.visible===false,'top live: Tools menu over the screen hides the native window',{overlaps:menu,covered});
   if(menu)expect(await page.locator('.mirror-screen[data-screen=covered]').count()===1,'top live: covered note shown under the menu');
   await shot(page,'top-live-menu-open');
   await page.getByRole('button',{name:'Tools',exact:true}).click();await page.locator('.yuta-tools-menu').waitFor({state:'detached'});await page.waitForTimeout(150);
   const back=await lastViewport(page);expect(back?.visible===true&&same(back,await nativeRect(page)),'top live: closing the menu restores the screen',back);
   // Island scale change while live: the phone hides while moving, then lands on the new rect.
   const before=(await calls(page,'mirror.viewport')).length;
   await page.evaluate(()=>window.__fixture({settings:{scale:1.2}}));await page.waitForTimeout(1200);
   const scaled=(await calls(page,'mirror.viewport')).slice(before).map(c=>c.args);const final=scaled.at(-1),scaledRect=await nativeRect(page);
   expect(final?.visible===true&&same(final,scaledRect),'top live: scale change re-places the screen',{final,scaledRect});
   expect(scaled.some(a=>a.visible===false),'top live: hidden while the island moves (no lagging phone)',scaled.length);
   await page.evaluate(()=>window.__fixture({settings:{scale:1}}));await page.waitForTimeout(900);
   // Idle cost while live and settled: no animation frames.
   await page.evaluate(()=>{window.__raf=0;});await page.waitForTimeout(1500);const idleFrames=await page.evaluate(()=>window.__raf);
   expect(idleFrames===0,'top live: no animation frames while settled',idleFrames);
   // Framing and rotation: upright video sits beside the rail; a rotation re-wraps the island around landscape video with
   // the toolbar under it, hiding the phone while the island moves and placing it once on the new frame.
   await framing(page,'top portrait',portrait,'beside',{notch:true,minWidth:geometry.TOP_MIN_WIDTH});
   for(const [key,video,mode] of [['liveLandscape',landscape,'below'],['live',portrait,'beside']]){
    const n=(await calls(page,'mirror.viewport')).length;await setMirror(page,fixtures[key]);await page.waitForTimeout(1300);
    const reports=(await calls(page,'mirror.viewport')).slice(n).map(c=>c.args),rect=await nativeRect(page);
    await framing(page,`top rotated to ${key==='live'?'portrait':'landscape'}`,video,mode,{notch:true,minWidth:geometry.TOP_MIN_WIDTH});
    expect(reports.some(a=>a.visible===false)&&reports.at(-1)?.visible===true&&same(reports.at(-1),rect),`top rotation to ${key}: hidden while moving, then placed on the new frame`,{reports:reports.length,last:reports.at(-1),rect});
    if(key==='liveLandscape')await shot(page,'top-live-landscape');
   }
   await page.evaluate(()=>{window.__raf=0;});await page.waitForTimeout(1200);
   expect(await page.evaluate(()=>window.__raf)===0,'top live: no animation frames after a rotation settles');
   expect((await calls(page,'widget.resize')).length===0,'top: the notch never resizes a widget');
   // Live before the first frame reports a size: the upright default, no layout error.
   await setMirror(page,fixtures.liveNoSize);await page.waitForTimeout(900);
   expect(await page.evaluate(()=>document.querySelector('.mirror-layout')?.classList.contains('is-beside')&&!document.querySelector('.mirror-panel').dataset.video),'top live without a size: upright default layout');
   await setMirror(page,fixtures.live);await page.waitForTimeout(900);
   // Starting -> live keeps the same native element (no remount, no extra report churn).
   await setMirror(page,fixtures.starting);await page.evaluate(()=>{document.querySelector('.mirror-native').dataset.tag='kept';});
   await setMirror(page,fixtures.live);expect(await page.locator('.mirror-native[data-tag=kept]').count()===1,'top: starting to live keeps the native element');
   // Stop, ended view, then leaving the view hides and un-presents.
   await page.getByRole('button',{name:'Stop',exact:true}).click();expect((await calls(page,'mirror.stop')).length===1,'top live: Stop sends mirror.stop');
   await setMirror(page,fixtures.ended);
   expect(((await heading(page))||'')==='Phone mirror','top: ended view keeps the phone header',await heading(page));
   expect(await page.locator('.mirror-device-go').first().textContent()==='Mirror again','top: ended view labels the explicit restart action');
   expect(await page.getByText('Mirroring ended',{exact:true}).count()===1,'top: ended view announces the stopped session');
   await shot(page,'top-ended');
   await setMirror(page,fixtures.live);await page.waitForTimeout(300);
   await page.getByRole('button',{name:'Open phone widget',exact:true}).click();const opened=(await calls(page,'widget.open')).at(-1)?.args;
   expect(opened?.view==='mirror','top: detach opens the mirror widget',opened);
   await page.getByRole('button',{name:'Back to Home',exact:true}).or(page.getByRole('tab',{name:'Home',exact:true})).first().click();await page.waitForTimeout(250);
   expect((await lastViewport(page))?.visible===false,'top: leaving the view hides the native window');
   expect((await calls(page,'mirror.present')).at(-1)?.args?.value===false,'top: leaving the view un-presents');
   await context.close();
  }
  // ---------- Device choice and keyboard ----------
  {
   const {page,context}=await open();await page.evaluate(()=>window.__ui({type:'openMirror'}));await page.locator('.mirror-panel').waitFor();
   await setMirror(page,fixtures.choose);
   const pixel=page.getByRole('button',{name:/Pixel 8 Pro/});const serial=page.getByRole('button',{name:/Android phone ··CDEF/});const galaxyButton=page.getByRole('button',{name:/SM S918B/});
   expect(await pixel.count()===1&&await serial.count()===1&&await galaxyButton.count()===1,'choose: clean labels (model underscores, serial-only fallback)');
   expect(await serial.isDisabled(),'choose: unauthorized phone cannot start');
   const described=await pixel.evaluate(b=>document.getElementById(b.getAttribute('aria-describedby'))?.textContent);expect(described==='Ready','choose: status is the accessible description',described);
   await pixel.focus();await page.keyboard.press('Enter');const started=(await calls(page,'mirror.start')).at(-1)?.args;
   expect(started?.id===phone.id,'choose: keyboard Enter starts the chosen phone only',started);
   await setMirror(page,fixtures.disconnected);await page.getByRole('button',{name:'Try again',exact:true}).click();
   expect((await calls(page,'mirror.start')).at(-1)?.args?.id===phone.id,'error: Try again restarts the same phone');
   await setMirror(page,fixtures.missing);await page.getByRole('button',{name:'Set up phone tools',exact:true}).click();
   expect((await calls(page,'mirror.install')).length===1,'missing: Set up sends mirror.install');
   // A failed setup rejects the action and publishes the same error under 'missing' (MirrorRouter.install). Either order:
   // the failure is shown once inside the panel and Set up stays available.
   for(const [order,error] of [['state first','Fixture: phone tools download could not be verified'],['rejection first','Fixture: not enough free space for phone tools']]){
    await setMirror(page,{...fixtures.installing});await page.evaluate(e=>{window.__reject['mirror.install']=e;},error);
    if(order==='state first'){await setMirror(page,{...fixtures.missing,error});await page.getByRole('button',{name:'Set up phone tools',exact:true}).click();}
    else{await setMirror(page,fixtures.missing);await page.getByRole('button',{name:'Set up phone tools',exact:true}).click();await page.waitForTimeout(80);await page.evaluate(m=>window.__fixture({mirror:m}),{...fixtures.missing,error});}
    await page.waitForTimeout(150);
    const shown=await page.locator('.mirror-panel').getByText(error,{exact:true}).count();const setup=page.getByRole('button',{name:'Set up phone tools',exact:true});
    expect(shown===1&&await setup.isEnabled(),`missing, failed setup (${order}): error shown once in the panel, Set up available`,{shown,enabled:await setup.isEnabled()});
    await shot(page,'top-setup-failed-'+order.replace(' ','-'));
    await page.evaluate(()=>{window.__reject={};});
   }
   const installs=(await calls(page,'mirror.install')).length;await page.getByRole('button',{name:'Set up phone tools',exact:true}).click();
   expect((await calls(page,'mirror.install')).length===installs+1,'missing: retry after a failure is one explicit action');
   await setMirror(page,fixtures.installing);expect(await page.locator('.mirror-panel .mirror-error').count()===0,'installing: an old setup error is cleared');
   // Waiting for a phone polls quietly and keeps the settled view during each refresh.
   await setMirror(page,fixtures.none);const scans=(await calls(page,'mirror.scan')).length;await page.waitForTimeout(3400);
   expect((await calls(page,'mirror.scan')).length===scans+1,'none: polls every 3 s while waiting',(await calls(page,'mirror.scan')).length-scans);
   await setMirror(page,{...fixtures.none,phase:'checking'});expect(((await heading(page))||'')==='No phone found','none: refresh does not flash the checking view',await heading(page));
   await setMirror(page,fixtures.live);const scansLive=(await calls(page,'mirror.scan')).length;await page.waitForTimeout(3400);
   expect((await calls(page,'mirror.scan')).length===scansLive,'live: no polling while mirroring');
   await context.close();
  }
  // ---------- Polling budget (fake clock): 60 s from opening or Refresh; state flapping never extends it ----------
  {
   const {page,context}=await open({clock:true,mirror:fixtures.none});await page.clock.runFor(500);
   await page.evaluate(()=>window.__ui({type:'openMirror'}));await page.locator('.mirror-panel').waitFor();await page.clock.runFor(100);
   const scanCount=async()=>(await calls(page,'mirror.scan')).length;const detail=()=>page.locator('.mirror-detail').textContent();
   const t0=await scanCount();const copy0=await detail();
   await page.clock.runFor(30000);const t30=await scanCount();
   // Flap: a ready phone appears (no polling), then disappears again before the minute is up.
   await page.evaluate(m=>window.__fixture({mirror:m}),fixtures.choose);await page.clock.runFor(6000);const flapReady=await scanCount();
   await page.evaluate(m=>window.__fixture({mirror:m}),fixtures.none);await page.clock.runFor(26000);const t62=await scanCount();
   await page.clock.runFor(60000);const t122=await scanCount();const copyAfter=await detail();
   expect(t0===1&&copy0.includes('a minute'),'polling: one scan on open, copy says a minute',{t0,copy0});
   expect(t30-t0===10,'polling: one scan every 3 s',t30-t0);
   expect(flapReady-t30<=1,'polling: stops while a ready phone is listed',flapReady-t30);
   expect(t62===t122&&t122<=21,'polling: ends 60 s after opening even after the state flapped',{t62,t122});
   expect(copyAfter.includes('press Refresh')&&!copyAfter.includes('keeps looking'),'polling: copy changes when looking stops',copyAfter);
   await page.getByRole('button',{name:'Refresh',exact:true}).click();await page.clock.runFor(100);const r0=await scanCount();const copyRefresh=await detail();
   await page.clock.runFor(9000);const r9=await scanCount();await page.clock.runFor(60000);const r69=await scanCount();
   expect(r0===t122+1&&copyRefresh.includes('a minute'),'polling: Refresh scans and starts a new minute',{r0,copyRefresh});
   expect(r9-r0===3&&r69-r0<=20,'polling: the new minute is bounded too',{r9:r9-r0,r69:r69-r0});
   await context.close();
  }
  // ---------- Side notch ----------
  {
   const {page,context}=await open({settings:{position:'left'},viewport:{width:900,height:820}});await page.evaluate(()=>window.__ui({type:'openMirror'}));await page.locator('.mirror-panel').waitFor();
   for(const key of ['missing','choose','starting','live','disconnected']){await setMirror(page,fixtures[key]);await shot(page,'side-'+key);}
   await setMirror(page,fixtures.live);await page.waitForTimeout(500);
   await framing(page,'side portrait',portrait,'beside',{notch:true});
   const v=await lastViewport(page);expect(v?.visible===true&&same(v,await nativeRect(page)),'side live: viewport report equals the native element',v);
   await setMirror(page,fixtures.liveLandscape);await page.waitForTimeout(1300);await shot(page,'side-live-landscape');
   await framing(page,'side landscape',landscape,'below',{notch:true});
   const vl=await lastViewport(page);expect(vl?.visible===true&&same(vl,await nativeRect(page)),'side landscape: viewport report equals the native element',vl);
   await context.close();
  }
  // ---------- Detached widget ----------
  {
   const {page,context}=await open({route:'/#widget/mirror',viewport:{width:400,height:640}});await page.locator('.mirror-panel').waitFor();
   for(const key of ['idle','missing','choose','starting']){await setMirror(page,fixtures[key]);await shot(page,'widget-'+key);}
   const t0=(await calls(page,'mirror.viewport')).length;
   await setMirror(page,fixtures.live);await page.waitForTimeout(400);await shot(page,'widget-live');
   const all=await page.evaluate(()=>window.__calls.map(c=>({name:c.name,args:c.args})));
   const presentAt=all.findIndex(c=>c.name==='mirror.present'&&c.args?.value===true);const visibleAfter=all.findIndex((c,i)=>i>presentAt&&c.name==='mirror.viewport'&&c.args?.visible===true);
   expect(presentAt>=0&&visibleAfter>presentAt,'widget: a visible placement arrives after mirror.present',{presentAt,visibleAfter});
   expect(await page.getByRole('button',{name:'Open phone widget'}).count()===0,'widget: no detach button inside the widget');
   const v=await lastViewport(page);expect(v?.visible===true&&same(v,await nativeRect(page)),'widget live: viewport equals the native element',v);
   const gripClear=async label=>{const grip=await page.evaluate(()=>{const g=document.querySelector('.widget-resize')?.getBoundingClientRect(),n=document.querySelector('.mirror-screen').getBoundingClientRect(),s=document.querySelector('.mirror-stop').getBoundingClientRect();const hit=(a,b)=>!!a&&a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;return {grip:!!g,frame:hit(g,n),stop:hit(g,s)};});
    expect(grip.grip&&!grip.frame&&!grip.stop,label+': resize grip clear of the frame and Stop',grip);};
   await gripClear('widget live');
   // First frame: a clearly oversized window shrinks once to wrap the upright phone. The fake bridge does not move
   // windows, so apply the request the way widget.resize does (top-left anchored, widget minimum 320x220).
   // Setup/live shape transitions are handled by the native Widgets controller (which restores the remembered live
   // bounds). This framing test holds its explicit viewport and inspects only video-driven refits; the real controller
   // shape/restore behavior is covered separately by the widget integration regression.
   const resizes=async()=>(await calls(page,'widget.resize')).map(c=>c.args).filter(args=>!args.mirrorState);
   const apply=async target=>{await page.setViewportSize({width:Math.max(320,Math.round(target.width)),height:Math.max(220,Math.round(target.height))});await page.waitForTimeout(300);};
   const first=await resizes();
   expect(first.length===1&&first[0].automatic===true&&first[0].width<400&&first[0].height<=642,'widget: first frame wraps the window around the phone once (shrink only, marked automatic)',first);
   if(first[0])await apply(first[0]);
   await framing(page,'widget portrait (wrapped)',portrait,'below');await gripClear('widget wrapped');await shot(page,'widget-live-wrapped');
   // A user resize follows every step without hiding.
   const sizes=[[420,660],[460,700],[500,720],[380,560]];const steps=[];
   for(const [w,h] of sizes){const n=(await calls(page,'mirror.viewport')).length;await page.setViewportSize({width:w,height:h});await page.waitForTimeout(120);const added=(await calls(page,'mirror.viewport')).slice(n).map(c=>c.args);steps.push({w,h,reports:added.length,last:added.at(-1),rect:await nativeRect(page)});}
   expect(steps.every(s=>s.last?.visible===true&&same(s.last,s.rect)&&s.reports>=1),'widget: resize steps each re-place the screen while visible',steps.map(s=>[s.w,s.h,s.reports,s.last?.visible]));
   expect((await resizes()).length===1,'widget: manual resizes never trigger an automatic refit',await resizes());
   await framing(page,'widget portrait (after manual resize)',portrait,'below');
   // Rotation: one automatic refit per rotation, keeping the phone's long side like scrcpy's own window.
   for(const [key,video,name] of [['liveLandscape',landscape,'landscape'],['live',portrait,'portrait']]){
    const before=(await resizes()).length,longBefore=await page.evaluate(()=>{const b=document.querySelector('.mirror-native').getBoundingClientRect();return Math.max(b.width,b.height);});
    await setMirror(page,fixtures[key]);await page.waitForTimeout(200);
    const added=(await resizes()).slice(before);
    expect(added.length===1&&added[0].automatic===true,`widget rotation to ${name}: one automatic refit`,added);
    if(added[0])await apply(added[0]);
    const m=await framing(page,`widget rotated to ${name}`,video,'below');
    const longAfter=m.native?Math.max(m.native.width,m.native.height):0;
    expect(Math.abs(longAfter-longBefore)<=2,`widget rotation to ${name}: the phone keeps its long side`,{longBefore,longAfter});
    const last=await lastViewport(page);expect(last?.visible===true&&same(last,await nativeRect(page)),`widget rotation to ${name}: native window placed on the new frame`,last);
    await gripClear(`widget ${name}`);await shot(page,'widget-live-'+name);
    expect((await resizes()).length===before+1,`widget rotation to ${name}: the resulting resize does not refit again`);
   }
   await page.waitForTimeout(500);await page.evaluate(()=>{window.__raf=0;});await page.waitForTimeout(1500);const frames=await page.evaluate(()=>window.__raf);
   expect(frames===0,'widget live: no animation frames while settled',frames);
   await setMirror(page,fixtures.disconnected);await page.waitForTimeout(150);expect((await lastViewport(page))?.visible===false,'widget: leaving live hides the native window');await shot(page,'widget-disconnected');
   expect(t0>=0,'widget: reports recorded');
   await context.close();
  }
  // ---------- Moving a live session: the surface and the screen mount in the same commit ----------
  // MirrorSurface (parent) sends mirror.present after MirrorPanel's own first report, so a placement must follow it.
  const presentOrder=async page=>{
   await page.waitForFunction(()=>{const calls=window.__calls;const present=calls.findIndex(c=>c.name==='mirror.present'&&c.args?.value===true);return present>=0&&calls.some((c,i)=>i>present&&c.name==='mirror.viewport'&&c.args?.visible===true);},null,{timeout:5000});
   const all=await page.evaluate(()=>window.__calls.map(c=>({name:c.name,args:c.args})));const presentAt=all.findIndex(c=>c.name==='mirror.present'&&c.args?.value===true);return {presentAt,visibleAfter:all.findIndex((c,i)=>i>presentAt&&c.name==='mirror.viewport'&&c.args?.visible===true),first:all.findIndex(c=>c.name==='mirror.viewport')};
  };
  {
   const {page,context}=await open({route:'/#widget/mirror',viewport:{width:400,height:640},mirror:fixtures.live});await page.locator('.mirror-native').waitFor();
   const o=await presentOrder(page);expect(o.presentAt>=0&&o.visibleAfter>o.presentAt,'detach while live: widget places the screen after mirror.present',o);
   expect(same(await lastViewport(page),await nativeRect(page)),'detach while live: final placement equals the native element');
   expect((await calls(page,'mirror.scan')).length===0,'detach while live: the placeholder first render does not scan');
   await context.close();
  }
  {
   const {page,context}=await open({mirror:fixtures.live});await page.evaluate(()=>window.__ui({type:'openMirror'}));await page.locator('.mirror-native').waitFor();
   const o=await presentOrder(page);expect(o.presentAt>=0&&o.visibleAfter>o.presentAt,'redock while live: notch places the screen after mirror.present',o);
   expect((await calls(page,'mirror.scan')).length===0,'redock while live: no scan');
   await shot(page,'top-redocked-live');
   await context.close();
  }
  // ---------- Reduced motion ----------
  {
   const {page,context}=await open({reducedMotion:'reduce',route:'/#widget/mirror',viewport:{width:400,height:640}});await page.locator('.mirror-panel').waitFor();
   await setMirror(page,fixtures.checking);const spin=await page.locator('.mirror-spinner').first().evaluate(e=>getComputedStyle(e).animationName);
   await setMirror(page,fixtures.installing);const bar=await page.locator('.mirror-progress i').evaluate(e=>getComputedStyle(e).animationName);
   const stage=await page.locator('.mirror-catalogue-body').evaluate(e=>getComputedStyle(e).animationName);
   expect(spin==='none'&&bar==='none'&&stage==='none','reduced motion: spinner, progress and entrance are static',{spin,bar,stage});
   await context.close();
  }
  expect(errors.length===0,'no page errors',errors);
 }finally{await browser.close();await new Promise(r=>server.close(r));}
 const result={at:new Date().toISOString(),dist,evidence:'Fake native bridge in headless Edge; no adb, scrcpy, phone or desktop input',passed:passes.length,failed:failures.length,failures,passes,shots};
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(result,null,2));
 console.log(JSON.stringify({passed:passes.length,failed:failures.length,failures},null,1));
 if(failures.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
