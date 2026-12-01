'use strict';
const {_electron}=require('playwright'),path=require('node:path'),fs=require('node:fs/promises'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),out=path.join(root,'artifacts/verification/home-native'),fixture=await fs.mkdtemp(path.join(os.tmpdir(),'yuta-pocket-')),file=path.join(fixture,'Pocket verification.txt');await fs.writeFile(file,'An isolated file-pocket verification.');await fs.mkdir(out,{recursive:true});
 const app=await _electron.launch({executablePath:require('electron'),args:[root,'--verify']});
 try{
  const page=await app.firstWindow(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.waitForFunction(()=>window.notch);await page.evaluate(async()=>{await window.notch.command('settings.update',{keepOpen:true});await window.notch.command('window.expand');});await page.locator('.yh .companion.is-ready').waitFor();await page.waitForTimeout(650);
  await page.evaluate(()=>{const input=document.createElement('input');input.type='file';input.id='file-backed-fixture';input.style.display='none';document.body.appendChild(input);});await page.locator('#file-backed-fixture').setInputFiles(file);
  await page.evaluate(()=>{const data=new DataTransfer();data.items.add(document.querySelector('#file-backed-fixture').files[0]);document.querySelector('.yh').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:data}));});
  await page.locator('.yh .companion.is-chew').waitFor();await page.screenshot({path:path.join(out,'file-chew.png')});await page.waitForFunction(async()=>{const s=await window.notch.getState();return s.shelf.length===1;});await page.locator('.yh .companion.is-happy').waitFor();await page.screenshot({path:path.join(out,'file-kept.png')});assert.equal(await fs.readFile(file,'utf8'),'An isolated file-pocket verification.');
  const opened=app.waitForEvent('window',{predicate:w=>w!==page});await page.getByRole('button',{name:'Settings',exact:true}).click();const settings=await opened;await settings.getByRole('button',{name:'Companion',exact:true}).click();await settings.locator('.companion-picker .companion.is-ready').last().waitFor();assert.equal(await settings.getByRole('radio').count(),3);
  for(const name of ['Panda','Rika','Yuta']){const option=settings.getByRole('radio',{name:new RegExp(name)});await option.click();await page.waitForFunction(id=>window.notch.getState().then(s=>s.settings.companion===id),name.toLowerCase());}
  await settings.screenshot({path:path.join(out,'companion-settings.png')});assert.deepEqual(errors,[]);
  const receipt={at:new Date().toISOString(),evidence:'Real Electron preload and native file-backed drop, synthetic DOM drag event; not an Explorer pointer drag',fileKept:true,originalUnchanged:true,chewAndHappy:true,companionSettings:['yuta','panda','rika'],errors};await fs.writeFile(path.join(out,'results.json'),JSON.stringify(receipt,null,2));console.log(JSON.stringify(receipt));
 }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
