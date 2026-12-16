'use strict';
const fs=require('node:fs'),path=require('node:path');
const AGENT='Yuta/0.5.0 (https://github.com/yzgershon/Yuta)';
function validPlace(p){return p&&typeof p.name==='string'&&Number.isFinite(p.latitude)&&Math.abs(p.latitude)<=90&&Number.isFinite(p.longitude)&&Math.abs(p.longitude)<=180;}
function localTime(time,zone){const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:zone||'UTC',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(time));const v=k=>parts.find(x=>x.type===k)?.value;return `${v('year')}-${v('month')}-${v('day')}T${v('hour')}:${v('minute')}`;}
const convert=(n,u)=>u==='f'?n*9/5+32:n;
function metCode(symbol){return /thunder/.test(symbol)?95:/snow|sleet/.test(symbol)?71:/heavyrain/.test(symbol)?65:/rain/.test(symbol)?61:/fog/.test(symbol)?45:/partlycloudy/.test(symbol)?2:/fair/.test(symbol)?1:/cloudy/.test(symbol)?3:0;}
function fromMet(d,p,units,now) {
 const series=d?.properties?.timeseries;
 if(!Array.isArray(series)||!series.length)throw new Error('Forecast is unavailable');
 const zone=p.timezone||'UTC';
 const currentHour=Math.floor(now/3600000)*3600000;
 const rows=series.filter(s=>Date.parse(s.time)>=currentHour&&Number.isFinite(s.data?.instant?.details?.air_temperature)).map(s=>{
  const instant=s.data.instant.details;
  const next=s.data.next_1_hours||s.data.next_6_hours||s.data.next_12_hours;
  const symbol=next?.summary?.symbol_code||'';
  return {time:localTime(s.time,zone),temp:convert(instant.air_temperature,units),
   feelsLike:instant.apparent_air_temperature!=null?convert(instant.apparent_air_temperature,units):null,code:metCode(symbol),
   isDay:symbol.endsWith('_night')?false:symbol.endsWith('_day')?true:undefined,rain:next?.details?.probability_of_precipitation??null,
   humidity:instant.relative_humidity,wind:Number.isFinite(instant.wind_speed)?instant.wind_speed*3.6:null,epoch:Date.parse(s.time)};
 });
 if(!rows.length)throw new Error('Forecast has expired');
 const groups=new Map();
 for(const row of rows){const date=row.time.slice(0,10);if(!groups.has(date))groups.set(date,[]);groups.get(date).push(row);}
 const daily=[...groups].slice(0,7).map(([date,group])=>{
  const temps=group.map(r=>r.temp),rain=group.map(r=>r.rain).filter(Number.isFinite),wind=group.map(r=>r.wind).filter(Number.isFinite);
  return {date,high:Math.max(...temps),low:Math.min(...temps),code:group.reduce((a,b)=>a.code>b.code?a:b).code,
   rain:rain.length?Math.max(...rain):null,wind:wind.length?Math.max(...wind):null};
 });
 const current=rows[0];
 return {city:p.name,timezone:zone,temperature:current.temp,feelsLike:current.feelsLike,isDay:current.isDay,code:current.code,
  humidity:current.humidity,wind:current.wind,high:daily[0].high,low:daily[0].low,sunrise:null,sunset:null,
  hourly:rows.filter(r=>r.epoch<now+86400000).map(({time,temp,code,rain,wind,isDay})=>({time,temp,code,rain,wind,isDay})),
  daily,provider:'MET Norway',providerUrl:'https://www.met.no/en',units,updatedAt:now,stale:false};
}
function fromOpenMeteo(d,p,units,now) {
 const {current,hourly,daily}=d||{};
 if(!Number.isFinite(current?.temperature_2m)||!Array.isArray(hourly?.time)||!daily?.time?.length)throw new Error('Forecast response was incomplete');
 const index=hourly.time.findIndex(t=>t>=current.time.slice(0,13)+':00');
 const day=value=>value===1?true:value===0?false:undefined;
 return {city:p.name,timezone:d.timezone||p.timezone||'UTC',temperature:current.temperature_2m,feelsLike:current.apparent_temperature??null,
  code:current.weather_code,isDay:day(current.is_day),humidity:current.relative_humidity_2m,wind:current.wind_speed_10m,
  high:daily.temperature_2m_max[0],low:daily.temperature_2m_min[0],sunrise:daily.sunrise?.[0]??null,sunset:daily.sunset?.[0]??null,
  hourly:index===-1?[]:hourly.time.slice(index,index+24).map((time,i)=>{
   const j=index+i;
   return {time,temp:hourly.temperature_2m[j],code:hourly.weather_code[j],rain:hourly.precipitation_probability?.[j]??null,
    wind:hourly.wind_speed_10m?.[j]??null,isDay:day(hourly.is_day?.[j])};
  }).filter(h=>Number.isFinite(h.temp)),
  daily:daily.time.map((date,i)=>({date,high:daily.temperature_2m_max[i],low:daily.temperature_2m_min[i],code:daily.weather_code[i],
   rain:daily.precipitation_probability_max?.[i]??null,wind:daily.wind_speed_10m_max?.[i]??null})).filter(d=>Number.isFinite(d.high)),
  provider:'Open-Meteo',providerUrl:'https://open-meteo.com/',units,updatedAt:now,stale:false};
}
class WeatherService{
 constructor(directory,{fetchImpl=fetch,now=Date.now}={}){this.file=path.join(directory,'weather-cache.json');this.fetch=fetchImpl;this.now=now;this.cache={places:{},forecasts:{},met:{},automatic:null};try{const saved=JSON.parse(fs.readFileSync(this.file,'utf8'));if(saved&&typeof saved==='object')for(const k of ['places','forecasts','met'])if(saved[k]&&typeof saved[k]==='object'&&!Array.isArray(saved[k]))this.cache[k]=saved[k];if(validPlace(saved.automatic))this.cache.automatic=saved.automatic;}catch{}}
 async request(url){const r=await this.fetch(url,{signal:AbortSignal.timeout(9000),headers:{'User-Agent':AGENT,'Accept':'application/json'}});if(!r.ok)throw new Error(`Weather service returned ${r.status}`);if(Number(r.headers.get('content-length'))>1000000)throw new Error('Forecast response was too large');const text=await r.text();if(text.length>1000000)throw new Error('Forecast response was too large');return JSON.parse(text);}
 save(){for(const key of ['places','forecasts','met']){const entries=Object.entries(this.cache[key]);if(entries.length>20)this.cache[key]=Object.fromEntries(entries.slice(-20));}try{fs.mkdirSync(path.dirname(this.file),{recursive:true});fs.writeFileSync(this.file+'.tmp',JSON.stringify(this.cache));fs.renameSync(this.file+'.tmp',this.file);}catch{}}
 async locate(){const d=await this.request('https://get.geojs.io/v1/ip/geo.json');const p={name:d.city||d.region||'Approximate location',latitude:Number(d.latitude),longitude:Number(d.longitude),timezone:d.timezone||'UTC'};if(!validPlace(p))throw new Error('Approximate location was unavailable. Choose a city instead.');this.cache.automatic=p;this.save();return p;}
 async resolve(city,automatic=false){if(automatic){if(!validPlace(this.cache.automatic))await this.locate();return this.cache.automatic;}const key=city.trim().toLowerCase();if(!key)throw new Error('Choose a city or use approximate location');if(validPlace(this.cache.places[key]))return this.cache.places[key];const d=await this.request('https://geocoding-api.open-meteo.com/v1/search?'+new URLSearchParams({name:city,count:'1',language:'en',format:'json'}));const p=d.results?.[0];if(!validPlace(p))throw new Error('City not found');const place={name:p.name,latitude:p.latitude,longitude:p.longitude,timezone:p.timezone||'UTC'};this.cache.places[key]=place;this.save();return place;}
 async forecast(city,units='c',automatic=false){const p=await this.resolve(city,automatic),key=`${p.latitude},${p.longitude}:${units}`,cached=this.cache.forecasts[key],now=this.now();if(cached&&now-cached.updatedAt<15*60000)return {...cached,stale:false};
 const q=new URLSearchParams({latitude:String(p.latitude),longitude:String(p.longitude),current:'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,is_day',hourly:'temperature_2m,weather_code,precipitation_probability,wind_speed_10m,is_day',daily:'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max,wind_speed_10m_max',timezone:'auto',forecast_days:'7',temperature_unit:units==='f'?'fahrenheit':'celsius'});let result;
 try{result=fromOpenMeteo(await this.request('https://api.open-meteo.com/v1/forecast?'+q),p,units,now);}catch(primary){try{const mk=`${p.latitude.toFixed(3)},${p.longitude.toFixed(3)}`;let met=this.cache.met[mk];if(!met||now-met.at>=3*3600000){met={at:now,data:await this.request(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${p.latitude.toFixed(3)}&lon=${p.longitude.toFixed(3)}`)};this.cache.met[mk]=met;}result=fromMet(met.data,p,units,now);}catch{if(cached&&now-cached.updatedAt<48*3600000)return{...cached,stale:true,error:'Offline · showing the last forecast'};throw primary;}}
 this.cache.forecasts[key]=result;this.save();return result;
 }
}
module.exports={WeatherService,fromMet,fromOpenMeteo,localTime,validPlace};
