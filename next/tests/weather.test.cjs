const test=require('node:test'),assert=require('node:assert/strict');const {localTime,fromMet,fromOpenMeteo}=require('../desktop/weather.cjs');
test('Forecast dates follow the requested city across midnight and DST',()=>{assert.equal(localTime('2026-01-01T02:00:00Z','America/New_York'),'2025-12-31T21:00');assert.equal(localTime('2026-03-08T07:30:00Z','America/New_York'),'2026-03-08T03:30');});
test('Fallback preserves missing values and converts temperature without inventing rain or sunrise',()=>{const now=Date.parse('2026-01-01T12:00Z');const d={properties:{timeseries:Array.from({length:26},(_,i)=>({time:new Date(now+i*3600000).toISOString(),data:{instant:{details:{air_temperature:0,relative_humidity:70,wind_speed:2}},next_1_hours:{summary:{symbol_code:'partlycloudy_day'},details:{}}}}))}};const w=fromMet(d,{name:'Test',timezone:'UTC'},'f',now);assert.equal(w.temperature,32);assert.equal(w.hourly.length,24);assert.equal(w.hourly[0].rain,null);assert.equal(w.sunrise,null);assert.equal(w.feelsLike,null);assert.equal(w.wind,7.2);assert.equal(w.code,2);assert.equal(w.daily.length,2);assert.throws(()=>fromOpenMeteo({}, {},'c',now));});
test('Open-Meteo keeps wind, daylight and precipitation aligned to each local forecast period',()=>{
 const date='2026-12-08', place={name:'Fixture'};
 const result=fromOpenMeteo({
  timezone:'America/Denver',current:{time:date+'T16:45',temperature_2m:17,weather_code:3,is_day:1},
  hourly:{time:['15','16','17'].map(hour=>date+'T'+hour+':00'),temperature_2m:[18,17,15],weather_code:[3,3,80],wind_speed_10m:[8,16,29],is_day:[1,1,0],precipitation_probability:[0,2,72]},
  daily:{time:[date],temperature_2m_max:[18],temperature_2m_min:[-1],weather_code:[80],precipitation_probability_max:[72],wind_speed_10m_max:[31]}
 },place,'c',Date.parse(date+'T23:45Z'));
 assert.equal(result.hourly.length,2);
 assert.deepEqual(result.hourly[1],{time:date+'T17:00',temp:15,code:80,rain:72,wind:29,isDay:false});
 assert.equal(result.daily[0].wind,31);assert.equal(result.daily[0].rain,72);assert.equal(result.isDay,true);
});
