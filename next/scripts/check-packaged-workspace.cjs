'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');

// Only replace the remote weather provider response in the disposable verification
// process. Settings, IPC, forecast parsing, navigation and rendering are the packaged app.
async function fixtureWeather(app) {
  await app.evaluate(({app}) => {
    const path = process.getBuiltinModule('node:path');
    if (!process.argv.includes('--verify') || !path.basename(app.getPath('userData')).startsWith('run-')) {
      throw Error('Weather fixture requires an isolated verification profile');
    }
    const fromApp = process.getBuiltinModule('node:module').createRequire(path.join(app.getAppPath(), 'desktop/main.cjs'));
    const {WeatherService} = fromApp('./weather.cjs');
    WeatherService.prototype.request = async url => {
      if (new URL(url).hostname === 'geocoding-api.open-meteo.com') {
        return {results:[{name:'Portland', latitude:45.52, longitude:-122.68, timezone:'America/Los_Angeles'}]};
      }
      if (new URL(url).hostname !== 'api.open-meteo.com') throw Error('Unexpected weather fixture request');
      const days = Array.from({length:7}, (_, i) => '2026-12-'+String(8+i).padStart(2,'0'));
      const hours = Array.from({length:12}, (_, i) => days[0]+'T'+String(i+7).padStart(2,'0')+':00');
      return {timezone:'America/Los_Angeles',
        current:{time:hours[0],temperature_2m:8,weather_code:2,is_day:1,relative_humidity_2m:70,wind_speed_10m:10},
        hourly:{time:hours,temperature_2m:hours.map((_,i)=>8+i/2),weather_code:hours.map(()=>2)},
        daily:{time:days,temperature_2m_max:days.map((_,i)=>11+i),temperature_2m_min:days.map(()=>4),
          weather_code:days.map(()=>2),sunset:days.map(d=>d+'T16:26')}
      };
    };
  });
}

module.exports = async function checkPackagedWorkspace(app, page, out, arch) {
  const button = name => page.getByRole('button',{name,exact:true});
  await fixtureWeather(app);
  const configured = await page.evaluate(()=>window.notch.command('weather.location',{city:'Portland'}));
  assert.notEqual(configured?.ok, false, 'Weather location command succeeded');
  await page.locator('.weather-short').click();
  const weather = page.getByRole('region',{name:'Weather forecast'});
  await weather.locator('.yw-trend').waitFor();
  const hasScenery = await weather.locator('.yw-current').evaluate(async card => {
    const background = getComputedStyle(card, '::before').backgroundImage;
    const source = /url\("([^"]+)"\)/.exec(background)?.[1];
    if (!source) return false;
    const image = new Image();
    image.src = source;
    await image.decode();
    return image.naturalWidth > 0;
  });
  assert.ok(hasScenery, 'The packaged scenic image loads');
  const periods = weather.locator('.yw-times button');
  assert.equal(await periods.count(), 12);
  await button('7 days').click();
  assert.equal(await periods.count(), 7);
  await periods.nth(2).click();
  assert.equal(await periods.nth(2).getAttribute('aria-pressed'), 'true');
  await weather.locator('.yw-condition-detail').getByText('Thursday',{exact:true}).waitFor();
  await page.screenshot({path:path.join(out,`packaged-${arch}-weather.png`)});
  await button('Show current weather details').click();
  await weather.getByText('Humidity',{exact:true}).waitFor();
  await button('Files').click();
  const files = page.getByRole('tabpanel',{name:'Files'});
  const sources = files.getByRole('group',{name:'File source'});
  for (const [name,region] of [['Recent downloads','Recent downloads'],['Photos','Recent photos'],['Explorer','Open Explorer windows'],['Saved','Saved files']]) {
    await sources.getByRole('button',{name,exact:true}).click();
    await files.getByRole('region',{name:region,exact:true}).waitFor();
  }
  await button('Agent sessions').click();
  await page.getByRole('heading',{name:'Sessions',exact:true}).waitFor();
  await button('Filter sessions needing input').click();
  await button('Tools').click();
  const tools = page.getByRole('dialog',{name:'Tools'});
  await tools.getByRole('switch',{name:'Keep on with lid closed'}).waitFor();
  await tools.getByRole('button',{name:'4 hours',exact:true}).waitFor();
  await button('Close tools').click();
  await page.getByRole('tab',{name:'Notifications',exact:true}).click();
  await page.getByRole('region',{name:'Notifications inbox'}).waitFor();
  return ['weather-hourly','weather-week','weather-details','files','sessions','tools','inbox'];
};
