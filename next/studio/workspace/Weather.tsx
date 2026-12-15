import React from 'react';
import {WeatherForecast} from '../../src/weather';
import {displayTemperature} from '../../src/weather-format';
import type {AppState} from '../../src/contract';

export type WeatherUnit='F'|'C';
const firstDay='2026-12-07';
const hours=[
  {temp:42,code:2,rain:5,wind:6},{temp:44,code:0,rain:0,wind:5},{temp:46,code:0,rain:0,wind:5},
  {temp:44,code:2,rain:5,wind:6},{temp:41,code:3,rain:10,wind:7},{temp:38,code:0,rain:5,wind:4}
];
const days=[
  {high:46,low:31,code:2,rain:10,wind:6},{high:48,low:32,code:0,rain:0,wind:4},{high:43,low:34,code:3,rain:25,wind:7},
  {high:41,low:35,code:63,rain:75,wind:9},{high:43,low:30,code:2,rain:10,wind:6},{high:45,low:29,code:0,rain:0,wind:4},
  {high:47,low:31,code:0,rain:5,wind:5}
];
const forecast:NonNullable<AppState['weather']>={
  city:'Newton, MA',units:'f',timezone:'America/New_York',temperature:hours[0].temp,code:2,isDay:true,feelsLike:40,
  humidity:52,wind:hours[0].wind*1.609344,high:days[0].high,low:days[0].low,sunrise:firstDay+'T07:00',sunset:firstDay+'T16:13',
  hourly:hours.map((row,i)=>({...row,time:firstDay+'T'+(12+i)+':00',wind:row.wind*1.609344,isDay:i<5})),
  daily:days.map((row,i)=>({...row,date:'2026-12-'+String(7+i).padStart(2,'0'),wind:row.wind*1.609344}))
};
export function weatherTemperature(unit:WeatherUnit){return displayTemperature(forecast.temperature,'f',unit==='F'?'f':'c');}
export function Weather({unit,setUnit}:{unit:WeatherUnit;setUnit:(unit:WeatherUnit)=>void}){
  return <WeatherForecast forecast={forecast} clockFormat="12" unit={unit==='F'?'f':'c'} onUnit={u=>setUnit(u==='f'?'F':'C')}/>;
}
