import React from 'react';
import {Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Moon, Sun} from 'lucide-react';

export type Unit = 'f' | 'c';
export function displayTemperature(value:number|null|undefined, source:string|undefined, target:Unit){
  if (typeof value!=='number' || !Number.isFinite(value)) return '—';
  if (!source || source===target) return Math.round(value);
  return Math.round(target==='f'?value*9/5+32:(value-32)*5/9);
}
export function conditions(code:number, isDay?:boolean){
  if (code===0) return {label:isDay===false?'Clear':'Clear sky',sky:isDay===false?'evening':'sun',icon:isDay===false?Moon:Sun};
  if (code===1||code===2) return {label:code===1?'Mostly clear':'Partly cloudy',sky:isDay===false?'evening':'scattered',icon:isDay===false?CloudMoon:CloudSun};
  if (code===3) return {label:'Overcast',sky:'cloud',icon:Cloud};
  if (code===45||code===48) return {label:'Fog',sky:'cloud',icon:CloudFog};
  if ([51,53,55,56,57].includes(code)) return {label:code>=56?'Freezing drizzle':'Drizzle',sky:'rain',icon:CloudDrizzle};
  if ([61,63,65,66,67,80,81,82].includes(code)) return {label:code>=80?'Rain showers':code>=66?'Freezing rain':(code===65?'Heavy rain':'Rain'),sky:'rain',icon:CloudRain};
  if ([71,73,75,77,85,86].includes(code)) return {label:code>=85?'Snow showers':'Snow',sky:'snow',icon:CloudSnow};
  if ([95,96,97,99].includes(code)) return {label:'Thunderstorm',sky:'storm',icon:CloudLightning};
  return {label:'Conditions unavailable',sky:'cloud',icon:Cloud};
}
export function WeatherGlyph({code,isDay,size=21}:{code:number;isDay?:boolean;size?:number}){
  const {icon:Icon,sky}=conditions(code,isDay);
  return <Icon className="yw-sky" data-sky={sky} size={size} strokeWidth={1.7} aria-hidden="true"/>;
}
