import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronUp,
  Laptop,
  Music2,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Smartphone,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useReducedMotion } from '../../src/media/clock';
import { Level } from './light';
import { mp3Artwork } from './artwork';
import { reactiveLight } from './reactive';
import cover from './album.png?inline';
import tidal from './tidal.svg?inline';
import ember from './ember.svg?inline';

export type Device = 'This PC' | 'Galaxy S24';
const soundtrack = document.querySelector<HTMLAudioElement>('#soundtrack')!;
const sample = {
  id: 'breathe',
  title: 'Breathe',
  artist: 'Axl & Arth',
  url: soundtrack.src,
  art: cover,
  local: false,
};
const playlist = [
  sample,
  {
    id: 'tidal',
    title: 'Tidal',
    artist: 'Yuta Studio',
    url: document.querySelector<HTMLAudioElement>('#tidal')!.src,
    art: tidal,
    local: false,
  },
  {
    id: 'ember',
    title: 'Ember',
    artist: 'Yuta Studio',
    url: document.querySelector<HTMLAudioElement>('#ember')!.src,
    art: ember,
    local: false,
  },
];
const seconds = (n: number) => Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0');

// Route the sample through the meter before the output gain. A silent preview
// still uses the recording's real spectrum and never needs a microphone.
function createMeter(element: HTMLAudioElement) {
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 4096;
  analyser.smoothingTimeConstant = 0.24;
  const gain = context.createGain();
  gain.gain.value = 0;
  context.createMediaElementSource(element).connect(analyser).connect(gain).connect(context.destination);
  return { context, analyser, gain };
}

export function useTrack() {
  const graph = useRef<ReturnType<typeof createMeter> | null>(null);
  const fileURL = useRef('');
  const artURL = useRef('');
  const current = useRef(0);
  const request = useRef(0);
  const [device, setDevice] = useState<Device>('This PC');
  const [track, setTrack] = useState(sample);
  const [playing, setPlaying] = useState(false);
  const [audible, setAudible] = useState(false);
  const [volume, setVolume] = useState(64);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState('');
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);

  useEffect(() => {
    const player = soundtrack;
    player.onplay = () => setPlaying(true);
    player.onpause = () => setPlaying(false);
    player.ontimeupdate = () => setPosition(player.currentTime);
    player.ondurationchange = () => setDuration(Number.isFinite(player.duration) ? player.duration : 0);
    const onVisibility = () => {
      if (document.hidden) player.pause();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      request.current++;
      document.removeEventListener('visibilitychange', onVisibility);
      player.onplay = player.onpause = player.ontimeupdate = player.ondurationchange = null;
      player.pause();
      player.src = sample.url;
      if (fileURL.current) URL.revokeObjectURL(fileURL.current);
      fileURL.current = '';
      if (artURL.current) URL.revokeObjectURL(artURL.current);
      void graph.current?.context.close();
      graph.current = null;
    };
  }, []);

  useEffect(() => {
    const tap = graph.current;
    if (tap)
      tap.gain.gain.setTargetAtTime(audible && !muted ? volume / 100 : 0, tap.context.currentTime, 0.015);
  }, [audible, volume, muted, playing]);

  async function start(from: Device = device) {
    const player = soundtrack;
    const id = ++request.current;
    setDevice(from);
    setError('');
    try {
      const tap = (graph.current ??= createMeter(player));
      await Promise.all([tap.context.resume(), player.play()]);
    } catch {
      if (id === request.current) {
        player.pause();
        setError('Audio unavailable. Try Play or choose a different file.');
      }
    }
  }

  function pause() {
    request.current++;
    soundtrack.pause();
  }

  function seek(value: number) {
    if (!duration) return;
    soundtrack.currentTime = Math.max(0, Math.min(value, duration));
    setPosition(soundtrack.currentTime);
  }

  function select(index: number, from: Device, file?: File) {
    current.current = index;
    pause();
    if (fileURL.current) URL.revokeObjectURL(fileURL.current);
    fileURL.current = file ? URL.createObjectURL(file) : '';
    if (artURL.current) URL.revokeObjectURL(artURL.current);
    artURL.current = '';
    const next = file
      ? {
          id: 'local',
          art: '',
          title: file.name.replace(/\.[^.]+$/, '') || file.name,
          artist: 'Local audio',
          url: fileURL.current,
          local: true,
        }
      : playlist[index];
    setTrack(next);
    if (file) {
      // Slow artwork reads must never repaint a song that has already changed.
      void mp3Artwork(file)
        .then(async (blob) => {
          if (!blob || fileURL.current !== next.url) return;
          const image = await createImageBitmap(blob);
          image.close();
          if (fileURL.current !== next.url) return;
          const art = URL.createObjectURL(blob);
          artURL.current = art;
          setTrack({ ...next, art });
        })
        .catch(() => {
          /* The default music glyph works without artwork. */
        });
    }
    setDuration(0);
    setPosition(0);
    soundtrack.loop = next.local;
    soundtrack.src = next.url;
    void start(from);
  }
  function replace(file?: File) {
    select(file ? -1 : 0, 'This PC', file);
  }
  function advance(from: Device = device) {
    select((current.current + 1) % playlist.length, from);
  }
  return {
    track,
    device,
    playing,
    position,
    duration,
    error,
    audible,
    setAudible,
    muted,
    setMuted,
    volume,
    setVolume,
    start,
    pause,
    seek,
    replace,
    advance,
    soundtrack,
    analyser: graph.current?.analyser,
  };
}

