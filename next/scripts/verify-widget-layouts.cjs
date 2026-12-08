'use strict';
// Real Widgets controller + built renderer, with simulated BrowserWindows and system data.
// No native windows, personal settings, phone, audio, or OS actions are used.
const {chromium}=require('playwright');
const {EventEmitter}=require('node:events');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {StateStore}=require('../desktop/state.cjs');
const {Widgets,WIDGET_PROFILES}=require('../desktop/widgets.cjs');
const root=path.resolve(__dirname,'..');
const option=(key,fallback)=>{const i=process.argv.indexOf(key);return i>=0?path.resolve(process.argv[i+1]):fallback;};
const dist=option('--dist',path.join(root,'dist')),out=option('--out',path.join(root,'artifacts/verification/widget-layouts'));
const viewArg=process.argv.indexOf('--views');
const selectedViews=viewArg<0?Object.keys(WIDGET_PROFILES):process.argv[viewArg+1].split(',');
assert.ok(selectedViews.length&&selectedViews.every(view=>WIDGET_PROFILES[view]),'--views must name supported widgets');

(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const report={at:new Date().toISOString(),evidence:'Built renderer and real widget controller with simulated windows/system data; no installed app or hardware',views:selectedViews,checks:[],screenshots:[],errors:[]};
 const check=(ok,label,detail)=>{report.checks.push({label,passed:!!ok,...(detail===undefined?{}:{detail})});assert.ok(ok,label+(detail===undefined?'':': '+JSON.stringify(detail)));};
 const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://local'),file=path.resolve(dist,'.'+(url.pathname==='/'?'/index.html':url.pathname));if(!file.startsWith(dist+path.sep))return res.writeHead(403).end();try{res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin=`http://127.0.0.1:${server.address().port}/`,browser=await chromium.launch({channel:'msedge',headless:true});
 const state=new StateStore(path.join(out,'fixture-state'));state.save=()=>{};
 state.data.settings={...state.data.settings,scale:1,keepOpen:true,theme:'none',batteryPercent:false,visualizerStyle:'off'};
 state.data.media={title:'A deliberately long fixture track title',artist:'Fixture artist',album:'Fixture record',source:'Fixture',artwork:null,playing:false,position:35,duration:180,updatedAt:Date.now(),canSeek:true};
 state.data.audio={volume:35,muted:false,output:'Fixture output',devices:[{id:'fixture',name:'Fixture output',active:true}],levels:Array(25).fill(0)};
 state.data.stats={cpu:18,cpuHistory:[7,15,12,18],memoryUsed:4e9,memoryTotal:16e9,down:2340000,up:74000,storageFree:120e9,storageTotal:512e9,battery:63,charging:false,uptime:120000};
 state.data.timer.tasks=Array.from({length:16},(_,i)=>({id:'fixture-task-'+i,text:'Fixture task '+(i+1)+(i===1?' with a longer title that should stay readable':''),done:i===2,createdAt:i}));
 state.data.lyrics={status:'synced',trackKey:'fixture',title:'Fixture title',artist:'Fixture artist',source:'Fixture',sourceId:1,synced:true,hasWordSync:false,lines:Array.from({length:12},(_,i)=>({timeMs:i*10000,text:'Original fixture lyric line '+(i+1)})),offsetMs:0,error:null,retryAt:null,updatedAt:Date.now()};
 state.data.agents={observing:true,providers:{},requests:[],sessions:[{id:'fixture-agent',provider:'codex',title:'Review the widget layout',cwd:'C:/Fixture',status:'working',connection:'gatedspace',step:'Checking small windows',summary:'Fixture summary. Verify that activity remains readable in a compact widget.',steps:Array.from({length:9},(_,i)=>({label:'Fixture activity '+i,at:Date.now()-i*10000}))}],gatedspace:{status:'connected',message:'Fixture connection'}};
 state.data.mirror={phase:'ready',devices:[],activeDevice:null,error:''};
 let context=await browser.newContext({viewport:{width:1000,height:720},deviceScaleFactor:1.5}),area={x:0,y:0,width:1280,height:720},nextId=0,manager;
 const pages=new Set(),commands=[],pending=[];
 const publish=async()=>{await Promise.all([...pages].filter(page=>!page.isClosed()).map(page=>page.evaluate(value=>window.__publish?.(value),state.data)));};
 class Window extends EventEmitter{
  constructor(options){super();this.id=++nextId;this.bounds={x:options.x,y:options.y,width:options.width,height:options.height};this.min=[options.minWidth,options.minHeight];this.pinned=options.alwaysOnTop;this.webContents={send:(_channel,event)=>{const job=this.page?.evaluate(value=>window.__ui(value),event);if(job)pending.push(job);}};}
  getBounds(){return {...this.bounds};}isDestroyed(){return !!this.destroyed;}isAlwaysOnTop(){return this.pinned;}setAlwaysOnTop(value){this.pinned=value;}
  setMinimumSize(w,h){this.min=[w,h];}setBounds(value){this.bounds={...value};if(this.page){this.resizeJob=this.page.setViewportSize({width:value.width,height:value.height});pending.push(this.resizeJob);}this.emit('resize');this.emit('move');}
  setContentProtection(){}setTitle(value){this.title=value;}show(){}showInactive(){}focus(){}isVisible(){return true;}getOpacity(){return 1;}getNativeWindowHandle(){return Buffer.from('fixture');}
  close(){this.emit('close');this.destroy();}destroy(){this.destroyed=true;this.emit('closed');if(this.page){pages.delete(this.page);pending.push(this.page.close());}}
 }
 const createPage=async(window,route)=>{
  const page=await context.newPage();pages.add(page);window.page=page;
  await page.setViewportSize(window.bounds?{width:window.bounds.width,height:window.bounds.height}:{width:1000,height:720});
  page.on('pageerror',error=>report.errors.push(error.message));
  await page.exposeFunction('__command',async(name,args={})=>{
   commands.push({name,args});
   try{
    let data;
    if(name.startsWith('widget.')){data=await manager.command(name,args,window.webContents);await Promise.all(pending.splice(0));}
    else if(name==='settings.update'){state.updateSettings(args);await publish();}
    else if(name.startsWith('timer.')){state.timer(name,args);await publish();}
    else if(name.startsWith('task.')){state.task(name,args);await publish();}
    else if(name==='media.playPause'){state.data.media.playing=!state.data.media.playing;state.data.media.updatedAt=Date.now();await publish();}
    else if(name==='media.seek'){state.data.media.position=args.position;await publish();}
    else if(name==='teleprompter.save'){state.data.teleprompter={...state.data.teleprompter,...args};await publish();}
    else if(name==='agents.changes')data=[];
    return {ok:true,data};
   }catch(error){return {ok:false,error:error.message};}
  });
  await page.addInitScript(initial=>{
   let state=initial;const updates=[],events=[];
   window.__publish=value=>{state=value;updates.forEach(fn=>fn(structuredClone(state)));};window.__ui=event=>events.forEach(fn=>fn(event));
   window.notch={getState:async()=>structuredClone(state),subscribe:fn=>{updates.push(fn);return()=>updates.splice(updates.indexOf(fn),1);},onUi:fn=>{events.push(fn);return()=>events.splice(events.indexOf(fn),1);},subscribeLevels:()=>()=>{},command:(name,args)=>window.__command(name,args)};
  },state.data);
  await page.goto(origin+route);
  return page;
 };
 manager=new Widgets({directory:path.join(out,'fixture-profile-'+Date.now()),options:value=>value,secure:()=>{},route:(window,route)=>createPage(window,route),settings:()=>state.data.settings,onDock:()=>{},electron:{BrowserWindow:Window,screen:{getDisplayMatching:()=>({workArea:area}),getPrimaryDisplay:()=>({workArea:area})}}});
 const settle=async()=>{await Promise.all(pending.splice(0));};
 const shot=async(page,name)=>{await page.waitForTimeout(200);await page.screenshot({path:path.join(out,name+'.png')});report.screenshots.push(name+'.png');};
 const geometry=async(page,label)=>{
  const geometry=await page.evaluate(()=>{
   const shell=document.querySelector('.detached-widget'),content=document.querySelector('.widget-content'),header=document.querySelector('.widget-header');
   const rect=node=>{const r=node.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height};};
   return{shell:rect(shell),content:rect(content),header:rect(header),viewport:{w:innerWidth,h:innerHeight},scroll:content.scrollHeight,client:content.clientHeight,horizontal:content.scrollWidth-content.clientWidth};
  });
  check(geometry.shell.w<=geometry.viewport.w+1&&geometry.shell.h<=geometry.viewport.h+1,label+': shell fits viewport',geometry);
  check(geometry.content.h>=100&&geometry.horizontal<=2,label+': usable content without horizontal overflow',geometry);
  for(const control of ['Close widget','Return to notch','Resize widget']){
   const button=page.getByRole('button',{name:control,exact:true});
   const hit=await button.evaluate(element=>{const r=element.getBoundingClientRect();return element.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
   check(hit,label+': '+control+' hit target is unobstructed');
  }
 };
 const functional=async(page,view)=>{
  if(view==='focus'){
   check(await page.locator('.tasks').count()===0,'Focus mounts no task list');
   await page.getByRole('button',{name:'Start timer',exact:true}).click();check(commands.at(-1).name==='timer.toggle','Focus start uses timer command');
   await page.getByRole('button',{name:'Pause timer',exact:true}).click();
  }else if(view==='checklist'){
   check(await page.locator('.focus-left').count()===0,'Tasks mounts no timer');
   const text='A new widget fixture task '+state.data.timer.tasks.length;
   await page.getByRole('textbox',{name:'New task'}).fill(text);await page.getByRole('textbox',{name:'New task'}).press('Enter');
   await page.getByRole('button',{name:text,exact:true}).waitFor();check(state.data.timer.tasks.some(task=>task.text===text),'Tasks add works from its own widget');
  }else if(view==='media'){
   check(await page.locator('.mr-stage').count()===0,'Music mounts player without a lyric pane');
   await page.getByRole('button',{name:'Next track',exact:true}).click();check(commands.at(-1).name==='media.next','Music next control reachable');
   await page.getByRole('button',{name:'Switch audio output',exact:true}).click();check(await page.getByRole('group',{name:'Available audio outputs'}).isVisible(),'Music output selector opens');await page.keyboard.press('Escape');
  }else if(view==='lyrics'){
   check(await page.locator('.mr-player').count()===0&&await page.locator('.mr-stage').count()===1,'Lyrics mounts its own stage and small track header');
   await page.getByRole('button',{name:/Lyrics ·/}).click();await page.getByRole('dialog',{name:'Lyrics options'}).waitFor();
   const menu=await page.getByRole('dialog',{name:'Lyrics options'}).boundingBox();check(menu.x>=0&&menu.y>=0&&menu.x+menu.width<=page.viewportSize().width+1,'Lyrics options stay inside the widget',menu);await page.keyboard.press('Escape');
  }else if(view==='now'){
   check(await page.locator('.widget-battery').count()===1&&await page.locator('.widget-battery-percent').count()===0,'Now battery ring obeys hidden percentage setting');
   state.data.settings.batteryPercent=true;await publish();check(await page.locator('.widget-battery-percent').innerText()==='63%','Now percentage appears when enabled');state.data.settings.batteryPercent=false;await publish();
  }else if(view==='stats'){
   await page.getByRole('button',{name:'Open Task Manager',exact:true}).click();check(commands.at(-1).args.target==='taskManager','System footer remains reachable');
  }else if(view==='teleprompter'){
   await page.getByRole('button',{name:'Edit script',exact:true}).click();await page.getByRole('textbox',{name:'Teleprompter script'}).fill('Widget fixture paragraph one.\nWidget fixture paragraph two.');await page.getByRole('button',{name:'Save script',exact:true}).click();
   check(state.data.teleprompter.script.includes('Widget fixture'),'Teleprompter edit/save remains reachable');
  }else if(view==='agents'){
   await page.getByRole('button',{name:/Review the widget layout.*Codex/}).click();
   await page.getByRole('button',{name:'Changed files',exact:true}).click();
   await page.getByText('No tracked changes in this folder.',{exact:true}).waitFor();
   check(commands.some(command=>command.name==='agents.changes'),'Work changes are accessible in the widget');
   await page.getByRole('button',{name:'Changed files',exact:true}).click();
   await page.getByRole('button',{name:'Sessions',exact:true}).click();
  }
 };
 try{
  // Entry from the standalone widget action, then real controller navigation.
  const island=new Window({x:0,y:0,width:1000,height:720,minWidth:0,minHeight:0,alwaysOnTop:true});
  const home=await createPage(island,'');await home.getByRole('button',{name:'Open Notch',exact:true}).waitFor();await home.evaluate(()=>window.__ui({type:'expand',value:'hotkey'}));
  await home.getByRole('button',{name:'Open Now widget',exact:true}).click();
  await home.waitForTimeout(100);const opened=manager.windows()[0];check(opened?.widgetView==='now','Standalone widget action opens Now');await opened.page.locator('.detached-widget').waitFor();
  await opened.page.getByRole('combobox',{name:'Widget view'}).selectOption('network');await opened.page.locator('[data-widget-view=network]').waitFor();check(opened.bounds.height===WIDGET_PROFILES.network.size[1],'Widget selector restores function-specific default size');
  await manager.command('widget.resize',{width:400,height:270},opened.webContents);await settle();
  await opened.page.getByRole('combobox',{name:'Widget view'}).selectOption('now');await opened.page.locator('[data-widget-view=now]').waitFor();
  await opened.page.getByRole('combobox',{name:'Widget view'}).selectOption('network');await opened.page.locator('[data-widget-view=network]').waitFor();check(opened.bounds.width===400&&opened.bounds.height===270,'Widget navigation restores user-resized bounds');
  opened.close();await settle();await home.close();pages.delete(home);manager.saved={};
  for(const view of selectedViews){
   const profile=WIDGET_PROFILES[view];
   const window=await manager.open(view),page=window.page;await page.locator('.detached-widget').waitFor();
   await geometry(page,view+' default');await functional(page,view);await shot(page,view+'-default');
   await manager.command('widget.resize',{width:profile.min[0],height:profile.min[1]},window.webContents);await settle();
   await geometry(page,view+' minimum');await functional(page,view);
   if(view==='checklist'){const add=page.getByRole('textbox',{name:'New task'});await add.scrollIntoViewIfNeeded();check(await add.isVisible(),'Minimum Tasks composer reachable');}
   if(view==='stats'){await page.getByRole('button',{name:'Open Task Manager'}).scrollIntoViewIfNeeded();}
   if(view==='mirror'){
    const setup=page.getByRole('button',{name:/Set up Wi-Fi/});
    const content=await page.locator('.widget-content').boundingBox();
    await page.mouse.move(content.x+content.width/3,content.y+content.height/2);
    let reachable=false,wheels=0;
    for(;wheels<12;wheels++){
     const hit=await setup.evaluate(element=>{const r=element.getBoundingClientRect(),clip=document.querySelector('.widget-content').getBoundingClientRect();return {reachable:r.top>=clip.top&&r.bottom<=clip.bottom&&element.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),direction:r.top<clip.top?-1:1};});
     if(hit.reachable){reachable=true;break;}
     await page.mouse.wheel(0,hit.direction*48);await page.waitForTimeout(70);
    }
    check(reachable,'Minimum mirror setup action is reachable with normal scrolling',{wheels});
    await setup.click();await page.locator('.mirror-wireless').waitFor();
    await page.getByRole('button',{name:'Already paired',exact:true}).click();
    await page.getByLabel('Connection address',{exact:true}).fill('192.168.1.24:37125');
    await page.getByRole('button',{name:'Connect phone',exact:true}).click();
    check(commands.at(-1).name==='mirror.connect','Minimum mirror Wi-Fi connection form can be completed');
   }
   await shot(page,view+'-minimum');
   const beforeWidth=window.bounds.width;await page.getByRole('button',{name:'Resize widget',exact:true}).focus();await page.keyboard.press('ArrowRight');await page.waitForFunction(width=>innerWidth===width,beforeWidth+20);check(window.bounds.width===beforeWidth+20,view+': keyboard resize is routed through the real controller');
   window.close();await settle();
  }
  await context.close();context=await browser.newContext({deviceScaleFactor:1.3});area={x:0,y:0,width:640,height:480};state.data.settings.scale=1.3;manager.saved={};
  for(const view of ['media','checklist','lyrics','stats','teleprompter','mirror'].filter(view=>selectedViews.includes(view))){
   const window=await manager.open(view),page=window.page;await page.locator('.detached-widget').waitFor();await geometry(page,view+' small-display 1.3');await shot(page,view+'-small-display-1.3');window.close();await settle();
  }
  check(report.errors.length===0,'No renderer exceptions',report.errors);
 }catch(error){report.failure=error.stack;process.exitCode=1;for(const page of pages)if(!page.isClosed())await page.screenshot({path:path.join(out,'failure-'+pages.size+'.png')}).catch(()=>{});}
 finally{manager.close();await settle();fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({checks:report.checks.length,failed:report.checks.filter(c=>!c.passed).length,screenshots:report.screenshots.length,error:report.failure,receipt:path.join(out,'results.json')},null,2));await browser.close();await new Promise(resolve=>server.close(resolve));}
})();
