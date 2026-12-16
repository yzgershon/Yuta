import type {AgentState,AgentSession} from './agents';
import type {NotificationPreview} from './notifications';
import type {DownloadItem,Morph} from './activity';
import type {LyricsState} from './media/types';
import type {PhoneState} from './phone';
// Renderer/native boundary. Missing live data is null, never fabricated.
export interface QuickApp {id:string;name:string;icon:string|null;kind?:'app'|'folder'|'website';available?:boolean;}
export type Tab = 'home'|'darch'|'media'|'controls'|'mixer'|'bluetooth'|'shelf'|'clipboard'|'focus'|'weather'|'teleprompter'|'capture'|'stopwatch'|'stats'|'agents'|'notifications';
export interface Settings {
  gatedspaceEnabled:boolean;
  position:'top'|'top-left'|'top-right'|'left'|'right';displayId:string;edgeOffset:number;notchThickness:number;notchLength:number;barThickness:number;barLength:number;hideUntilHover:boolean;hideMaximized:boolean;hideFullscreen:boolean;lockPosition:boolean;activeTab:Tab;wheelControl:'volume'|'brightness'|'off';systemHud:boolean;
  shape:'notch'|'pill'|'bar'; scale:number; corner:'squared'|'rounded'; material:'dark-glass'|'glass'|'solid';
  accent:string; restingColor:string; expandedColor:string; cardTone:'light'|'dark'|'darker';
  clockFormat:'12'|'24'; clockDate:'day'|'date'|'both'|'off'; clockSize:'small'|'default'|'large'; clockWeight:number;
  smoothWifiVideo:boolean; hover:boolean; keepOpen:boolean; lastTab:boolean; startup:boolean; pillGap:number; performance:'auto'|'saver'|'balanced'|'best';
  tabOrder:Tab[]; hiddenTabs:Tab[]; theme:string; edgeGlow:'off'|'subtle'|'strong';
  weatherCity:string; weatherUnits:'c'|'f'; clipboardCapture:boolean; musicVisualizer:boolean; batteryPercent:boolean;
  [key:string]:unknown;
}
export interface Media {source:string; title:string; artist:string; album:string; artwork:string|null; playing:boolean; position:number; duration:number; updatedAt:number; canSeek:boolean;}
export interface ClipboardItem {id:string;kind:'text'|'image'|'link'|'color';text:string;preview?:string;width?:number;height?:number;createdAt:number;pinned:boolean;}
export interface Task {id:string;text:string;done:boolean;createdAt:number;}
export interface FlowState {connected:boolean;ready:boolean;phase:'disconnected'|'idle'|'loading'|'disabled'|'unavailable'|'listening'|'processing'|'complete'|'cancelled'|'error';text:string;level:number;elapsed:number;captureId:number;owner:'hotkey'|'composer';hotkey:string;error:string;hosted?:boolean;}
export interface Timer {mode:'focus'|'break';focusMinutes:number;breakMinutes:number;remaining:number;running:boolean;deadline:number|null;tasks:Task[];activeTaskId?:string|null;}
export interface MirrorState {
  video?:{width:number;height:number}|null;
  phase:'idle'|'checking'|'missing'|'installing'|'ready'|'starting'|'live'|'error';
  tools?:{status:string;progress:number};
  devices:{id:string;name:string;status:string;transport?:'usb'|'wifi'}[];
  wireless?:{phase:'idle'|'discovering'|'choosing'|'pairing'|'paired'|'connecting'|'connected'|'disconnecting'|'disconnected'|'error';address:string|null;error:string;choices?:{address:string;name:string;service?:string}[]};
  lastWirelessAddress?:string;
  activeDevice:string|null;
  error:string;
}
export interface AppState {
  mirror?:MirrorState;
  power?:import('./power').PowerState;
  wifi?:null|{enabled:boolean;connected:boolean;name:string|null};
  settings:Settings;
  darch?:import('./darch').DarchState;
  agents?:AgentState;
  agentRequestPeek?:{id:string;expires:number}|null;
  agentCompletion?:AgentSession&{expires:number};
  overlays?:{edgeLight:boolean;cloak:boolean;brightnessRaised:boolean};
  notification?:NotificationPreview|null;
  notificationInbox?:{items:import('./notification-inbox').NotificationInboxItem[];unread:number};
  notificationAccess?:{status:string;enabled:boolean;diagnosticCode?:string;previewAllowed?:boolean;windowsMode?:string;suppression?:string};
  quickApps?:(QuickApp|null)[];
  downloads?:{enabled:boolean;items:DownloadItem[];error:string|null};
  morph?:Morph|null;
  privacy?:{camera:boolean;microphone:boolean};
  memoryOptimization?:{trimmed:number;skipped:number;reclaimedBytes:number;at:number};
  performanceProfile?:'saver'|'balanced'|'best';
  recording?:{status:'idle'|'starting'|'recording'|'stopping'|'complete'|'error';startedAt:number;bytes:number;file:string;error:string};
  phone?:PhoneState;
  flow?:FlowState;
  displays?:{id:string;label:string;primary:boolean}[];
  layout?:{displayId:string;displayWidth:number;displayHeight:number;anchor:number;side:boolean;edge:string};
  hud?:{kind:'volume'|'brightness';value:number;label:string;muted:boolean;expires:number};
  lyrics?:LyricsState|null;
  media:Media|null;
  stats:null|{cpu:number;memoryUsed:number;memoryTotal:number;down:number;up:number;storageFree:number;storageTotal:number;uptime:number;battery:number|null;charging:boolean;cpuHistory:number[];downHistory?:number[];upHistory?:number[];};
  audio:null|{volume:number;muted:boolean;output:string;devices:{id:string;name:string;active:boolean}[];levels:number[];};
  mixer:{id:string;name:string;volume:number;muted:boolean;active:boolean}[];
  brightness:number|null;
  bluetooth:null|{enabled:boolean;devices:{id:string;name:string;connected:boolean;battery:number|null}[];};
  clipboard:ClipboardItem[]; timer:Timer;
  weather:null|{provider?:string;providerUrl?:string;timezone?:string;updatedAt?:number;stale?:boolean;units?:string;city:string;temperature:number;isDay?:boolean;feelsLike:number|null;code:number;humidity:number;wind:number;high:number;low:number;sunrise:string|null;sunset:string|null;hourly:{time:string;temp:number;code:number;rain:number|null;wind?:number|null;isDay?:boolean}[];daily:{date:string;high:number;low:number;code:number;rain:number|null;wind?:number|null}[];};
  shelf:{id:string;name:string;path:string;size:number;kind:string}[];
  stopwatch:{running:boolean;elapsed:number;startedAt:number|null};
  teleprompter:{script:string;wpm:number};
  capabilities:Record<string,boolean>; errors:Record<string,string>;
}
type WirelessMirrorCommand = 'mirror.quickOpen'|'mirror.quickSelect'|'mirror.pair'|'mirror.connect'|'mirror.cancel'|'mirror.disconnect';
export type Command = WirelessMirrorCommand|'shortcuts.record'|'mirror.open'|'mirror.present'|'mirror.scan'|'mirror.install'|'mirror.start'|'mirror.stop'|'mirror.viewport'|'power.refresh'|'power.lid'|'power.awake.start'|'power.awake.stop'|'wifi.toggle'|'teleprompter.voice'|'darch.state'|'darch.refresh'|'darch.connect'|'darch.disconnect'|'darch.frame'|'darch.focus'|'darch.open'|'agents.dismiss'|'agents.respond'|'agents.changes'|'agents.diff'|'agents.open'|'agents.install'|'timer.adjust'|'widget.open'|'widget.navigate'|'widget.close'|'widget.pin'|'widget.dock'|'widget.resize'|'widget.state'|'edgeLight.toggle'|'cloak.toggle'|'cloak.dismiss'|'cloak.image'|'apps.folder'|'apps.website'|'notifications.copyCode'|'notifications.compose'|'notifications.openApp'|'notifications.continueDraft'|'notifications.enable'|'notifications.dismiss'|'notifications.read'|'notifications.readAll'|'bluetooth.refresh'|'apps.list'|'apps.assign'|'apps.open'|'apps.remove'|'apps.browse'|'weather.auto'|'task.select'|'morph.dismiss'|'downloads.open'|'downloads.reveal'|'stats.optimize'|'clipboard.action'|'clipboard.snippet'|'lyrics.refresh'|'lyrics.offset'|'ui.audioInterest'|'capture.cancel'|'capture.reveal'|'phone.start'|'phone.stop'|'phone.approve'|'phone.revoke'|'phone.cancel'|'phone.copyLink'|'phone.offer'|'shelf.copy'|'shelf.copyAll'|'shelf.save'|'shelf.clear'|'hud.adjust'|'window.anchor'|'flow.connect'|'flow.stop'|'flow.cancel'|'flow.settings'|'settings.update'|'media.playPause'|'media.next'|'media.previous'|'media.seek'|'media.open'|'audio.volume'|'audio.mute'|'audio.output'|'audio.sessionVolume'|'audio.sessionMute'|'brightness.set'|'bluetooth.toggle'|'bluetooth.settings'|'clipboard.copy'|'clipboard.paste'|'clipboard.remove'|'clipboard.pin'|'clipboard.clear'|'timer.toggle'|'timer.reset'|'timer.configure'|'task.add'|'task.toggle'|'task.remove'|'task.reorder'|'task.clearCompleted'|'weather.refresh'|'weather.location'|'shelf.add'|'shelf.remove'|'shelf.open'|'shelf.drag'|'stopwatch.toggle'|'stopwatch.reset'|'teleprompter.save'|'utility.open'|'capture.screenshot'|'capture.record'|'capture.stop'|'window.settings'|'window.closeSettings'|'window.fullscreen'|'window.quit'|'window.collapse'|'window.expand'|'ui.syncVisibility'|'ui.notificationAvailability'|'ui.interactive'|'ui.bounds'|'ui.contextMenu';
export interface NotchBridge {subscribeLevels?(listener:(levels:number[],voice?:number)=>void):()=>void;addDroppedFiles?(files:File[]):Promise<{ok:boolean;error?:string}>;getState():Promise<AppState>;command(name:Command,args?:unknown):Promise<{ok:boolean;error?:string;data?:unknown}>;subscribe(listener:(state:AppState)=>void):()=>void;onUi(listener:(event:{type:string;value?:unknown})=>void):()=>void;}
export interface NotchBridge {
  files?:import('./files-model').FilesRequest;
  readConversion?(id:string):Promise<{name:string;type:string;bytes:Uint8Array<ArrayBuffer>}>;
  saveConversion?(meta:{id:string;name:string;format:string},bytes:Uint8Array<ArrayBuffer>):Promise<{saved:boolean;name?:string}>;
}
declare global {interface Window {notch?:NotchBridge;}}
