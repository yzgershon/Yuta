import React,{useEffect,useState} from 'react';
import {I,IconButton,Seek} from '../components';
import {shortTrack} from '../compact';
import {CompactSpectrum} from '../spectrum';
import type {AppState,Command} from '../contract';
import type {Morph} from '../activity';
import {songStyle,useArtworkPalette} from './palette';
import {sourceName} from './sources';
import './track-notice.css';

type Props={
  state:AppState; morph:Morph;
  run:(name:Command,args?:unknown)=>Promise<unknown>;
  select:(tab:'media')=>void;
};

export function TrackNotice({state,morph,run,select}:Props){
  const track=state.media;
  const palette=useArtworkPalette(track?.artwork||morph.artwork);
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    if(!track?.playing)return;
    const id=setInterval(()=>setNow(Date.now()),250);
    return()=>clearInterval(id);
  },[track?.playing]);
  const art=track?.artwork||morph.artwork;
  const title=shortTrack(track?.title||morph.title||'Now playing');
  const artist=track?.artist||morph.detail||sourceName(track?.source,title);
  const position=track?Math.min(track.duration||Infinity,track.position+(track.playing?Math.max(0,now-track.updatedAt)/1000:0)):0;
  const dismiss=()=>void run('morph.dismiss');
  return <div className="morph-surface morph-music track-notice" style={songStyle(palette)}>
    <div className="track-stack">
      <button className="track-id" aria-label="Open now playing" title={title+' · '+artist}
        onClick={()=>{dismiss();select('media');}}>
        <span className="track-cover">{art?<img src={art} alt=""/>:<I name="musicNotes" size={21}/>}</span>
        <span className="track-caption"><strong>{title}</strong><span>{artist}</span></span>
      </button>
      {state.settings.musicVisualizer&&<CompactSpectrum width={60} height={25} levels={state.audio?.levels} playing={!!track?.playing} tint={palette.accent}/>}
      <IconButton className="track-close" name="close" label="Dismiss notice" onClick={dismiss}/>
    </div>
    <Seek position={position} duration={track?.duration||0} disabled={!track?.canSeek} wave={!!track?.playing&&state.settings.musicVisualizer} onSeek={value=>void run('media.seek',{position:value})}/>
    <div className="track-controls">
      <IconButton name="previous" label="Previous track" disabled={!track} onClick={()=>void run('media.previous')}/>
      <IconButton className="track-toggle" name={track?.playing?'pause':'play'} label={track?.playing?'Pause':'Play'} disabled={!track} onClick={()=>void run('media.playPause')}/>
      <IconButton name="next" label="Next track" disabled={!track} onClick={()=>void run('media.next')}/>
    </div>
  </div>;
}
