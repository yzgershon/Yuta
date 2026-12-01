// Listening-room preferences. Stored in settings (validated by desktop/media-services.cjs MEDIA_SETTINGS).
import type {Settings} from '../contract';

export const LYRIC_STYLES=[
  {id:'classic',label:'Classic',description:'Plain lines, the current one bright'},
  {id:'pop',label:'Pop',description:'Each word pops in as it lands'},
  {id:'blur',label:'Focus',description:'Everything else drifts out of focus'},
  {id:'neon',label:'Neon',description:'Lit in the colours of the cover'},
  {id:'lens',label:'Wheel',description:'Lines turn on a rolling drum'},
  {id:'fisheye',label:'Fisheye',description:'The current phrase, magnified'},
  {id:'chat',label:'Chat',description:'Lines arrive as message bubbles'},
  {id:'code',label:'Code',description:'An editor typing the song'},
  {id:'branches',label:'Branches',description:'A timeline that branches per line'},
  {id:'stars',label:'Constellation',description:'Words land as connected stars'},
  {id:'ball',label:'Bounce',description:'A ball hops along the words'},
  {id:'warp',label:'Warp',description:'Words rush toward you'},
  {id:'poster',label:'Poster',description:'Each line set as a bold poster'},
  {id:'echo',label:'Echo',description:'Phrases ripple outward'},
  {id:'pulse',label:'Pulse',description:'Type that pumps with the music'},
  {id:'rain',label:'Rain',description:'Letters drop into place'},
] as const;
export type LyricStyle=typeof LYRIC_STYLES[number]['id'];
export const VISUALIZER_STYLES=[
  {id:'waves',label:'Waves'},{id:'bars',label:'Bars'},{id:'ring',label:'Ring'},{id:'mirror',label:'Mirror'},{id:'particles',label:'Particles'},{id:'off',label:'Off'},
] as const;
export type VisualizerStyle=typeof VISUALIZER_STYLES[number]['id'];
export const EDGE_LIGHTS=[
  {id:'off',label:'Off'},{id:'beat',label:'Beat'},{id:'flow',label:'Flow'},{id:'sweep',label:'Sweep'},{id:'breathe',label:'Breathe'},{id:'still',label:'Still'},
] as const;
export type EdgeLight=typeof EDGE_LIGHTS[number]['id'];

export interface MediaPreferences {
  lyricStyle:LyricStyle;
  /** split = player and lyrics; focus = lyrics only (fullscreen). */
  lyricLayout:'split'|'focus';
  lyricBackground:'artwork'|'dark';
  visualizerStyle:VisualizerStyle;
  /** Global lyric timing adjustment in ms. Positive shows lyrics earlier. */
  lyricOffset:number;
  /** Extra delay (ms) applied only while audio plays through a Bluetooth output. */
  bluetoothDelay:number;
  roomEdgeLight:EdgeLight;
}
export const mediaDefaults:MediaPreferences={lyricStyle:'classic',lyricLayout:'split',lyricBackground:'artwork',visualizerStyle:'waves',lyricOffset:0,bluetoothDelay:180,roomEdgeLight:'off'};

const oneOf=<T extends string>(list:readonly {id:T}[],value:unknown,fallback:T):T=>list.some(x=>x.id===value)?value as T:fallback;
const within=(value:unknown,lo:number,hi:number,fallback:number)=>typeof value==='number'&&Number.isFinite(value)?Math.max(lo,Math.min(hi,value)):fallback;
export function readMediaPreferences(settings:Settings|Record<string,unknown>|null|undefined):MediaPreferences{
  const s=(settings||{}) as Record<string,unknown>;
  return {
    lyricStyle:oneOf(LYRIC_STYLES,s.lyricStyle,mediaDefaults.lyricStyle),
    lyricLayout:s.lyricLayout==='focus'?'focus':'split',
    lyricBackground:s.lyricBackground==='dark'?'dark':'artwork',
    visualizerStyle:oneOf(VISUALIZER_STYLES,s.visualizerStyle,mediaDefaults.visualizerStyle),
    lyricOffset:within(s.lyricOffset,-5000,5000,mediaDefaults.lyricOffset),
    bluetoothDelay:within(s.bluetoothDelay,0,1000,mediaDefaults.bluetoothDelay),
    roomEdgeLight:oneOf(EDGE_LIGHTS,s.roomEdgeLight,mediaDefaults.roomEdgeLight),
  };
}
export const styleLabel=(id:LyricStyle)=>LYRIC_STYLES.find(s=>s.id===id)?.label||'Classic';
