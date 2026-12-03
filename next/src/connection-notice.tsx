import React from 'react';
import {Cable,PhoneIncoming,Radio} from 'lucide-react';

export function ConnectionNotice({call=false,label,title,dismiss}:{call?:boolean;label:string;title:string;dismiss:()=>void}){
 return <section className={'connection-notice '+(call?'ring':'usb')} role="status">
  <span className="concept-symbol" aria-hidden="true">{call?<PhoneIncoming size={19}/>:<Cable size={19}/>}</span>
  <div className="connection-copy"><small>{label}</small><strong title={title}>{title}</strong></div>
  <button type="button" className="connection-dismiss" onClick={dismiss} aria-label="Dismiss notice" title="Dismiss">
   {call?<Radio className="call-rings" size={17}/>:<span className="device-online"/>}
  </button>
 </section>;
}
