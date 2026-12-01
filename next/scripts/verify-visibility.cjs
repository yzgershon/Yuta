'use strict';
// Exercise actual main-process menu callbacks and renderer visibility in an isolated
// profile. Pointer coordinates are deterministic; no user's exclusion rules change.
const {_electron}=require('playwright'),path=require('node:path'),fs=require('node:fs/promises'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),application=await _electron.launch({executablePath:require('electron'),args:[root,'--verify']});
 try{
  const page=await application.firstWindow();await page.waitForFunction(()=>window.notch);await page.waitForTimeout(2500);
  await application.evaluate(({Menu,screen})=>{screen.getCursorScreenPoint=()=>({x:1100,y:700});global.testMenu=[];Menu.buildFromTemplate=items=>{global.testMenu=items;return{popup(){}};};});
  await page.evaluate(()=>window.notch.command('ui.contextMenu'));
  const labels=await application.evaluate(()=>global.testMenu.map(x=>x.label).filter(Boolean));assert.ok(labels.includes('Turn off for 1 hour'));
  await application.evaluate(()=>global.testMenu.find(x=>x.label==='Turn off for 1 hour').click());
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.island')).opacity==='0');
  const profile=await application.evaluate(({app})=>app.getPath('userData'));const snoozed=JSON.parse(await fs.readFile(path.join(profile,'visibility.json'),'utf8'));assert.ok(snoozed.snoozedUntil>Date.now()+3500000);
  await page.evaluate(()=>window.notch.command('window.expand'));await page.getByRole('tab',{name:'Home',exact:true}).waitFor();
  await application.evaluate(({screen,BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0].getBounds();screen.getCursorScreenPoint=()=>({x:w.x+w.width/2,y:w.y+100});});
  await page.waitForTimeout(2600);assert.equal(await page.locator('.island').evaluate(e=>getComputedStyle(e).opacity),'1','Explicit reveal remains open while pointer is inside');
  await page.evaluate(()=>window.notch.command('ui.contextMenu'));await application.evaluate(()=>global.testMenu.find(x=>x.label==='Resume now').click());
  const resumed=JSON.parse(await fs.readFile(path.join(profile,'visibility.json'),'utf8'));assert.equal(resumed.snoozedUntil,0);
  const result={at:new Date().toISOString(),evidence:'Isolated native Electron menu and renderer with deterministic pointer; no production rules modified',snooze:true,explicitReveal:true,pointerKeepsOpen:true,resume:true};await fs.mkdir(path.join(root,'artifacts/verification'),{recursive:true});await fs.writeFile(path.join(root,'artifacts/verification/visibility-menu.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }finally{await application.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
