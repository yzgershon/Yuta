'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const {StateStore}=require('../desktop/state.cjs');

(async()=>{
 const root=path.resolve(__dirname,'..'),dist=path.resolve(root,process.argv[2]||'dist'),out=path.join(root,'artifacts/verification/weather');
 fs.mkdirSync(out,{recursive:true});
 const initial=new StateStore(path.join(out,'unused')).data;
 initial.settings={...initial.settings,keepOpen:true,activeTab:'weather',hiddenTabs:initial.settings.hiddenTabs.filter(tab=>tab!=='weather'),weatherUnits:'f',clockFormat:'12'};
 const date='2026-12-07';
 const weather={city:'Forecast fixture',timezone:'America/Denver',units:'f',temperature:41,code:3,isDay:true,feelsLike:38,high:56,low:29,wind:16,humidity:67,
  sunrise:date+'T07:00',sunset:date+'T16:30',provider:'Test provider',updatedAt:Date.now(),
  hourly:Array.from({length:24},(_,i)=>({time:new Date(Date.parse(date+'T12:00Z')+3600000*i).toISOString().slice(0,16),
    temp:42+i,code:i===2?80:3,rain:i*2,wind:8+i,isDay:i<5||i>20})),
  daily:Array.from({length:7},(_,i)=>({date:'2026-12-'+('0'+(7+i)).slice(-2),high:57+i,low:29+i,code:i===3?61:2,rain:i*20,wind:16+i}))
 };
 initial.weather=weather;
 const browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:1000,height:720},reducedMotion:'reduce'}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.route('http://weather.test/**',async route=>{
   const name=new URL(route.request().url()).pathname;
   const file=path.resolve(dist,'.'+(name==='/'?'/index.html':name));
   if(!file.startsWith(dist+path.sep)||!fs.existsSync(file))return route.fulfill({status:404});
   await route.fulfill({path:file});
  });
  await page.addInitScript(initial=>{
   let state=initial;const updates=[],events=[];window.calls=[];
   window.patch=patch=>{state={...state,...patch,settings:{...state.settings,...patch.settings}};updates.forEach(fn=>fn(state));};
   window.dispatch=event=>events.forEach(fn=>fn(event));
   window.notch={getState:async()=>state,subscribe:fn=>{updates.push(fn);return()=>{};},onUi:fn=>{events.push(fn);return()=>{};},
    subscribeLevels:()=>()=>{},command:async(name,args)=>{window.calls.push({name,args});if(name==='settings.update')window.patch({settings:args});return{ok:true};}};
  },initial);
  await page.goto('http://weather.test/');
  await page.getByRole('button',{name:'Open Notch'}).click();
  const panel=page.getByRole('region',{name:'Weather forecast',exact:true});
  await panel.waitFor();
  assert.equal(await panel.locator('.yw-times button').count(),24);
  await panel.getByRole('button',{name:/2 PM, Rain showers/}).click();await panel.getByText('4% rain').waitFor();
  assert.match(await panel.locator('.yw-condition-detail').innerText(),/6 mph/);
  await panel.getByRole('button',{name:'7 days',exact:true}).click();
  assert.equal(await panel.locator('.yw-times button').count(),7);
  await panel.getByRole('button',{name:/Thursday, Rain/}).click();
  await panel.getByText('60% rain').waitFor();
  assert.match(await panel.locator('.yw-condition-detail').innerText(),/Max 12 mph/);
  await panel.getByRole('button',{name:'Switch to degrees Celsius'}).click();
  assert.equal(await panel.locator('.yw-temperature').innerText(),'5°');await page.locator('.weather-short').getByText('5°').waitFor();
  assert.match(await panel.locator('.yw-condition-detail').innerText(),/Max 19 km\/h/);
  await page.locator('.island').screenshot({path:path.join(out,'notch-week.png')});
  await panel.getByRole('button',{name:'Show current weather details'}).click();await panel.getByText('67%').waitFor();
  await panel.getByRole('button',{name:'Forecast',exact:true}).click();await panel.getByRole('button',{name:'Refresh weather'}).click();
  await panel.getByRole('button',{name:'Forecast fixture'}).click();await page.getByRole('textbox',{name:'Weather city'}).fill('Another city');
  await page.getByRole('button',{name:'Show weather'}).click();
  assert.deepEqual(await page.evaluate(()=>window.calls.filter(c=>c.name==='weather.location').at(-1).args),{city:'Another city'});
  await page.evaluate(w=>window.patch({weather:{...w,stale:true}}),weather);await panel.getByText('Offline · saved forecast').waitFor();
  await page.setViewportSize({width:375,height:650});await page.waitForTimeout(600);
  const fits=await panel.evaluate(e=>{
    const box=e.getBoundingClientRect(),chart=e.querySelector('.yw-scroll');
    const hero=e.querySelector('.yw-current').getBoundingClientRect(),forecast=e.querySelector('.yw-forecast').getBoundingClientRect();
    const footer=e.querySelector('.yw-provider').getBoundingClientRect();
    return box.width>0&&box.right<=innerWidth+1&&e.scrollWidth<=e.clientWidth+1&&chart.scrollWidth>=chart.clientWidth&&forecast.top>=hero.bottom&&footer.bottom<=box.bottom+1;
  });
  assert.ok(fits,'Weather stays inside a narrow window');await page.locator('.island').screenshot({path:path.join(out,'notch-narrow.png')});
  await page.evaluate(()=>window.patch({weather:null,errors:{weather:'Fixture weather unavailable'}}));await page.getByText('Fixture weather unavailable').waitFor();
  await page.getByRole('button',{name:'Use approximate location'}).click();assert(await page.evaluate(()=>window.calls.some(c=>c.name==='weather.auto')));
  assert.deepEqual(errors,[]);console.log('Passed notch Weather: 24 hourly and 7 daily periods, selection, controls, unit conversion, detail, narrow layout, stale and unavailable states.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
