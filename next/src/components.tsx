import React,{useState} from 'react';
import {PlaybackTrace} from './media/PlaybackTrace';
import {GatedSpaceMark} from './gatedspace-mark';
import {CalendarDays,Type,Bold,MoveVertical,Wrench,PictureInPicture2,Clock,Volume1,Circle,Crop,Music,Bell,BellOff,Activity,ArrowDown,ArrowUp,ArrowUpRight,BatteryCharging,Bluetooth,Camera,Check,ChevronDown,ChevronLeft,ChevronRight,Clipboard,Cloud,Coffee,Cpu,Download,Expand,Folder,Grid2X2,Headphones,Image,Layers,ListChecks,Lock,Maximize2,Mic,Minus,Moon,Music2,Pause,Pin,Play,Plus,Power,Radio,RotateCcw,Search,Settings,SkipBack,SkipForward,SlidersHorizontal,Smartphone,Sun,Timer,Trash2,Volume2,VolumeX,Watch,Wifi,X,File,Calculator,HardDrive,MemoryStick,Network,Copy,Pencil,CheckCheck,Monitor,CloudRain,CloudSnow,CloudLightning,Wind,CloudSun,AlignLeft,GripVertical} from 'lucide-react';
export const icons={date:CalendarDays,font:Type,bold:Bold,gap:MoveVertical,notifications:Bell,tools:Wrench,widget:PictureInPicture2,darch:ListChecks,record:Circle,crop:Crop,musicNotes:Music,home:Grid2X2,media:Music,controls:SlidersHorizontal,mixer:SlidersHorizontal,bluetooth:Bluetooth,shelf:Folder,clipboard:Clipboard,focus:Coffee,weather:CloudSun,teleprompter:AlignLeft,capture:Camera,stopwatch:Watch,stats:Activity,agents:GatedSpaceMark,settings:Settings,quit:Power,pin:Pin,play:Play,pause:Pause,previous:SkipBack,next:SkipForward,reset:RotateCcw,plus:Plus,minus:Minus,delete:Trash2,search:Search,check:Check,close:X,audio:Headphones,volume:Volume2,volumeLow:Volume1,mute:VolumeX,brightness:Sun,night:Moon,focusMode:BellOff,arrow:ArrowUpRight,down:ArrowDown,up:ArrowUp,cpu:Cpu,memory:MemoryStick,network:Network,storage:HardDrive,battery:BatteryCharging,uptime:Clock,copy:Copy,edit:Pencil,expand:Expand,monitor:Monitor,phone:Smartphone,file:File,image:Image,download:Download,wifi:Wifi,mic:Mic,camera:Camera,calculator:Calculator,list:ListChecks,done:CheckCheck,left:ChevronLeft,right:ChevronRight,chevron:ChevronDown,grip:GripVertical,lock:Lock,radio:Radio,layers:Layers,wind:Wind,max:Maximize2};
export type IconName=keyof typeof icons;
export function BatteryRing({percent,charging}:{percent:number;charging:boolean}){return <svg className="battery-ring" viewBox="0 0 20 20" aria-label={`${Math.round(percent)}%${charging?' charging':''}`}><circle cx="10" cy="10" r="8" opacity=".2"/><circle className="remaining" cx="10" cy="10" r="8" pathLength="100" strokeDasharray={`${percent} 100`}/>{charging?<path d="M11.1 3.8 6.6 10.6h3L9 16.2l4.4-7h-3z"/>:<circle cx="10" cy="10" r="2"/>}</svg>;}
export function I({name,size=14,...props}:{name:IconName;size?:number;className?:string;style?:React.CSSProperties}){const Icon=icons[name]||File;return <Icon size={size} strokeWidth={1.9} aria-hidden="true" {...props}/>;}
export function IconButton({name,label,onClick,active=false,disabled=false,className='',children,...rest}:{name:IconName;label:string;onClick?:()=>void;active?:boolean;disabled?:boolean;className?:string;children?:React.ReactNode;style?:React.CSSProperties}){return <button type="button" className={`icon-button ${active?'active':''} ${className}`} title={label} aria-label={label} onClick={onClick} disabled={disabled} {...rest}><I name={name}/>{children}</button>;}
export function Segments<T extends string>({value,options,onChange}:{value:T;options:{value:T;label:string}[];onChange:(v:T)=>void}){return <div className="segments">{options.map(o=><button type="button" key={o.value} className={value===o.value?'selected':''} onClick={()=>onChange(o.value)}>{o.label}</button>)}</div>;}
export function Toggle({value,onChange,label,disabled=false}:{value:boolean;onChange:(v:boolean)=>void;label:string;disabled?:boolean}){return <button type="button" role="switch" aria-checked={value} aria-label={label} className={`toggle ${value?'on':''}`} onClick={()=>onChange(!value)} disabled={disabled}><span/></button>;}
export function Empty({icon='file',title,detail}:{icon?:IconName;title:string;detail?:string}){return <div className="empty"><I name={icon} size={22}/>{title&&<strong>{title}</strong>}{detail&&<span>{detail}</span>}</div>;}
export function ClockTime({seconds}:{seconds:number}){return <>{Math.floor(Math.max(0,seconds)/60)}:{String(Math.floor(Math.max(0,seconds)%60)).padStart(2,'0')}</>;}
export const bytes=(n:number)=>{if(!Number.isFinite(n))return'—';const units=['B','KB','MB','GB','TB'];let i=0;while(n>=1024&&i<units.length-1){n/=1024;i++;}return `${n.toFixed(i===0?0:1)} ${units[i]}`;};
export function WeatherIcon({code=0,size=24}:{code?:number;size?:number}){const Icon=code>=95?CloudLightning:code>=71?CloudSnow:code>=51?CloudRain:code>=3?Cloud:code>=1?CloudSun:Sun;return <Icon size={size} strokeWidth={1.6}/>;}
export const weatherLabel=(code:number)=>code>=95?'Thunderstorm':code>=71?'Snow':code>=51?'Rain':code>=45?'Fog':code>=3?'Overcast':code>=1?'Partly cloudy':'Clear sky';
export function Seek({position,duration,onSeek,disabled=false,wave}:{position:number;duration:number;onSeek:(n:number)=>void;disabled?:boolean;wave?:boolean}){
 const [drag,setDrag]=useState<number|null>(null);
 const value=drag??position;
 const commit=(next:number)=>{setDrag(null);if(!disabled)onSeek(next);};
 return <div className={wave===undefined?'seek':'seek has-trace'}>
  {wave!==undefined&&<PlaybackTrace fraction={duration?Math.max(0,Math.min(1,value/duration)):0} playing={wave&&drag===null}/>}
  <input type="range" aria-label="Seek playback" min={0} max={duration||1} step={.1} value={Math.min(value,duration||1)}
  onChange={e=>setDrag(Number(e.target.value))}
  onPointerUp={e=>commit(Number(e.currentTarget.value))}
  onPointerCancel={()=>setDrag(null)} onBlur={()=>setDrag(null)}
  onKeyUp={e=>{if(['ArrowRight','ArrowLeft','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key))commit(Number(e.currentTarget.value));}}
  disabled={disabled} style={{'--fill':`${duration?value/duration*100:0}%`} as React.CSSProperties}/>
  <div className="seek-times"><span><ClockTime seconds={value}/></span><span>{duration?<ClockTime seconds={duration}/>:<>—</>}</span></div>
 </div>;
}
