import React, { useEffect, useRef, useState } from 'react';
import { BellPlus, Smartphone } from 'lucide-react';
import {NotificationInbox, type NotificationInboxItem} from '../../src/notification-inbox';

function sampleItems(): NotificationInboxItem[] {
  const now=Date.now();
  return [
    {id:'duet', app:'Claude Duet', source:'claude-duet', title:'Review is ready', body:'The two cover drafts are ready to compare.', createdAt:now-70000, read:false},
    {id:'message', app:'Messages', source:'phone-link', title:'Maya Chen', body:'Meet at the south entrance? I have our tickets.', createdAt:now-4*60000, read:false},
    {id:'mail', app:'Gmail', source:'windows', title:'Friday’s final proofs', body:'Nina shared the updated cover and final print schedule.', createdAt:now-21*60000, read:true},
  ];
}

export function Inbox({onUnreadChange}:{onUnreadChange?:(unread:number)=>void}={}) {
  const [items,setItems]=useState(sampleItems);
  const next=useRef(0);
  const unread=items.filter(item=>!item.read).length;
  useEffect(()=>{onUnreadChange?.(unread);},[unread,onUnreadChange]);
  const read=(id:string)=>setItems(previous=>previous.map(item=>item.id===id?{...item,read:true}:item));
  const phone=items.find(item=>item.source==='phone-link'&&!item.read);
  function incoming() {
    const item:NotificationInboxItem={id:'sample-'+(++next.current),app:'Messages',source:'phone-link',title:'Maya Chen',
      body:'The photos are ready. I’ll bring the prints.',createdAt:Date.now(),read:false};
    setItems(previous=>[item,...previous].slice(0,100));
  }
  return <div style={{height:'clamp(230px,36dvh,270px)',minHeight:0,display:'flex',flexDirection:'column',gap:7}}>
    <NotificationInbox inbox={{items,unread}} receiving onRead={read} onReadAll={()=>setItems(previous=>previous.map(item=>({...item,read:true})))}/>
    <div className="yni-inbox" style={{height:'auto',flex:'none'}}><div className="yni-controls" role="group" aria-label="Sample notification events" style={{margin:0}}>
      <button onClick={incoming}><BellPlus size={12}/>New sample</button>
      <button disabled={!phone} onClick={()=>{if(phone)read(phone.id);}}><Smartphone size={12}/>Read on phone</button>
    </div></div>
  </div>;
}
