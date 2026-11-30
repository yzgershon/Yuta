import {test,expect} from '@playwright/test';
import {useNativeBridge} from './native-bridge.fixture.js';
import {studioViews} from '../ui/studio.js';

async function open(page,name){await page.evaluate(name=>window.__nativeFixture.emit('navigate',name),name);await expect(page.getByRole('tabpanel',{name,exact:true})).toBeVisible();}

test('each compact widget fits its native viewport and can return to Darch',async({page})=>{
 await useNativeBridge(page,{startSection:'Home'});
 for(const name of ['Studio','Music','Clipboard','Pocket','Teleprompter','Convert','Controls','Voice']){
  const [width,height]=studioViews[name];await page.setViewportSize({width,height});await open(page,name);
  const box=await page.locator('#panel').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,bottom:el.getBoundingClientRect().bottom,body:document.body.scrollWidth}));
  expect(box.scroll,`${name} horizontal clipping`).toBeLessThanOrEqual(box.width+1);expect(box.body).toBeLessThanOrEqual(width);expect(box.bottom).toBeLessThanOrEqual(height+1);
  for(const b of await page.locator('#panel button').all()){const bounds=await b.boundingBox();if(bounds){expect(bounds.y+bounds.height,`${name} button bottom`).toBeLessThanOrEqual(height+1);}}
  await page.getByRole('tab',{name:'Darch',exact:true}).click();await expect(page.getByRole('tabpanel',{name:'Today',exact:true})).toBeVisible();
 }
 expect(await page.evaluate(()=>window.__yutaErrors)).toEqual([]);
});

test('detaching and docking retain the active widget and transcript',async({page})=>{
 await page.setViewportSize({width:540,height:366});await useNativeBridge(page,{startSection:'Teleprompter'});
 await page.getByLabel('Teleprompter script').fill('A script that stays with its widget.');await page.getByRole('button',{name:'Read script',exact:true}).click();
 await page.getByRole('button',{name:'Detach widget',exact:true}).click();await expect(page.locator('#yuta')).toHaveClass(/widget-detached/);
 await expect(page.locator('.studio-script')).toContainText('A script that stays');await page.getByRole('button',{name:'Dock widget',exact:true}).click();await expect(page.locator('#yuta')).not.toHaveClass(/widget-detached/);
 await expect(page.locator('.studio-script')).toContainText('A script that stays');
});

test('voice following advances on speech and releases the microphone when leaving',async({page})=>{
 await page.setViewportSize({width:540,height:366});await useNativeBridge(page,{startSection:'Teleprompter'});
 await page.getByLabel('Teleprompter script').fill('One two three four five six seven eight nine ten eleven twelve thirteen fourteen.');await page.getByRole('button',{name:'Read script',exact:true}).click();
 await page.getByRole('button',{name:'Follow my voice',exact:true}).click();await page.waitForTimeout(650);await expect(page.locator('[data-word="0"]')).toHaveClass('current');
 await page.evaluate(()=>window.__nativeFixture.emit('voiceActivity',{speaking:true,level:.1}));await page.waitForTimeout(650);expect(await page.locator('.studio-script .past').count()).toBeGreaterThan(0);
 await page.evaluate(()=>window.__nativeFixture.emit('voiceActivity',{speaking:false,level:0}));const current=await page.locator('.studio-script .current').getAttribute('data-word');await page.waitForTimeout(650);await expect(page.locator('.studio-script .current')).toHaveAttribute('data-word',current);
 await page.getByRole('tab',{name:'Darch',exact:true}).click();await expect.poll(()=>page.evaluate(()=>window.__nativeFixture.microphoneActive)).toBe(false);
});

test('canceling or leaving dictation during recognition never inserts a late transcript',async({page})=>{
 await page.setViewportSize({width:460,height:366});await useNativeBridge(page,{startSection:'Voice',delays:{dictationStop:700}});
 for(const leave of [false,true]){
  await open(page,'Voice');await page.getByRole('button',{name:'Start dictation',exact:true}).click();await page.getByRole('button',{name:'Finish & insert',exact:true}).click();
  if(leave)await page.getByRole('tab',{name:'Darch',exact:true}).click();else await page.getByRole('button',{name:'Cancel dictation',exact:true}).click();
  await page.waitForTimeout(800);expect(await page.evaluate(()=>window.__nativeFixture.calls.filter(c=>c.method==='dictationPaste').length)).toBe(0);
 }
});

test('PDF conversion uses the selected page and does not offer PDF as a fake output',async({page})=>{
 await page.setViewportSize({width:500,height:366});await useNativeBridge(page,{startSection:'Convert'});await page.getByRole('button',{name:'Choose file',exact:true}).click();
 await expect(page.getByRole('group',{name:'Output format'}).getByRole('button',{name:'PDF',exact:true})).toHaveCount(0);
 await page.locator('#convert-page').fill('2');await page.locator('#convert-page').blur();await page.getByRole('button',{name:'JPG',exact:true}).click();await page.getByRole('button',{name:'Save as JPG',exact:true}).click();
 await expect(page.locator('.convert-result')).toContainText('Saved Fixture-converted.jpg');expect(await page.evaluate(()=>window.__nativeFixture.calls.filter(c=>c.method==='conversionRun').at(-1).args)).toEqual({format:'JPG',page:2});
});

test('leaving while microphone startup is pending still stops capture',async({page})=>{
 await page.setViewportSize({width:540,height:366});await useNativeBridge(page,{startSection:'Teleprompter',delays:{voiceFollow:500}});
 await page.getByLabel('Teleprompter script').fill('A short script for checking cancellation.');await page.getByRole('button',{name:'Read script',exact:true}).click();await page.getByRole('button',{name:'Follow my voice',exact:true}).click();
 await page.getByRole('tab',{name:'Darch',exact:true}).click();await page.waitForTimeout(1100);expect(await page.evaluate(()=>window.__nativeFixture.microphoneActive)).toBe(false);await expect(page.getByRole('tabpanel',{name:'Today',exact:true})).toBeVisible();
});

test('rapid slider changes send the final value after a pending Windows write',async({page})=>{
 await page.setViewportSize({width:500,height:366});await useNativeBridge(page,{startSection:'Controls',delays:{volume:300}});await expect(page.getByRole('slider',{name:'Volume',exact:true})).toBeEnabled();
 await page.locator('#studio-volume').evaluate(el=>{el.value='20';el.dispatchEvent(new Event('change',{bubbles:true}));el.value='35';el.dispatchEvent(new Event('change',{bubbles:true}));el.value='70';el.dispatchEvent(new Event('change',{bubbles:true}));});
 await expect.poll(()=>page.evaluate(()=>window.__nativeFixture.calls.filter(c=>c.method==='volume').at(-1)?.args.value)).toBe(70);
});
