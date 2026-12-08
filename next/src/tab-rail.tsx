import React,{useEffect,useRef} from 'react';
import type {Tab} from './contract';
import {I} from './components';
import {tabNames} from './settings';

type Props={tabs:Tab[];unread:number;active:Tab|null;select:(tab:Tab)=>void;reorder:(from:Tab,to:Tab)=>void};

export function TabRail({tabs,unread,active,select,reorder}:Props){
 const rail=useRef<HTMLElement>(null);
 const drag=useRef<Tab|null>(null);
 const wheel=useRef({sum:0,at:0});
 const order=tabs.join(',');
 useEffect(()=>{
  const nav=rail.current;
  const selected=nav?.querySelector<HTMLElement>('[aria-selected=true]');
  if(!nav||!selected)return;
  const reveal=()=>{
   const item=selected.getBoundingClientRect(),area=nav.getBoundingClientRect();
   if(!area.width)return;
   const factor=nav.clientWidth/area.width;
   if(item.left<area.left)nav.scrollLeft+=(item.left-area.left)*factor;
   else if(item.right>area.right)nav.scrollLeft+=(item.right-area.right)*factor;
  };
  reveal();
  const observer=new ResizeObserver(reveal);
  observer.observe(nav);
  return()=>observer.disconnect();
 },[active,order]);

 function move(index:number,focus=false){
  if(!tabs.length)return;
  const next=(index+tabs.length)%tabs.length;
  select(tabs[next]);
  if(focus)rail.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus({preventScroll:true});
 }

 return <nav ref={rail} className="notch-tabs" role="tablist" aria-label="Notch panels"
  onWheel={e=>{
   e.stopPropagation();
   if(Math.abs(e.deltaX)>Math.abs(e.deltaY))return;
   wheel.current.sum+=e.deltaY;
   if(Math.abs(wheel.current.sum)<40||Date.now()-wheel.current.at<180)return;
   const step=Math.sign(wheel.current.sum);
   wheel.current={sum:0,at:Date.now()};
   const current=active?tabs.indexOf(active):-1;
   move(current<0?(step>0?0:tabs.length-1):current+step);
  }}
  onKeyDown={e=>{
   const focused=Array.from(rail.current?.querySelectorAll('button')??[]).indexOf(e.target as HTMLButtonElement);
   if(focused<0)return;
   let next:number;
   switch(e.key){
    case 'Home': next=0;break;
    case 'End': next=tabs.length-1;break;
    case 'ArrowRight': next=focused+1;break;
    case 'ArrowLeft': next=focused-1;break;
    default:return;
   }
   e.preventDefault();
   move(next,true);
  }}>
  {tabs.map((tab,index)=><button type="button" role="tab" key={tab} aria-selected={active===tab}
   title={tab==='notifications'&&unread?`Notifications ? ${unread} unread`:tabNames[tab]} aria-label={tabNames[tab]} aria-description={tab==='notifications'?`${unread} unread`:undefined} tabIndex={active===tab||(!active||!tabs.includes(active))&&index===0?0:-1}
   className={[(active===tab?'active':''),(tab==='notifications'&&unread>0?'tab-with-count':'')].filter(Boolean).join(' ')} draggable onDragStart={()=>{drag.current=tab;}}
   onDragEnd={()=>{drag.current=null;}} onDragOver={e=>e.preventDefault()} onDrop={e=>{
    e.preventDefault();
    if(drag.current&&drag.current!==tab)reorder(drag.current,tab);
    drag.current=null;
   }} onClick={()=>select(tab)}><I name={tab}/>{tab==='notifications'&&unread>0&&<small className="tab-count" aria-hidden="true">{unread>99?'99+':unread}</small>}</button>)}
 </nav>;
}
