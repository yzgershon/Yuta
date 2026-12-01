// Friendly names for the Windows media-session source (an AUMID or executable name).
const BROWSERS:[RegExp,string][]=[[/msedge|microsoftedge/i,'Edge'],[/chrome/i,'Chrome'],[/brave/i,'Brave'],[/firefox/i,'Firefox'],[/opera/i,'Opera'],[/vivaldi/i,'Vivaldi']];
const APPS:[RegExp,string][]=[[/spotify/i,'Spotify'],[/applemusic|apple\.music|itunes/i,'Apple Music'],[/zunemusic|mediaplayer|zune/i,'Media Player'],[/vlc/i,'VLC'],[/tidal/i,'TIDAL'],[/deezer/i,'Deezer'],[/amazon.*music/i,'Amazon Music'],[/foobar/i,'foobar2000'],[/musicbee/i,'MusicBee'],[/aimp/i,'AIMP'],[/winamp/i,'Winamp'],[/youtube\s*music|ytmdesktop/i,'YouTube Music'],[/soundcloud/i,'SoundCloud'],[/plex/i,'Plex']];
export function sourceName(source:string|null|undefined,title=''):string{
  const s=String(source||'');
  for(const [re,name] of APPS)if(re.test(s))return name;
  for(const [re,name] of BROWSERS)if(re.test(s))return /youtube/i.test(title)?`YouTube · ${name}`:name;
  const exe=s.split(/[\\/!]/).pop()?.replace(/\.exe$/i,'').replace(/_[a-z0-9]{10,}$/i,'').split('.').pop()||'';
  if(!exe)return 'Your music app';
  return exe.charAt(0).toUpperCase()+exe.slice(1);
}
