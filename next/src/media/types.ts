// Lyrics payload published by desktop/media-services.cjs (MediaServices.onUpdate) as state.lyrics.
import type {AppState,Command} from '../contract';

export interface LyricWord {timeMs:number; endMs?:number; text:string}
/** timeMs is null for plain (untimed) lyrics. An empty text marks an instrumental gap. */
export interface LyricLine {timeMs:number|null; endMs?:number; text:string; words?:LyricWord[]}
export type LyricsStatus='idle'|'loading'|'synced'|'plain'|'instrumental'|'none'|'offline'|'error';
export interface LyricsState {
  status:LyricsStatus;
  trackKey:string|null;
  title:string;
  artist:string;
  source:string|null;
  sourceId:number|null;
  synced:boolean;
  hasWordSync:boolean;
  lines:LyricLine[];
  offsetMs:number;
  error:string|null;
  retryAt:number|null;
  cached?:boolean;
  updatedAt:number;
}
export type LyricsCommand='lyrics.refresh'|'lyrics.offset';
export type RoomState=AppState&{lyrics?:LyricsState|null};
export type RoomRun=(name:Command|LyricsCommand,args?:unknown)=>Promise<unknown>;
/** Accepts Root's existing Run type before and after lyrics commands are added to Command. */
export type AnyRun=RoomRun|((name:Command,args?:unknown)=>Promise<unknown>);
