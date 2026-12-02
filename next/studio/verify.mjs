import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium} from 'playwright';

const root=fileURLToPath(new URL('../artifacts/motion-studio/',import.meta.url));
const types={'.html':'text/html','.css':'text/css','.js':'application/javascript','.png':'image/png'};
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
  const page=await browser.newPage({viewport:{width:1040,height:820},reducedMotion:'reduce'});
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto('http://127.0.0.1:'+server.address().port);
  const stage=page.frameLocator('iframe');
  await stage.getByRole('button',{name:'Open Notch'}).waitFor({state:'attached'});
  const cases={
    'Audio & calls':[['Music playback','.morph-music'],['Active microphone','.compact-voice'],['Incoming call','.idea-notch.ring']],
    Messages:[['Message received','.notification-preview'],['App notification','.notification-preview']],
    Connections:[['Bluetooth connected','.morph-device'],['Bluetooth disconnected','.morph-device'],['USB accessory','.idea-notch.usb'],['Charger connected','.morph-power'],['Charger unplugged','.morph-power'],['Low battery','.morph-batteryCritical']],
    Voice:[['Flow dictation','.flow-surface.phase-complete'],['Flow cancelled','.flow-surface.phase-cancelled'],['Flow error','.flow-surface.phase-error']],
    System:[['Volume','.system-hud'],['Mute','.system-hud'],['Brightness','.system-hud'],['Open and flatten','.island.slim'],['Screen edge light','.screen-edge-light'],['Camera activity','.privacy-dots .camera']],
    Activity:[['Focus timer','.morph-timerDone'],['Download','.morph-downloadDone'],['Screen recording','.closed-recording'],['Agent question','.agent-peek'],['Agent completion','.agent-completion'],['Companion file pocket','.companion-chew,.yh .mood-chew,.yh .phase-chew,.yh .is-chewing,.yh .is-chew']]
  };
  const library=page.getByRole('region',{name:'Event library'});
  let count=0;
  for(const [group,items] of Object.entries(cases)){
    await library.getByRole('button',{name:group,exact:true}).click();
    for(const [name,selector] of items){
      await library.locator('.scene-list button').filter({hasText:name}).first().click();
      if(name==='Companion file pocket')await stage.getByText('Keeping it close…',{exact:true}).waitFor({timeout:9000});
      else await stage.locator(selector).first().waitFor({timeout:12000});
      if(name==='Message received'){
        await page.getByLabel('Sample app').selectOption('Discord');await stage.locator('.notification-copy small').getByText('Discord').waitFor();
      }
      count++;
    }
  }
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
  assert.deepEqual(errors,[]);
  console.log('Passed '+count+' scenes, app selection, sensory controls, stop, and three viewport widths');
}finally{await browser?.close();server.close();}
