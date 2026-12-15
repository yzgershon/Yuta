'use strict';
// Real renderer + production queue/policy with generated notifications only.
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {StateStore}=require('../desktop/state.cjs');
const {runAction}=require('../desktop/notification-actions.cjs');
const {NotificationPreviews,notificationDisposition,notificationPeeking}=require('../desktop/notifications.cjs');
(async()=>{
 const root=path.resolve(__dirname,'..'),dist=path.join(root,'dist'),out=path.join(root,'artifacts/verification/notifications');fs.mkdirSync(out,{recursive:true});
 const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://local').pathname,file=path.resolve(dist,'.'+(u==='/'?'/index.html':u));if(!file.startsWith(dist+path.sep))return res.writeHead(403).end();try{res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({channel:'msedge',headless:true}),page=await browser.newPage({viewport:{width:1100,height:760}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const state=new StateStore(path.join(out,'unused')).data;Object.assign(state.settings,{hideUntilHover:true,notificationPreviews:true,keepOpen:false});
 let access={status:'allowed',enabled:true,previewAllowed:true,windowsMode:'unrestricted',suppression:''},available=false,now=Date.now();state.notificationAccess=access;
 await page.exposeFunction('__availability',value=>available=value);
 await page.addInitScript(initial=>{let state=initial;const updates=[],events=[];window.__fixture=changes=>{state={...state,...changes};updates.forEach(fn=>fn(structuredClone(state)));};window.__ui=e=>events.forEach(fn=>fn(e));window.notch={getState:async()=>structuredClone(state),subscribe:fn=>{updates.push(fn);return()=>{};},subscribeLevels:()=>()=>{},onUi:fn=>{events.push(fn);return()=>{};},command:async(name,args)=>{
  if(name==='ui.notificationAvailability'){
   await window.__availability(args.available);
   window.__confirmedAvailability=args.available;
  }
  if(['notifications.copyCode','notifications.compose','notifications.continueDraft','notifications.openApp'].includes(name))return window.__noticeAction(name,args);
  if(name==='settings.update')window.__fixture({settings:{...state.settings,...args}});
  return{ok:true};}};},state);
 const pending=[];const previews=new NotificationPreviews(notification=>{pending.push(page.evaluate(({notification,visible})=>{window.__fixture({notification});window.__ui({type:'visibility',value:visible});},{notification,visible:notificationPeeking(notification,access,now)}));},()=>now);previews.enable(true);
 const apply=async()=>{previews.tick(notificationDisposition({access,surfaceAvailable:available}));await Promise.all(pending.splice(0));await page.waitForTimeout(80);};
 const effects=[];
 const inbox={visible:true,synced:true,items:[],read:()=>{}};
 await page.exposeFunction('__noticeAction',async(name,args)=>{
  await runAction(name,args,{previews,inbox,allowed:true,writePrivate:async text=>effects.push(['copy',text]),open:async url=>effects.push(['open',url]),hasWhatsApp:()=>false});
  await Promise.all(pending.splice(0));return {ok:true};
 });
 const send=id=>previews.accept({id,createdAt:now,app:'Generated fixture',title:'Your export is ready',body:'This is generated test content.',icon:null});
 // Initial navigation can finish before the renderer mounts on a cold Windows runner.
 // Require acknowledgement by the actual bridge, including transitions back to false.
 const availability=async value=>{
  await page.waitForFunction(expected=>window.__confirmedAvailability===expected,value,{timeout:10000});
  assert.equal(available,value);
 };
 try{
  await page.goto(`http://127.0.0.1:${server.address().port}/`);await availability(true);await page.evaluate(()=>window.__ui({type:'visibility',value:false}));
  await page.evaluate(()=>{window.__frames=[];const start=performance.now(),sample=()=>{const r=document.querySelector('.island').getBoundingClientRect();window.__frames.push({ms:performance.now()-start,height:r.height});if(performance.now()-start<600)requestAnimationFrame(sample);};sample();});
  send('hidden');await apply();await page.getByText('Your export is ready',{exact:true}).waitFor();await page.waitForTimeout(650);
  const frames=await page.evaluate(()=>window.__frames);assert.ok(frames.some(x=>x.height>33&&x.height<71),'Notification animates through intermediate heights');assert.equal(Math.round((await page.locator('.island').boundingBox()).height),66);assert.ok(await page.locator('.notification-preview').isVisible());
  await page.screenshot({path:path.join(out,'generated-preview.png')});now+=5100;await apply();assert.equal(await page.locator('.notification-preview').count(),0);
  const appItem=(id,attribution,title,body)=>previews.accept({id,packageFamily:'Microsoft.YourPhone_8wekyb3d8bbwe',attribution,app:attribution,title,body,createdAt:now});
  now+=600;appItem('code','Google Messages','Sign-in code','Your verification code is 048216');await apply();
  await page.getByRole('button',{name:'Copy verification code'}).click();await page.getByText('Copied',{exact:true}).waitFor();
  assert.deepEqual(effects,[['copy','048216']]);await page.screenshot({path:path.join(out,'generated-code.png')});
  now+=5700;await apply();now+=600;appItem('chat','WhatsApp','Sample sender','A generated test message.');await apply();
  await page.getByRole('button',{name:'Draft reply'}).click();const draft=page.getByRole('form',{name:'Draft reply'});
  await draft.getByRole('textbox').fill('An unsent test draft.');await page.waitForTimeout(550);
  const frame=await page.locator('.island').boundingBox(),footer=await draft.getByRole('button',{name:'Copy & open'}).boundingBox();
  assert(footer.y+footer.height<frame.y+frame.height&&footer.x+footer.width<frame.x+frame.width);
  await page.screenshot({path:path.join(out,'generated-reply-draft.png')});
  await draft.getByRole('button',{name:'Copy & open'}).click();await draft.waitFor({state:'detached'});
  assert.deepEqual(effects.slice(1),[['copy','An unsent test draft.'],['open','https://web.whatsapp.com/']]);
  now+=600;appItem('email','Gmail','Sample subject','A generated email.');await apply();
  await page.getByRole('button',{name:'Open Gmail app'}).click();await page.locator('.notification-preview').waitFor({state:'detached'});
  assert.deepEqual(effects.at(-1),['open','https://mail.google.com/mail/']);
  now+=600;
  await page.evaluate(()=>{window.__ui({type:'visibility',value:true});window.__ui({type:'expand'});});await availability(false);send('while-open');await apply();assert.equal(await page.locator('.notification-preview').count(),0);now+=2000;
  await page.evaluate(()=>window.__ui({type:'forceCollapse'}));await availability(true);await apply();assert.equal(previews.active?.id,'while-open');assert.equal(previews.active.expires,now+5000,'Preview reading time starts after the menu closes');
  access={...access,previewAllowed:false,windowsMode:'priority-only',suppression:'do-not-disturb'};await page.evaluate(access=>window.__fixture({notificationAccess:access}),access);await apply();send('during-dnd');await apply();assert.equal(previews.active,null);
  await page.evaluate(()=>window.__ui({type:'settings'}));await page.getByText('Windows Do Not Disturb is on. New previews resume when Windows allows notifications.',{exact:true}).waitFor();
  const duringDnd=page.getByRole('switch',{name:'Show during Do Not Disturb',exact:true});
  assert.equal(await duringDnd.getAttribute('aria-checked'),'false');await duringDnd.click();assert.equal(await duringDnd.getAttribute('aria-checked'),'true');
  access={...access,previewAllowed:true,suppression:''};await page.evaluate(access=>window.__fixture({notificationAccess:access}),access);await apply();
  await page.getByText('Windows Do Not Disturb is on. New notifications appear briefly in the notch.',{exact:true}).waitFor();
  assert.equal(previews.active,null,'Opting in does not replay dismissed DND items');
  await page.evaluate(()=>{window.__ui({type:'closeSettings'});window.__ui({type:'forceCollapse'});});await availability(true);send('opted-in');await apply();
  await page.getByText('Your export is ready',{exact:true}).waitFor();assert.equal(previews.active.id,'opted-in');
  access={...access,previewAllowed:false,suppression:'locked-or-away'};await apply();
  assert.equal(previews.active,null,'Lock suppresses the active override preview');
  access={...access,previewAllowed:true,windowsMode:'unrestricted',suppression:''};await apply();assert.equal(previews.active,null,'DND items are discarded, never replayed');
  await page.evaluate(()=>window.__ui({type:'settings'}));
  await page.evaluate(access=>window.__fixture({notificationAccess:{...access,windowsMode:'unsupported'}}),access);await page.getByText('Uses Windows\u2019 basic notification check. This Windows version cannot report its separate Do Not Disturb state.',{exact:true}).waitFor();
  await page.evaluate(access=>window.__fixture({notificationAccess:{...access,previewAllowed:false,windowsMode:'unavailable',suppression:'windows-policy-unavailable'}}),access);await page.getByText('Windows notification preferences could not be checked. Previews are paused.',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);const receipt={at:new Date().toISOString(),coverage:'Headless renderer and production queue/policy; generated notification content only',actionFixtures:true,hiddenPeek:true,expandedDeferral:true,windowsRestriction:true,dndOptInPreview:true,lockGuard:true,noReplay:true,legacyFallbackExplanation:true,brokenPolicyExplanation:true,frames,errors};fs.writeFileSync(path.join(out,'renderer.json'),JSON.stringify(receipt,null,2));console.log(JSON.stringify({...receipt,frames:frames.length}));
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
