import React,{useEffect,useState} from 'react';
import {PowerToolsView} from '../../src/power-tools-view';
import type {PowerState} from '../../src/power';

export function Tools(){
 const [lidEnabled,setLidEnabled]=useState(false);
 const [session,setSession]=useState<PowerState['awake']>(null);
 useEffect(()=>{
   if(!session)return;
   const timer=setTimeout(()=>setSession(null),Math.max(0,session.expires-Date.now()));
   return ()=>clearTimeout(timer);
 },[session]);
 const power:PowerState={available:true,error:'',awake:session,
   lid:{managed:lidEnabled,keepOn:lidEnabled,battery:lidEnabled?0:1,plugged:lidEnabled?0:2}};
 return <section className="wk-tools" aria-label="Tools preview"><h2>Tools</h2>
   <PowerToolsView power={power} toggleLid={setLidEnabled} start={minutes=>setSession({expires:Date.now()+minutes*60000,minutes})} stop={()=>setSession(null)}/>
 </section>;
}
