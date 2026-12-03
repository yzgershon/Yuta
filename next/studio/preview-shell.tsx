import React from 'react';
import {createRoot} from 'react-dom/client';
import {Cable, PhoneIncoming, Radio} from 'lucide-react';
import {App, type ShellFrame} from '../src/ui';
import '../src/style.css';
import './refined.css';

// Acknowledgements need one line. Messages, transcripts and agent work need
// reading room. Home and the file pocket retain the app's own layout bounds.
const sizes:Record<string,[number,number]>={
  track:[218,38], voice:[224,38], music:[310,56], device:[280,52],
  power:[210,43], batteryCritical:[218,43], hud:[228,47],
  notification:[350,66], 'flow-listening':[326,98], 'flow-processing':[260,60],
  'flow-complete':[304,60], 'flow-cancelled':[234,60], 'flow-error':[304,60], timerDone:[254,52],
  downloadDone:[268,52], request:[360,68], done:[398,82]
};
function refinedFrame(frame:ShellFrame,surface:string):ShellFrame {
  const [width,height]=sizes[surface]??[frame.width,frame.height];
  const duration=surface==='flat'?0.3:surface==='open'?0.52:0.42;
  return {width,height,transition:{type:'tween',duration,ease:[0.22,0.9,0.22,1]}};
}
const root=createRoot(document.getElementById('root')!);
export function renderShell(refined:boolean){
  document.documentElement.dataset.design=refined?'refined':'original';
  root.render(<App layoutFrame={refined?refinedFrame:undefined}/>);
}
export function renderConcept(host:HTMLElement,kind:string,source:string){
  const root=createRoot(host);
  const call=kind==='ring';
  root.render(<section className={'idea-notch '+kind} aria-label={call?'Incoming call':'USB accessory'}>
    <span className="concept-symbol">{call?<PhoneIncoming size={19}/>:<Cable size={19}/>}</span>
    <div><small>{call?source+' · Incoming call':'USB connected'}</small><strong>{call?'Maya Chen':'Portable SSD'}</strong></div>
    {call?<span className="call-rings"><Radio size={17}/></span>:<span className="device-online" aria-label="Connected"/>}
  </section>);
  return ()=>root.unmount();
}
