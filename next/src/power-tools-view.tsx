import React,{useState} from 'react';
import {Coffee,LaptopMinimal} from 'lucide-react';
import type {PowerState} from './power';
import './power-tools-view.css';

interface Props {
 power?:PowerState;
 busy?:boolean;
 message?:string;
 toggleLid:(enabled:boolean)=>void;
 start:(minutes:number)=>void;
 stop:()=>void;
}
const endTime = new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'});
const lidActions=['Do nothing','Sleep','Hibernate','Shut down'];

export function PowerToolsView({power,busy=false,message,toggleLid,start,stop}:Props){
 const [hours,setHours]=useState(2);
 const lid=power?.lid, awake=power?.awake;
 const alreadyEnabled=!!lid?.keepOn&&!lid.managed;
 const controlsDisabled=busy||!power?.available;
 const lidStatus=lid?`Battery · ${lidActions[lid.battery]||'Unknown'}   /   AC · ${lidActions[lid.plugged]||'Unknown'}`:'Battery and plugged in';
 return <div className="power-tools">
   <section className="pt-tool" aria-label="Lid behavior">
     <div className="pt-heading"><span className="pt-glyph"><LaptopMinimal size={17}/></span>
       <div className="pt-label"><h3>Keep on with lid closed</h3><p>{lidStatus}</p></div>
       <button className="pt-toggle" type="button" role="switch" aria-label="Keep on with lid closed" aria-checked={!!lid?.keepOn}
         disabled={controlsDisabled||!lid||alreadyEnabled} title={alreadyEnabled?'Already enabled in Windows':undefined}
         onClick={()=>toggleLid(!lid?.keepOn)}><span/></button>
     </div>
   </section>
   <section className="pt-tool" aria-label="Keep-awake session">
     <div className="pt-heading"><span className="pt-glyph"><Coffee size={17}/></span>
       <div className="pt-label"><h3>Stay awake</h3><p role="status">{awake?'Until '+endTime.format(awake.expires):'Temporarily pause idle sleep'}</p></div>
       {awake&&<button type="button" className="pt-end" disabled={busy} onClick={stop}>End session</button>}
     </div>
     {!awake&&<div className="pt-timer"><div role="group" aria-label="Session duration" className="pt-hours">
       {[1,2,3,4].map(value=><button type="button" key={value} aria-label={value+(value===1?' hour':' hours')} aria-pressed={hours===value}
         disabled={controlsDisabled} onClick={()=>setHours(value)}>{value}h</button>)}
     </div><button type="button" className="pt-start" aria-label="Start keep-awake session" disabled={controlsDisabled} onClick={()=>start(hours*60)}>Start</button></div>}
   </section>
   {(message||power?.error)&&<p className="pt-error" role="status">{message||power?.error}</p>}
 </div>;
}