export type Player = ReturnType<typeof useTrack>;

export function Spectrum({ player }: { player: Player }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();
  const count = 22;
  const { analyser, playing } = player;
  useEffect(() => {
    const root = ref.current;
    if (!root || !analyser || !playing || reduced) return;
    const bars = Array.from(root.querySelectorAll('i'));
    const data = new Float32Array(analyser.frequencyBinCount);
    const hzPerBin = analyser.context.sampleRate / analyser.fftSize;
    const edges = Array.from({ length: count + 1 }, (_, i) =>
      Math.round((52 * Math.pow(215, i / count)) / hzPerBin)
    );
    const levels = new Float32Array(count);
    const baseline = new Float32Array(count).fill(-55);
    const stage = root.closest<HTMLElement>('.la-screen')!;
    const halo = reactiveLight(stage);
    let last = 0,
      handle = 0;
    function frame(time: number) {
      handle = requestAnimationFrame(frame);
      if (time - last < 26) return;
      last = time;
      analyser!.getFloatFrequencyData(data);
      let sum = 0;
      bars.forEach((bar, i) => {
        const from = Math.max(1, edges[i]);
        const to = Math.max(from + 1, edges[i + 1]);
        let peak = -100;
        for (let j = from; j < to; j++) peak = Math.max(peak, data[j]);
        // Compare each band with its own recent level. A sustained bass note
        // should leave headroom for the next attack, even in a loud mix.
        const floor = Math.max(-78, peak);
        baseline[i] += (floor - baseline[i]) * (floor > baseline[i] ? 0.072 : 0.032);
        const contrast = Math.max(0, Math.min(1, (peak - baseline[i] + 7) / 18));
        const energy = Math.max(0, Math.min(1, (peak + 78 + i * 0.3) / 40));
        const target = energy * (0.14 + 0.86 * contrast);
        levels[i] += (target - levels[i]) * (target > levels[i] ? 0.89 : 0.39);
        const taper = 0.25 + 0.75 * Math.sin((Math.PI * (i + 0.5)) / count);
        bar.style.transform = 'scaleY(' + (0.095 + levels[i] * 0.905 * taper) + ')';
        sum += levels[i];
      });
      halo.update(levels, sum / count, time);
    }
    handle = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(handle);
      for (const bar of bars) bar.style.removeProperty('transform');
      halo.reset();
    };
  }, [analyser, playing, reduced, player.track.url]);
  return (
    <span className="spectrum" ref={ref} aria-hidden="true" data-playing={playing}>
      {Array.from({ length: count }, (_, i) => (
        <i key={i} style={{ backgroundColor: 'hsl(' + (201 + i * 2.85) + ' 94% 77%)' }} />
      ))}
    </span>
  );
}

function Cover({ player }: { player: Player }) {
  if (!player.track.art)
    return (
      <span className="la-cover local">
        <Music2 size={17} />
      </span>
    );
  return <img className="la-cover" alt="" src={player.track.art} />;
}

export function MiniPlayer({ player, open }: { player: Player; open: () => void }) {
  return (
    <button className="la-compact" onClick={open} aria-label={'Expand player for ' + player.track.title}>
      <Cover player={player} />
      <strong>{player.track.title}</strong>
      <Spectrum player={player} />
    </button>
  );
}

