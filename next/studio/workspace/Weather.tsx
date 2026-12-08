import React, {useId, useState} from 'react';
import {Cloud, CloudRain, CloudSun, Droplets, MapPin, Moon, Sun, Sunset, Wind} from 'lucide-react';
import './weather.css';

type Sky = 'sun' | 'cloud' | 'scattered' | 'evening' | 'rain';
type Forecast = {label: string; name: string; sky: Sky; temp: number; low?: number; rain: number; wind: number};

const hours: Forecast[] = [
  {label: 'Now', name: 'Right now', sky: 'scattered', temp: 42, rain: 5, wind: 6},
  {label: '1 PM', name: '1 PM', sky: 'sun', temp: 44, rain: 0, wind: 5},
  {label: '2 PM', name: '2 PM', sky: 'sun', temp: 46, rain: 0, wind: 5},
  {label: '3 PM', name: '3 PM', sky: 'scattered', temp: 44, rain: 5, wind: 6},
  {label: '4 PM', name: '4 PM', sky: 'cloud', temp: 41, rain: 10, wind: 7},
  {label: '5 PM', name: '5 PM', sky: 'evening', temp: 38, rain: 5, wind: 4}
];
const days: Forecast[] = [
  {label: 'Today', name: 'Today', sky: 'scattered', temp: 46, low: 31, rain: 10, wind: 6},
  {label: 'Tue', name: 'Tuesday', sky: 'sun', temp: 48, low: 32, rain: 0, wind: 4},
  {label: 'Wed', name: 'Wednesday', sky: 'cloud', temp: 43, low: 34, rain: 25, wind: 7},
  {label: 'Thu', name: 'Thursday', sky: 'rain', temp: 41, low: 35, rain: 75, wind: 9},
  {label: 'Fri', name: 'Friday', sky: 'scattered', temp: 43, low: 30, rain: 10, wind: 6},
  {label: 'Sat', name: 'Saturday', sky: 'sun', temp: 45, low: 29, rain: 0, wind: 4},
  {label: 'Sun', name: 'Sunday', sky: 'sun', temp: 47, low: 31, rain: 5, wind: 5}
];
const skies = {sun: 'Sunny', cloud: 'Cloudy', scattered: 'Partly cloudy', evening: 'Clear', rain: 'Rain'};
const skyIcons = {sun: Sun, cloud: Cloud, scattered: CloudSun, evening: Moon, rain: CloudRain};

function SkyIcon({sky}: {sky: Sky}) {
  const Icon = skyIcons[sky];
  return <Icon className="yw-sky" data-sky={sky} size={21} strokeWidth={1.7} aria-hidden="true"/>;
}

function TemperatureTrend({entries, index}: {entries: Forecast[]; index: number}) {
  const gradient = useId();
  const values = entries.map(entry => entry.temp);
  const high = Math.max(...values);
  const range = Math.max(high - Math.min(...values), 1);
  const points = values.map((value, i) => ({
    x: (i + 0.5) * (350 / values.length),
    y: 4 + 17 * (high - value) / range
  }));
  const line = points.map((point,i) => {
    if (i === 0) return `M${point.x},${point.y}`;
    const previous = points[i-1], mid = (previous.x + point.x) / 2;
    return `C${mid},${previous.y} ${mid},${point.y} ${point.x},${point.y}`;
  }).join(' ');
  const last = points[points.length-1];
  return <svg className="yw-trend" viewBox="0 0 350 29" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1" gradientUnits="objectBoundingBox"><stop stopColor="#f6cb88" stopOpacity=".23"/><stop offset="1" stopColor="#f6cb88" stopOpacity=".02"/></linearGradient></defs>
    <path d={line+` L${last.x},28 L${points[0].x},28 Z`} fill={`url(#${gradient})`}/>
    <path d={line} fill="none" stroke="#d6b37e" strokeWidth="1.35" vectorEffect="non-scaling-stroke"/>
    <circle cx={points[index].x} cy={points[index].y} r="2.8" fill="#ffe2ad"/>
  </svg>;
}

export type WeatherUnit='F'|'C';
export function weatherTemperature(unit:WeatherUnit,value=hours[0].temp){
  return unit==='F'?value:Math.round((value-32)*5/9);
}
export function Weather({unit,setUnit}:{unit:WeatherUnit;setUnit:(unit:WeatherUnit)=>void}) {
  const [period, setPeriod] = useState<'hourly'|'week'>('hourly');
  const [index, setIndex] = useState(0);
  const entries = period === 'hourly' ? hours : days;
  const selected = entries[index];
  const temperature = (value:number)=>weatherTemperature(unit,value);
  const choosePeriod = (next: typeof period) => {setPeriod(next);setIndex(0);};
  return <section className="yw-panel" aria-label="Weather forecast">
    <div className="yw-layout">
      <section className="yw-current" aria-label="Current weather in Newton">
        <div className="yw-current-top"><div className="yw-location"><MapPin size={13}/>Newton, MA</div>
          <button className="yw-unit" aria-label={`Switch to degrees ${unit === 'F' ? 'Celsius' : 'Fahrenheit'}`} onClick={() => setUnit(unit === 'F' ? 'C' : 'F')}>°{unit}</button></div>
        <div className="yw-temperature">{temperature(hours[0].temp)}<span>°</span></div>
        <div className="yw-condition"><SkyIcon sky="scattered"/>Partly cloudy</div>
        <div className="yw-range">H {temperature(days[0].temp)}°<i/>L {temperature(days[0].low!)}°</div>
        <div className="yw-sun"><Sunset size={15}/><span>Sunset</span><strong>4:13 PM</strong></div>
      </section>
      <section className="yw-forecast" aria-label="Forecast details">
        <header><h2>Forecast</h2><div className="yw-switch" role="group" aria-label="Forecast period">
          <button aria-pressed={period === 'hourly'} onClick={() => choosePeriod('hourly')}>Hourly</button>
          <button aria-pressed={period === 'week'} onClick={() => choosePeriod('week')}>7 days</button>
        </div></header>
        <div className="yw-scroll" key={period}><div className="yw-plot" style={{minWidth: entries.length*39}}>
          <div className="yw-times" style={{gridTemplateColumns:`repeat(${entries.length},minmax(0,1fr))`}}>
            {entries.map((entry, i) => <button key={entry.label} aria-label={`${entry.name}, ${skies[entry.sky]}, ${temperature(entry.temp)} degrees`} aria-pressed={i === index} onClick={() => setIndex(i)}>
              <span>{entry.label}</span><SkyIcon sky={entry.sky}/><strong>{temperature(entry.temp)}°</strong>
            </button>)}
          </div>
          <TemperatureTrend entries={entries} index={index}/>
        </div></div>
        <div className="yw-condition-detail" aria-live="polite"><span><b>{selected.name}</b> · {skies[selected.sky]}{selected.low !== undefined && ` · Low ${temperature(selected.low)}°`}</span>
          <div><span><Droplets size={13}/>{selected.rain}% rain</span><span><Wind size={14}/>{unit === 'F' ? selected.wind+' mph' : Math.round(selected.wind*1.609)+' km/h'}</span></div>
        </div>
      </section>
    </div>
  </section>;
}
