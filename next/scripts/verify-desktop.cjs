const {_electron:electron}=require('playwright');
const path=require('node:path');
const fs=require('node:fs/promises');
const assert=require('node:assert/strict');
const {checkStats,checkControls}=require('./layout-checks.cjs');

(async()=>{
 const root=path.resolve(__dirname,'..'),dir=path.join(root,'artifacts/verification/desktop');
 await fs.mkdir(dir,{recursive:true});
 const application=await electron.launch({executablePath:require('electron'),args:[root,'--verify'],timeout:30000});
 let page;const errors=[];
 try{
  page=await application.firstWindow();page.on('pageerror',e=>errors.push(e.message));
  await page.waitForFunction(()=>window.notch!==undefined);
  const assets=await page.evaluate(()=>({scripts:[...document.querySelectorAll('script[src]')].map(s=>s.src),styles:[...document.querySelectorAll('link[rel=stylesheet]')].map(s=>s.href)}));
  const builtHtml=await fs.readFile(path.join(root,'dist/index.html'),'utf8');
  for(const asset of [...assets.scripts,...assets.styles])assert.ok(builtHtml.includes(path.basename(new URL(asset).pathname)),'Desktop must load the current built assets');
  const until=Date.now()+30000;let state;
  do{state=await page.evaluate(()=>window.notch.getState());if(state.capabilities.audio&&state.stats?.cpuHistory.length>=2&&state.brightness!==null&&state.bluetooth)break;await page.waitForTimeout(250);}while(Date.now()<until);
  const profile=await application.evaluate(({app})=>app.getPath('userData'));
  await fs.writeFile(path.join(dir,'startup.json'),JSON.stringify({profile,capabilities:state.capabilities,errors:state.errors,audio:!!state.audio,stats:!!state.stats,brightness:state.brightness},null,2));
  assert.equal(state.capabilities.media,true);assert.ok(state.audio.devices.length>0);assert.equal(state.errors.native,undefined);
  assert.deepEqual(state.settings.tabOrder.filter(t=>!state.settings.hiddenTabs.includes(t)),['home','darch','media'],'Lean first-run navigation');assert.equal(state.timer.tasks.length,0);
  await page.evaluate(async()=>{await window.notch.command('settings.update',{keepOpen:true});await window.notch.command('window.expand');});
  await page.getByRole('tab',{name:'Home',exact:true}).waitFor();
  const firstRunTabs=await page.getByRole('tab').evaluateAll(tabs=>tabs.map(t=>t.getAttribute('aria-label')));
  assert.equal(firstRunTabs.length,3,'First run has Home, Darch and Media');
  await page.evaluate(()=>window.notch.command('settings.update',{keepOpen:true}));await page.waitForTimeout(600);
  await page.screenshot({path:path.join(dir,'home.png')});const home=await page.locator('.island').boundingBox();
  assert.ok(Math.abs(home.width-640)<1&&Math.abs(home.height-330)<1);
  const geometry={};
  for(const [tab,name] of [['System stats','stats'],['Controls','controls'],['Now playing','media'],['Bluetooth','bluetooth'],['Teleprompter','teleprompter']]){
   await application.evaluate(({BrowserWindow},tab)=>BrowserWindow.getAllWindows()[0].webContents.send('notch:ui',{type:'selectTab',value:tab}),name);await page.waitForTimeout(600);
   if(name==='stats'){geometry.stats=await checkStats(page);assert.ok((await page.locator('.cpu-sparkline polyline').getAttribute('points')).split(' ').length>=2,'CPU history must come from live samples');}
   if(name==='controls')geometry.controls=await checkControls(page);
   if(name==='media'){
    const button=await page.getByRole('button',{name:'Fullscreen listening room',exact:true}).boundingBox();assert.ok(Math.abs(button.width-90)<1&&Math.abs(button.height-26)<1);
    const backdrop=await page.locator('.mr-room').boundingBox();assert.ok(backdrop.width>500&&backdrop.height>180,'Compact media backdrop');
    await page.getByRole('button',{name:'Switch audio output',exact:true}).click();assert.ok(await page.getByRole('group',{name:'Available audio outputs'}).isVisible());assert.ok(await page.locator('.mr-output-pop>button').count()>0,'Live output enumeration');await page.getByRole('button',{name:'Switch audio output',exact:true}).click();
   }
   if(name==='bluetooth'){const rows=await page.locator('.device-card').evaluateAll(rows=>rows.map(r=>r.getBoundingClientRect().height));assert.ok(rows.every(h=>Math.abs(h-46)<1));geometry.bluetoothRows=rows;}
   if(name==='teleprompter'){
    await page.getByRole('button',{name:'Next line',exact:true}).click();await page.getByText('Line 2 of 3',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Next line',exact:true}).press('ArrowUp');await page.getByText('Line 1 of 3',{exact:true}).waitFor();
   }
   await page.screenshot({path:path.join(dir,name+'.png')});
  }
  await application.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.send('notch:ui',{type:'selectTab',value:'focus'}));
  await page.getByLabel('New task').fill('Native verification');await page.getByLabel('New task').press('Enter');await page.getByText('Native verification',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Start timer',exact:true}).click();await page.waitForTimeout(2300);
  const running=await page.evaluate(()=>window.notch.getState());assert.equal(running.timer.running,true);assert.ok(running.timer.remaining<1500);
  await page.getByRole('button',{name:'Pause timer',exact:true}).click();await page.getByRole('button',{name:'Reset timer',exact:true}).click();await page.screenshot({path:path.join(dir,'focus.png')});
  const opened=application.waitForEvent('window',{predicate:w=>w!==page,timeout:10000});await page.getByRole('button',{name:'Settings',exact:true}).click();
  const settings=await opened;await settings.waitForLoadState();await settings.screenshot({path:path.join(dir,'settings.png')});await Promise.all([settings.waitForEvent('close'),settings.getByRole('button',{name:'Close settings',exact:true}).click().catch(e=>{if(!settings.isClosed())throw e;})]);
  assert.deepEqual(errors,[]);
  const result={at:new Date().toISOString(),arch:process.arch,profile,assets,firstRunTabs,home,geometry,nativeCapabilities:state.capabilities,liveServices:{audio:state.audio.output,brightness:state.brightness,cpu:state.stats.cpu,media:state.media?'active':'empty'},timerRemaining:running.timer.remaining,errors};
  await fs.writeFile(path.join(dir,'results.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify({home,firstRunTabs:firstRunTabs.length,liveAudio:!!state.audio,liveStats:!!state.stats,timerRemaining:running.timer.remaining,statsClear:true,errors}));
 }catch(e){await fs.writeFile(path.join(dir,'failure.json'),JSON.stringify({at:new Date().toISOString(),error:String(e)},null,2));if(page)await page.screenshot({path:path.join(dir,'failure.png')}).catch(()=>{});throw e;}
 finally{await application.close();}
})().catch(e=>{console.error(e);process.exit(1);});
