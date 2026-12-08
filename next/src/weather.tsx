import React,{useId,useState} from 'react';
import {Droplets,MapPin,RefreshCw,Sunrise,Sunset,Wind} from 'lucide-react';
import type {AppState,Command} from './contract';
import {Empty} from './components';
import {conditions,displayTemperature,WeatherGlyph,type Unit} from './weather-format';
import './weather.css';

type Forecast=NonNullable<AppState['weather']>;
type Entry={key:string;label:string;name:string;temp:number;low?:number;rain:number|null;wind?:number|null;code:number;isDay?:boolean};

// Provider timestamps are local wall times for the forecast city.
function clock(value:string|null,format:'12'|'24',compact=false){
  if (!value) return '—';
  const [hour,minute]=value.slice(11,16).split(':').map(Number);
  if (!Number.isFinite(hour)||!Number.isFinite(minute)) return '—';
  if (format==='24') return value.slice(11,16);
  const minutes=compact&&minute===0?'':':'+String(minute).padStart(2,'0');
  return (hour%12||12)+minutes+(hour>=12?' PM':' AM');
}
function TemperatureTrend({entries,index}:{entries:Entry[];index:number}){
  const gradient=useId(), values=entries.map(entry=>entry.temp);
  const high=Math.max(...values), range=Math.max(high-Math.min(...values),1);
  const width=entries.length*43;
  const points=values.map((value,i)=>({x:(i+.5)*43,y:4+17*(high-value)/range}));
  const line=points.map(({x,y},i)=>{
    if (!i) return 'M'+x+','+y;
    const prior=points[i-1],mid=(prior.x+x)/2;
    return 'C'+mid+','+prior.y+' '+mid+','+y+' '+x+','+y;
  }).join(' ');
  const selected=points[index];
  return <svg className="yw-trend" viewBox={'0 0 '+width+' 29'} preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#f6cb88" stopOpacity=".23"/><stop offset="1" stopColor="#f6cb88" stopOpacity=".02"/></linearGradient></defs>
    <path d={line+' L'+points[points.length-1].x+',28 L'+points[0].x+',28 Z'} fill={'url(#'+gradient+')'}/>
    <path d={line} fill="none" stroke="#d6b37e" strokeWidth="1.35" vectorEffect="non-scaling-stroke"/>
    <circle cx={selected.x} cy={selected.y} r="2.8" fill="#ffe2ad"/>
  </svg>;
}
type WeatherViewProps={forecast:Forecast;unit:Unit;clockFormat:'12'|'24';onUnit:(unit:Unit)=>void;onLocation?:()=>void;onRefresh?:()=>void;busy?:boolean;error?:string};
export function WeatherForecast({forecast:w,unit,clockFormat,onUnit,onLocation,onRefresh,busy,error}:WeatherViewProps){
  const [period,setPeriod]=useState<'hourly'|'week'>('hourly');
  const [key,select]=useState('');
  const entries:Entry[]=period==='hourly'?w.hourly.filter(h=>Number.isFinite(h.temp)).map((h,i)=>({
    ...h,key:h.time,label:i===0&&!w.stale?'Now':clock(h.time,clockFormat,true),name:i===0&&!w.stale?'Right now':clock(h.time,clockFormat,true)
  })):w.daily.filter(d=>Number.isFinite(d.high)).map((d,i)=>{
    const date=new Date(d.date+'T12:00:00');
    return {...d,key:d.date,label:i===0&&!w.stale?'Today':date.toLocaleDateString([],{weekday:'short'}),
      name:i===0&&!w.stale?'Today':date.toLocaleDateString([],{weekday:'long'}),temp:d.high};
  });
  const index=Math.max(0,entries.findIndex(e=>e.key===key)), selected=entries[index];
  const temp=(n:number|null|undefined)=>displayTemperature(n,w.units,unit);
  const wind=(n:number)=>Math.round(unit==='f'?n/1.609344:n)+(unit==='f'?' mph':' km/h');
  const current=conditions(w.code,w.isDay);
  const nextSun=w.isDay===false&&w.sunrise?{label:'Sunrise',value:w.sunrise,icon:Sunrise}:{label:'Sunset',value:w.sunset,icon:Sunset};
  const {icon:SunIcon}=nextSun;
  const [details,showDetails]=useState(false);
  const location=<><MapPin size={13}/><span>{w.city}</span></>;
  return <section className="yw-panel" aria-label="Weather forecast"><div className="yw-layout">
    <section className="yw-current" data-night={w.isDay===false||undefined} aria-label={'Current weather in '+w.city}>
      <div className="yw-current-top">{onLocation?<button type="button" className="yw-location" title="Change weather location" onClick={onLocation}>{location}</button>:<span className="yw-location">{location}</span>}
        <button className="yw-unit" aria-label={'Switch to degrees '+(unit==='f'?'Celsius':'Fahrenheit')} onClick={()=>onUnit(unit==='f'?'c':'f')}>°{unit.toUpperCase()}</button></div>
      <div className="yw-temperature">{temp(w.temperature)}<span>°</span></div>
      <div className="yw-condition"><WeatherGlyph code={w.code} isDay={w.isDay}/>{current.label}</div>
      <div className="yw-range">H {temp(w.high)}°<i/>L {temp(w.low)}°</div>
      <button className="yw-sun" aria-label={details?'Hide current weather details':'Show current weather details'} aria-expanded={details}
        onClick={()=>showDetails(!details)}>{nextSun.value?<><SunIcon size={15}/><span>{nextSun.label}</span><strong>{clock(nextSun.value,clockFormat)}</strong></>:<>Current details <strong>›</strong></>}</button>
    </section>
    <section className="yw-forecast" aria-label="Forecast details"><header><h2>{details?'Current details':'Forecast'}</h2>
      {details?<button className="yw-back" onClick={()=>showDetails(false)}>Forecast</button>:<div className="yw-switch" role="group" aria-label="Forecast period">
        {(['hourly','week'] as const).map(p=><button key={p} aria-pressed={period===p} onClick={()=>{setPeriod(p);select('');}}>{p==='hourly'?'Hourly':'7 days'}</button>)}</div>}</header>
      {details?<dl className="yw-observations">{[
        ['Feels like',temp(w.feelsLike)+(w.feelsLike==null?'':'°')],['Humidity',Number.isFinite(w.humidity)?Math.round(w.humidity)+'%':'—'],
        ['Wind',Number.isFinite(w.wind)?wind(w.wind):'—'],['Sunrise',clock(w.sunrise,clockFormat)],['Sunset',clock(w.sunset,clockFormat)],
        ['Time zone',w.timezone||'—']].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>:selected?<>
        <div className="yw-scroll" key={period}><div className="yw-plot" style={{minWidth:entries.length*39}}>
          <div className="yw-times" style={{gridTemplateColumns:'repeat('+entries.length+',minmax(0,1fr))'}}>
            {entries.map((entry,i)=><button key={entry.key+'-'+i} title={entry.key} aria-label={entry.name+', '+conditions(entry.code,entry.isDay).label+', '+temp(entry.temp)+' degrees'}
              aria-pressed={i===index} onClick={()=>select(entry.key)}>
              <span>{entry.label}</span><WeatherGlyph code={entry.code} isDay={entry.isDay}/><strong>{temp(entry.temp)}°</strong></button>)}
          </div><TemperatureTrend entries={entries} index={index}/></div></div>
        <div className="yw-condition-detail" aria-live="polite"><span><b>{selected.name}</b> · {conditions(selected.code,selected.isDay).label}{Number.isFinite(selected.low)&&' · Low '+temp(selected.low)+'°'}</span>
          <div>{Number.isFinite(selected.rain)&&<span><Droplets size={13}/>{Math.round(selected.rain!)}% {conditions(selected.code).sky==='rain'?'rain':'precip.'}</span>}
          {Number.isFinite(selected.wind)&&<span><Wind size={14}/>{period==='week'?'Max ':''}{wind(selected.wind!)}</span>}</div></div>
      </>:<p className="yw-missing">This forecast period is unavailable.</p>}
      {(w.provider||onRefresh||error||w.stale)&&<footer className="yw-provider"><span role={error||w.stale?'status':undefined}>{w.stale?'Offline · saved forecast':error||w.provider}</span>
        {onRefresh&&<button aria-label="Refresh weather" title={w.updatedAt?'Updated '+new Date(w.updatedAt).toLocaleTimeString():'Refresh weather'} disabled={busy} onClick={onRefresh}><RefreshCw size={13}/></button>}</footer>}
    </section></div></section>;
}

export function WeatherWorkspace({state,run}:{state:AppState;run:(name:Command,args?:unknown)=>Promise<unknown>}){
  const [editing,setEditing]=useState(false),[city,setCity]=useState(state.settings.weatherCity),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function change(name:Command,args?:unknown){
    setBusy(true);setError('');
    try{await run(name,args);setEditing(false);}
    catch(reason){setError(reason instanceof Error?reason.message:'Weather could not be updated.');}
    finally{setBusy(false);}
  }
  if (!state.weather||editing) return <div className="weather-empty">
    <Empty icon="weather" title={editing?'Weather location':'Your local forecast'} detail={error||state.errors.weather||'Choose a city or use your approximate location'}/>
    <form onSubmit={e=>{e.preventDefault();void change('weather.location',{city:city.trim()});}}>
      <input aria-label="Weather city" value={city} placeholder="City name" onChange={e=>setCity(e.target.value)}/>
      <button className="primary" disabled={busy||!city.trim()}>Show weather</button></form>
    <button className="weather-locate" disabled={busy} onClick={()=>void change('weather.auto')}>Use approximate location</button>
    <small>Approximate location uses your public IP through GeoJS.</small>
    {editing&&<button className="weather-locate" onClick={()=>setEditing(false)}>Back to forecast</button>}</div>;
  return <WeatherForecast key={state.weather.city} forecast={state.weather} unit={state.settings.weatherUnits} clockFormat={state.settings.clockFormat}
    onUnit={weatherUnits=>void change('settings.update',{weatherUnits})} onRefresh={()=>void change('weather.refresh')} busy={busy}
    error={error||state.errors.weather} onLocation={()=>{setCity(state.settings.weatherCity||state.weather!.city);setEditing(true);}}/>;
}
