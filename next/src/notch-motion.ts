import type {Transition} from 'framer-motion';
export interface ShellFrame {width:number;height:number;transition:Transition}

// Acknowledgements need one line. Messages, transcripts and agent work need
// reading room. Home and the file pocket retain the app's own layout bounds.
const sizes:Record<string,[number,number]>={
  track:[244,39], voice:[224,38], music:[374,126], device:[280,52],
  power:[210,43], batteryCritical:[218,43], hud:[258,56], ring:[255,52], usb:[255,52],
  notification:[458,99], 'flow-listening':[326,98], 'flow-processing':[260,60],
  'flow-complete':[304,60], 'flow-cancelled':[234,60], 'flow-error':[304,60], timerDone:[254,52],
  downloadDone:[268,52], request:[360,68], done:[398,82]
};
export function refinedFrame(frame:ShellFrame,surface:string):ShellFrame {
  const [width,height]=sizes[surface]??[frame.width,frame.height];
  const duration=surface==='flat'?0.3:surface==='open'?0.52:0.42;
  return {width,height,transition:{type:'tween',duration,ease:[0.22,0.9,0.22,1]}};
}
