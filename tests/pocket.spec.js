import {test,expect} from '@playwright/test';
import {useNativeBridge} from './native-bridge.fixture.js';

test('Music and Clipboard remain on Home alongside the working pocket entry point',async({page})=>{
 await page.setViewportSize({width:760,height:366});
 await useNativeBridge(page,{startSection:'Home'});
 await expect(page.locator('.media-card')).toBeVisible();await expect(page.locator('.home-clipboard')).toBeVisible();
 await page.getByRole('button',{name:'File pocket',exact:true}).click();
 await expect(page.getByRole('tabpanel',{name:'Pocket',exact:true})).toBeVisible();
 await expect(page.locator('.pocket-character .sprite')).toHaveAttribute('data-character','yuta');
 await page.getByRole('button',{name:'Add files',exact:true}).click();
 await expect(page.locator('.pocket-item')).toHaveCount(1);await expect(page.locator('.pocket-character .sprite')).toHaveAttribute('data-mood','eating');
 const bounds=await page.locator('.pocket-character .sprite').boundingBox();
 await expect(page.locator('.pocket-character .sprite')).toHaveAttribute('data-mood','happy');
 expect(await page.locator('.pocket-character .sprite').boundingBox()).toEqual(bounds);
 for(const [label,method] of [['Open Project brief.pdf','pocketOpen'],['Paste Project brief.pdf','pocketPaste'],['Show Project brief.pdf in folder','pocketReveal']]){
  await page.getByRole('button',{name:label,exact:true}).click();
  expect(await page.evaluate(method=>window.__nativeFixture.calls.some(c=>c.method===method&&c.args.id==='file-1'),method)).toBe(true);
 }
 await page.locator('.pocket-item').hover();await page.getByRole('button',{name:'Remove Project brief.pdf from pocket'}).click();await expect(page.locator('.pocket-item')).toHaveCount(0);
 await page.getByRole('tab',{name:'Home',exact:true}).click();await expect(page.locator('.media-card')).toBeVisible();await expect(page.locator('.home-clipboard')).toBeVisible();
 expect(await page.evaluate(()=>window.__yutaErrors)).toEqual([]);
});

test('companion settings persist and file errors restore the pocket without a false success',async({page})=>{
 await page.setViewportSize({width:760,height:366});await useNativeBridge(page,{startSection:'Settings'});
 await page.getByRole('button',{name:'Panda',exact:true}).click();await expect(page.getByRole('button',{name:'Panda',exact:true})).toHaveAttribute('aria-pressed','true');
 expect(await page.evaluate(()=>window.__nativeFixture.state.settings.companion)).toBe('panda');
 await page.getByRole('button',{name:'File pocket',exact:true}).click();await expect(page.locator('.pocket-character .sprite')).toHaveAttribute('data-character','panda');
 await page.evaluate(()=>window.__nativeFixture.pocketFailure=true);await page.getByRole('button',{name:'Add files',exact:true}).click();
 await expect(page.locator('#toast')).toHaveText('The file is unavailable.');await expect(page.locator('.pocket-character .sprite')).toHaveAttribute('data-mood','idle');await expect(page.getByRole('button',{name:'Add files',exact:true})).toBeEnabled();
});

test('real file drop protocol, reduced motion and the fixed pocket frame',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width:760,height:366});await useNativeBridge(page,{startSection:'Home'});
 await page.locator('#yuta').evaluate(el=>{const data=new DataTransfer();data.items.add(new File(['fixture'],'User supplied.txt',{type:'text/plain'}));el.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:data}));});
 await expect(page.locator('.pocket-item')).toHaveCount(1);expect(await page.evaluate(()=>window.__nativeFixture.droppedNames)).toEqual(['User supplied.txt']);
 await expect(page.locator('.pocket-character .sprite')).toHaveAttribute('data-mood','happy');
 const geometry=await page.evaluate(()=>{const panel=document.querySelector('#panel'),r=panel.getBoundingClientRect(),s=document.querySelector('.pocket-shelf').getBoundingClientRect(),w=document.querySelector('.pocket-well').getBoundingClientRect();return {overflow:panel.scrollHeight-panel.clientHeight,right:s.right<=r.right,bottom:Math.max(s.bottom,w.bottom)<=r.bottom};});
 expect(geometry).toEqual({overflow:0,right:true,bottom:true});expect(await page.evaluate(()=>window.__yutaErrors)).toEqual([]);
 await page.screenshot({path:'artifacts/pocket-live-fixture.png'});
});