export function MusicPopup({ player, close, next }: { player: Player; close: () => void; next: () => void }) {
  const { track, device, duration, position, playing } = player;
  const DeviceIcon = device === 'This PC' ? Laptop : Smartphone;
  const fraction = duration ? position / duration : 0;
  return (
    <div className="la-player" aria-label="Music player" role="group">
      <div className="la-source">
        <span>
          <DeviceIcon size={14} />
          {track.local ? 'Local audio' : 'Spotify'}
          <i />
          {device}
        </span>
        <Spectrum player={player} />
        <button className="la-icon" onClick={close} aria-label="Collapse player">
          <ChevronUp size={16} />
        </button>
      </div>
      <div className="la-track">
        <Cover player={player} />
        <div className="la-name">
          <strong title={track.title}>{track.title}</strong>
          <small>{track.artist}</small>
        </div>
        <button
          className="la-play"
          aria-label={playing ? 'Pause' : 'Play'}
          onClick={() => (playing ? player.pause() : void player.start())}
        >
          {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
        </button>
        <button className="la-icon la-skip" aria-label="Skip track" title="Next song" onClick={next}>
          <SkipForward size={16} fill="currentColor" />
        </button>
      </div>
      <div className="la-progress">
        <span>{seconds(position)}</span>
        <div className="la-wave" style={{ '--progress': fraction * 100 + '%' } as React.CSSProperties}>
          <div className="la-played">
            <i style={{ animationPlayState: playing ? 'running' : 'paused' }} />
          </div>
          <input
            type="range"
            min={0}
            max={duration || 1}
            step={0.1}
            value={Math.min(position, duration)}
            aria-label="Track position"
            aria-valuetext={seconds(position)}
            onChange={(event) => player.seek(Number(event.target.value))}
          />
        </div>
        <span>{seconds(duration)}</span>
      </div>
    </div>
  );
}

type SongProps = { flat: boolean; toggleFlat: () => void; next: () => void };
export function SongControls({ flat, toggleFlat, next }: SongProps) {
  return (
    <div className="la-song-actions">
      <button
        onClick={toggleFlat}
        aria-pressed={flat}
        title={
          flat
            ? 'Return to the compact player after each song change'
            : 'Keep only the four-pixel strip between song changes'
        }
      >
        <span aria-hidden="true" />
        Flat notch
      </button>
      <button onClick={next}>
        <SkipForward size={15} fill="currentColor" />
        Next song
      </button>
    </div>
  );
}

export function MusicControls({
  player,
  show,
  replace,
  intensity,
  setIntensity,
  ...actions
}: SongProps & {
  intensity: number;
  setIntensity: (n: number) => void;
  player: Player;
  show: (from: Device) => void;
  replace: (file?: File) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const soundOn = player.audible && !player.muted && player.volume > 0;
  function toggleAudio() {
    if (!soundOn) {
      player.setMuted(false);
      if (!player.volume) player.setVolume(32);
    }
    player.setAudible(!soundOn);
  }
  return (
    <div className="la-options">
      <div className="la-options-head">
        <h2>Start playback</h2>
        <button className="la-text-action" aria-pressed={soundOn} onClick={toggleAudio}>
          {soundOn ? <Volume2 size={15} /> : <VolumeX size={15} />}Sound {soundOn ? 'on' : 'off'}
        </button>
      </div>
      <div className="la-devices">
        {(['This PC', 'Galaxy S24'] as const).map((device) => {
          const DeviceIcon = device === 'This PC' ? Laptop : Smartphone;
          return (
            <button
              key={device}
              aria-pressed={player.device === device && player.playing}
              onClick={() => show(device)}
            >
              <DeviceIcon size={19} strokeWidth={1.75} />
              <span>{device}</span>
            </button>
          );
        })}
      </div>
      <div className="la-now">
        <Cover player={player} />
        <div className="la-name">
          <strong title={player.track.title}>{player.track.title}</strong>
          <small>{player.track.artist}</small>
        </div>
        <button
          className="la-icon"
          aria-label="Restart audio sample"
          title="Restart"
          onClick={() => {
            player.seek(0);
            show(player.device);
          }}
        >
          <RotateCcw size={17} />
        </button>
        <button
          className="la-play"
          aria-label={player.playing ? 'Pause sample' : 'Play sample'}
          onClick={() => (player.playing ? player.pause() : show(player.device))}
        >
          {player.playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
      </div>
      <SongControls {...actions} />
      <div className="la-music-strength">
        <Level name="Glow strength" value={intensity} change={setIntensity}>
          <span>Glow strength</span>
        </Level>
      </div>
      <div className="la-file-picker">
        <input
          hidden
          type="file"
          accept="audio/*"
          ref={picker}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) replace(file);
            e.target.value = '';
          }}
        />
        <button className="la-text-action" onClick={() => picker.current?.click()}>
          <Music2 size={14} />
          Try your own audio
        </button>
        {player.track.local ? (
          <button className="la-text-action" onClick={() => replace()}>
            Use sample
          </button>
        ) : player.track.id !== 'breathe' ? (
          <span className="la-credit">Studio original</span>
        ) : (
          <span className="la-credit">
            <a
              href="https://opengameart.org/content/breathe"
              target="_blank"
              rel="noreferrer"
              title="Breathe by Axl &amp; Arth, excerpted and faded"
            >
              Excerpt
            </a>{' '}
            ·{' '}
            <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">
              CC BY 3.0
            </a>
          </span>
        )}
      </div>
      {player.error && (
        <p role="alert" className="la-error">
          {player.error}
        </p>
      )}
      <p className="la-note">
        {player.track.local
          ? 'Audio stays on this device. The light follows your track and uses embedded MP3 art when available.'
          : actions.flat
            ? 'After each song change, the player returns to a 4 px strip. Devices are simulated.'
            : 'Try Flat notch, then Next song. The glow follows the audio here. Devices are simulated.'}
      </p>
    </div>
  );
}
