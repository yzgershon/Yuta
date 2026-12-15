import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium} from 'playwright';
import {verifyNotificationActions} from './notifications/verify.mjs';
import {verifyWorkspace} from './workspace/verify.mjs';
import {verifyLiveNotch} from './live/verify.mjs';

const root=fileURLToPath(new URL('../artifacts/motion-studio/',import.meta.url));
const types={'.html':'text/html','.css':'text/css','.js':'application/javascript','.png':'image/png','.jpg':'image/jpeg'};
const server=createServer(async(req,res)=>{
  const name=new URL(req.url,'http://localhost').pathname;
  const file=path.resolve(root,'.'+(name==='/'?'/index.html':name));
  if(!file.startsWith(root)){res.writeHead(404).end();return;}
  try{res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(await readFile(file));}
  catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await chromium.launch({channel:'msedge',headless:true});
  await verifyLiveNotch(browser,'http://127.0.0.1:'+server.address().port);
  await verifyNotificationActions(browser,'http://127.0.0.1:'+server.address().port);
  await verifyWorkspace(browser,'http://127.0.0.1:'+server.address().port);
  const page=await browser.newPage({viewport:{width:1040,height:820},reducedMotion:'reduce'});
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto('http://127.0.0.1:'+server.address().port);
  const stage=page.frameLocator('iframe');
  await stage.getByRole('button',{name:'Open Notch'}).waitFor({state:'attached'});
  const stageFrame=page.frames().find(f=>f.url().includes('stage.html'));
  const cases={
    'Audio & calls':[['Music playback','.morph-music'],['Active microphone','.compact-voice'],['Incoming call','.connection-notice.ring,.idea-notch.ring']],
    Messages:[['Message received','.notification-preview'],['App notification','.notification-preview']],
    Connections:[['Bluetooth connected','.morph-device'],['Bluetooth disconnected','.morph-device'],['USB accessory','.connection-notice.usb,.idea-notch.usb'],['Charger connected','.morph-power'],['Charger unplugged','.morph-power'],['Low battery','.morph-batteryCritical']],
    Voice:[['Flow dictation','.flow-surface.phase-complete'],['Flow cancelled','.flow-surface.phase-cancelled'],['Flow error','.flow-surface.phase-error']],
    System:[['Volume','.system-hud'],['Mute','.system-hud'],['Brightness','.system-hud'],['Open and flatten','.island.slim'],['Screen edge light','.screen-edge-light'],['Camera activity','.privacy-dots .camera']],
    Activity:[['Focus timer','.morph-timerDone'],['Download','.morph-downloadDone'],['Screen recording','.closed-recording'],['Agent question','.agent-peek'],['Agent completion','.agent-completion'],['Companion file pocket','.companion-chew,.yh .mood-chew,.yh .phase-chew,.yh .is-chewing,.yh .is-chew']]
  };
  const library=page.getByRole('region',{name:'Event library'});
  let count=0;
  for(const design of ['Refined','Original']){
    await page.getByRole('button',{name:design,exact:true}).click();
    await stage.locator('html[data-design="'+design.toLowerCase()+'"]').waitFor({state:'attached'});
    for(const [group,items] of Object.entries(cases)){
      await library.getByRole('button',{name:group,exact:true}).click();
      for(const [name,selector] of items){
        await library.locator('.scene-list button').filter({hasText:name}).first().click();
        if(name==='Companion file pocket')await stage.getByText('Keeping it close…',{exact:true}).waitFor({timeout:9000});
        else await stage.locator(selector).first().waitFor({timeout:12000});
        if(name==='Message received'){
          await page.getByLabel('Sample app').selectOption('Discord');await stage.locator('.notification-copy small').getByText('Discord').waitFor();
        }
        if(name==='Agent question'&&design==='Refined'){
          await stage.getByRole('button',{name:'Reply',exact:true}).click();
          const answer=stage.getByRole('form',{name:'Reply to Claude'});
          await answer.getByRole('button',{name:'Soft spring'}).click();
          // Simulate taking longer to answer than the original six-second animation.
          await page.waitForTimeout(6200);
          await answer.getByRole('button',{name:'Send answer'}).click();
          await answer.getByRole('status').getByText('Answer sent to Claude.').waitFor();
        }
        count++;
      }
    }
  }
  await page.getByRole('button',{name:'Refined',exact:true}).click();
  await page.getByRole('button',{name:'Appearance'}).click();await page.getByLabel('Sensory glow').uncheck();
  await page.getByLabel('Background').selectOption('aurora');
  await library.getByRole('button',{name:'Voice',exact:true}).click();
  await stage.locator('.flow-surface').waitFor();
  assert.equal(await stage.locator('.sensory-halo').count(),0);
  await page.getByRole('button',{name:'Stop preview'}).click();
  await stage.getByRole('button',{name:'Open Notch'}).waitFor();
  for(const width of [375,768,1100]){
    await page.setViewportSize({width,height:760});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.setViewportSize({width:390,height:732});
  await library.getByRole('button',{name:'Connections',exact:true}).click();
  await library.getByRole('button',{name:'Charger connected',exact:true}).click();
  await stage.locator('.morph-power').waitFor();
  const shell=stage.locator('.island');
  const refined=await shell.boundingBox();
  assert(refined&&Math.abs(refined.width-210)<2);
  assert(await shell.evaluate(el=>getComputedStyle(el,'::before').clipPath.startsWith('shape(')));
  await page.getByRole('button',{name:'Original',exact:true}).click();
  await stage.locator('html[data-design=original] .morph-power').waitFor();
  await stageFrame.waitForFunction(()=>document.querySelector('.island')?.getBoundingClientRect().width>275);
  const original=await shell.boundingBox();
  assert(original&&original.width>refined.width+60);
  assert.equal(await shell.evaluate(el=>getComputedStyle(el,'::before').clipPath),'none');
  await page.getByRole('button',{name:'Refined',exact:true}).click();
  await library.getByRole('button',{name:'Voice',exact:true}).click();
  // The phase mounts before the outer shell receives its new dimensions.
  // Check the design height before comparing the scaled on-screen geometry.
  const waitForFlowSize=(phase,height)=>stageFrame.waitForFunction(({phase,height})=>{
    const box=document.querySelector('.island');
    return box?.querySelector('.phase-'+phase) && box.offsetHeight===height;
  },{phase,height},{timeout:9000});
  await waitForFlowSize('listening',98);
  const listening=await shell.boundingBox();
  await waitForFlowSize('complete',60);
  await stageFrame.waitForFunction(()=>document.querySelector('.island')?.getBoundingClientRect().height<=61);
  const finished=await shell.boundingBox();
  assert(listening&&finished&&finished.height<listening.height-25);
  await page.getByRole('button',{name:'Stop preview'}).click();
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.reload();
  await stage.locator('.morph-music').waitFor();
  await library.getByRole('button',{name:'Connections',exact:true}).click();
  await page.getByRole('button',{name:'Stop preview'}).click();
  await page.waitForTimeout(600);
  const framePage=page.frames().find(f=>f.url().includes('stage.html'));
  await framePage.evaluate(()=>{window.__widths=[];const start=performance.now();function sample(){window.__widths.push(document.querySelector('.island').getBoundingClientRect().width);if(performance.now()-start<2100)requestAnimationFrame(sample)}sample()});
  await page.getByRole('button',{name:'Replay',exact:true}).click();
  await page.waitForTimeout(1500);
  const widths=await framePage.evaluate(()=>window.__widths),low=Math.min(...widths),high=Math.max(...widths);
  assert(high-low>24&&widths.filter(w=>w>low+2&&w<high-2).length>=3,'Shell must resolve through intermediate widths');
  assert.deepEqual(errors,[]);
  console.log('Passed '+count+' scene/design combinations, sizing, intermediate motion, app selection, sensory controls, stop, and three viewport widths');
}finally{await browser?.close();server.close();}
