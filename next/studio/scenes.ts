export const groups = ['Audio & calls','Messages','Connections','Voice','System','Activity'] as const;
type Group = typeof groups[number];
export type Scene = { id:string; name:string; group:Group; detail:string; seconds:number; concept?:boolean; sources?:string[] };
const calls = ['WhatsApp','Discord','Google Meet','Zoom','Microsoft Teams'];
const messages = ['WhatsApp','Phone Link','Discord','Microsoft Teams','Messages'];
export const scenes:Scene[] = [
  {id:'music',name:'Music playback',group:'Audio & calls',detail:'A track change opens the media notice, then settles into artwork and the live spectrum.',seconds:8},
  {id:'call',name:'Active microphone',group:'Audio & calls',detail:'Calls share the microphone-in-use indicator. The waveform follows voice level. The calling app is not identified.',seconds:7,sources:calls},
  {id:'ring',name:'Incoming call',group:'Audio & calls',detail:'A proposed ringing state with a caller and app name. Ringing depends on what each app exposes to Windows.',seconds:6,concept:true,sources:calls},
  {id:'message',name:'Message received',group:'Messages',detail:'An app that sends a Windows notification uses the same five-second notch preview.',seconds:6,sources:messages},
  {id:'toast',name:'App notification',group:'Messages',detail:'A brief preview shows the app, title and available message text.',seconds:6},
  {id:'bt-on',name:'Bluetooth connected',group:'Connections',detail:'A connected device shows its name and battery level when Windows supplies one.',seconds:6},
  {id:'bt-off',name:'Bluetooth disconnected',group:'Connections',detail:'The device notice changes to Disconnected and removes the battery readout.',seconds:6},
  {id:'usb',name:'USB accessory',group:'Connections',detail:'A proposed compact notice for a USB accessory. Yuta currently detects power changes and Bluetooth connections.',seconds:5,concept:true},
  {id:'charging',name:'Charger connected',group:'Connections',detail:'A power transition fills the battery capsule and briefly shows the current charge.',seconds:5},
  {id:'battery',name:'Charger unplugged',group:'Connections',detail:'Power switches back to battery. The percentage comes from Windows.',seconds:5},
  {id:'low',name:'Low battery',group:'Connections',detail:'Crossing 20% or 10% on battery triggers the low-battery notice.',seconds:7},
  {id:'flow',name:'Flow dictation',group:'Voice',detail:'Follow listening, live transcript, transcription and completion. Voice input here is simulated.',seconds:9},
  {id:'cancel',name:'Flow cancelled',group:'Voice',detail:'Listening ends with the cancellation state.',seconds:5},
  {id:'error',name:'Flow error',group:'Voice',detail:'The dictation surface explains when transcription fails.',seconds:5},
  {id:'volume',name:'Volume',group:'System',detail:'The output meter sweeps to match volume changes.',seconds:5},
  {id:'mute',name:'Mute',group:'System',detail:'Muting changes the output icon and level.',seconds:4},
  {id:'brightness',name:'Brightness',group:'System',detail:'The display meter follows brightness changes.',seconds:5},
  {id:'shell',name:'Open and flatten',group:'System',detail:'The notch opens Home, closes, then flattens into its edge strip.',seconds:7},
  {id:'edge',name:'Screen edge light',group:'System',detail:'The optional light outlines the whole display. This stage represents the screen.',seconds:5},
  {id:'privacy',name:'Camera activity',group:'System',detail:'Windows camera use adds a privacy indicator beside the idle clock.',seconds:5},
  {id:'timer',name:'Focus timer',group:'Activity',detail:'The countdown gives way to the focus-complete notice.',seconds:7},
  {id:'download',name:'Download',group:'Activity',detail:'An active download adds a compact indicator, then a completion notice.',seconds:7},
  {id:'record',name:'Screen recording',group:'Activity',detail:'A red indicator and elapsed time appear while the recorder is active.',seconds:6},
  {id:'request',name:'Agent question',group:'Activity',detail:'A pending agent question appears briefly with a Review action.',seconds:6},
  {id:'done',name:'Agent completion',group:'Activity',detail:'A finished task shows its session title and summary.',seconds:6},
  {id:'pocket',name:'Companion file pocket',group:'Activity',detail:'A sample file is dragged to Home. The companion anticipates, chews and settles.',seconds:7}
];
