const {checkStats,checkControls}=require('./layout-checks.cjs');
const {chromium}=require('playwright');const fs=require('node:fs/promises');const path=require('node:path');const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:900,height:600},deviceScaleFactor:2});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const dir=path.resolve(__dirname,'../artifacts/verification/ui');await fs.mkdir(dir,{recursive:true});await page.goto('http://127.0.0.1:5194/');await page.getByRole('tab',{name:'Home',exact:true}).waitFor();
 assert.equal(await page.getByRole('tab').count(),10,'Fresh preview starts with ten tabs');await page.screenshot({path:path.join(dir,'first-run-home.png')});
 await page.getByRole('button',{name:'Keep open',exact:true}).click();
 await page.getByRole('button',{name:'Settings',exact:true}).last().click();await page.getByRole('button',{name:'Widgets',exact:true}).click();await page.getByRole('switch',{name:'Show Drop Shelf',exact:true}).click();await page.getByRole('switch',{name:'Show Volume mixer',exact:true}).click();await page.getByRole('button',{name:'Close settings',exact:true}).click();
 const sizes={Home:[640,330],'Now playing':[620,290],Controls:[620,240],Bluetooth:[620,260],Clipboard:[640,360],'Focus timer':[620,340],Weather:[620,300],Teleprompter:[620,300],'Screenshot & recording':[620,250],'System stats':[620,294],'Drop Shelf':[640,340],'Volume mixer':[640,360]};const results=[];
 for(const [name,size] of Object.entries(sizes)){
  await page.getByRole('tab',{name,exact:true}).click();await page.waitForTimeout(550);
  const box=await page.locator('.island').boundingBox();assert.ok(Math.abs(box.width-size[0])<1&&Math.abs(box.height-size[1])<1,`${name} geometry`);
  const overflows=await page.locator('.panel-body').evaluate(el=>[el.scrollWidth>el.clientWidth+1,el.scrollHeight>el.clientHeight+1]);assert.deepEqual(overflows,[false,false],`${name} outer clipping`);
  if(name==='System stats')await checkStats(page);if(name==='Controls')await checkControls(page);
  await page.screenshot({path:path.join(dir,name.replace(/[^a-z]+/gi,'-').toLowerCase()+'.png')});results.push({name,box,overflows});
 }
 await page.getByRole('tab',{name:'Focus timer',exact:true}).click();await page.getByLabel('New task').fill('Verify the compact interface');await page.getByLabel('New task').press('Enter');await page.getByText('Verify the compact interface',{exact:true}).waitFor();await page.getByRole('button',{name:'Start timer',exact:true}).click();await page.getByRole('button',{name:'Pause timer',exact:true}).waitFor();await page.getByRole('button',{name:'Pause timer',exact:true}).click();await page.getByRole('button',{name:'Reset timer',exact:true}).click();
 await page.getByRole('button',{name:'Settings',exact:true}).last().click();await page.getByRole('heading',{name:'General',exact:true}).waitFor();await page.screenshot({path:path.join(dir,'settings-general.png')});await page.getByRole('button',{name:'Appearance',exact:true}).click();await page.screenshot({path:path.join(dir,'settings-appearance.png')});await page.getByRole('button',{name:'Close settings',exact:true}).click();
 await page.setViewportSize({width:380,height:700});await page.getByRole('tab',{name:'Home',exact:true}).click();await page.waitForTimeout(550);const small=await page.locator('.island').boundingBox();assert.ok(small.x>=0&&small.x+small.width<=380,'narrow preview fits');await page.screenshot({path:path.join(dir,'narrow.png')});
 assert.deepEqual(errors,[]);await fs.writeFile(path.join(dir,'results.json'),JSON.stringify({at:new Date().toISOString(),views:results,narrow:small,errors},null,2));console.log(JSON.stringify({views:results.length,narrow:small,errors}));await browser.close();
})().catch(e=>{console.error(e);process.exit(1);});
