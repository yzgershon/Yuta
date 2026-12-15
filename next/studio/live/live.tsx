import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { motion } from 'framer-motion';
import { useReducedMotion } from '../../src/media/clock';
import {
  ArrowLeft,
  AudioLines,
  ChevronDown,
  Image as Photo,
  Maximize2,
  MessageCircle,
  Minimize2,
  Music2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
} from 'lucide-react';
import { chats, ChatInbox, MessageControls, MessagePopup, useThreads, type Chat } from './messages';
import { MiniPlayer, MusicControls, MusicPopup, SongControls, useTrack, type Device } from './music';
import { useArtworkColors } from './palette';
import { Edge, LightControls, LightLevels, SystemPopup, type Effect, type Light, type Scene } from './light';
import './live.css';

const sections = [
  { id: 'messages', title: 'Messages', Icon: MessageCircle },
  { id: 'music', title: 'Music', Icon: AudioLines },
  { id: 'light', title: 'Glow', Icon: Sparkles },
] as const;
type Section = (typeof sections)[number]['id'];
const widths: Record<Scene, number> = {
  message: 450,
  inbox: 412,
  music: 374,
  rest: 154,
  volume: 258,
  brightness: 258,
  charging: 226,
  bluetooth: 252,
  flow: 318,
};

function Clock() {
  const [time, setTime] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setTime(new Date()), 10000);
    return () => clearInterval(id);
  }, []);
  return <time>{time.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>;
}

// Resize the shell, never the type. The inner box is laid out at its final
// width before the spring runs, so lines do not break repeatedly as it opens.
function Island({
  width,
  children,
  hold,
  identity,
}: {
  width: number;
  children: React.ReactNode;
  hold: (value: boolean) => void;
  identity: string;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(width);
  const [height, setHeight] = useState(34);
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    const frameEl = frame.current!,
      box = content.current!;
    const measure = () => {
      setAvailable(frameEl.clientWidth);
      setHeight(box.offsetHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frameEl);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  const target = Math.min(available, width);
  useLayoutEffect(() => {
    const box = content.current!;
    const shell = box.closest<HTMLElement>('.la-island')!;
    setHeight(box.offsetHeight);
    // The flat notch only sets the resting bounds. Wait until both axes fit
    // the full player before revealing its pre-laid-out content.
    const reveal = () => {
      const waiting =
        !reduced &&
        identity.startsWith('music:') &&
        (shell.clientWidth < target - 3 || shell.clientHeight < box.offsetHeight - 3);
      box.toggleAttribute('data-fitting', waiting);
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(shell);
    return () => observer.disconnect();
  }, [identity, target, reduced]);
  return (
    <div className="la-anchor" ref={frame} data-width={width}>
      <motion.div
        className="la-island"
        initial={{ width: 142, height: 32 }}
        animate={{ width: target, height }}
        transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 310, damping: 33, mass: 0.88 }}
        onMouseEnter={() => hold(true)}
        onMouseLeave={() => hold(false)}
      >
        <div className="la-skin" aria-hidden="true" />
        <div className="la-clip">
          <div className="la-content" ref={content} style={{ width: target }}>
            <div className="la-enter" key={identity}>
              {children}
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

type Reading = 'notice' | 'expanded' | 'reply';
type Event = { scene: Scene; serial: number; duration: number };
const first: Event = { scene: 'message', serial: 1, duration: 0 };

function LiveNotch() {
  const player = useTrack();
  const threads = useThreads();
  const [section, setSection] = useState<Section>('messages');
  const [event, setEvent] = useState(first);
  const [chat, setChat] = useState<Chat>(chats[0]);
  const [reading, setReading] = useState<Reading>('notice');
  const [fromInbox, setFromInbox] = useState(false);
  const [brightness, setBrightness] = useState(82);
  const [intensity, setIntensity] = useState(100);
  const [flatPreference, setFlat] = useState(false);
  const [tourFlat, setTourFlat] = useState(false);
  const palette = useArtworkColors(player.track.id, player.track.art);
  const [wallpaper, setWallpaper] = useState<'ridge' | 'silk'>('ridge');
  const [hold, setHold] = useState(false);
  const [focus, setFocus] = useState(false);
  const [tour, setTour] = useState(false);
  const timers = useRef<number[]>([]);
  const pendingMusic = useRef(false);
  const exitFocus = useRef<HTMLButtonElement>(null);
  const lastEffect = useRef<Effect>('volume');
  const [adjusting, setAdjusting] = useState(false);
  const { scene } = event;
  const flat = tour ? tourFlat : flatPreference;
  const flattened = scene === 'rest' && flat;
  const isCompact = scene === 'rest' && !flat && player.playing;
  const message = scene === 'message';
  const composing = message && reading === 'reply';
  const width = flattened ? 138 : isCompact ? 219 : composing ? 468 : widths[scene];

  const show = useCallback((next: Scene, duration = 0) => {
    if (next === 'music' || next === 'rest') pendingMusic.current = false;
    setEvent((old) => ({ scene: next, serial: old.serial + 1, duration }));
  }, []);
  function cancelTour() {
    for (const timer of timers.current) clearTimeout(timer);
    timers.current = [];
    setTour(false);
  }
  useEffect(() => {
    const onHide = () => {
      if (!document.hidden) return;
      pendingMusic.current = false;
      if (timers.current.length) show('rest');
      cancelTour();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      for (const timer of timers.current) clearTimeout(timer);
    };
  }, []);
  const settle = useCallback(() => {
    if (pendingMusic.current) {
      setSection('music');
      show('music', 4600);
    } else show('rest');
  }, [show]);
  useEffect(() => {
    if (!event.duration || hold || adjusting || tour || (scene === 'music' && !player.playing)) return;
    const id = window.setTimeout(settle, event.duration);
    return () => clearTimeout(id);
  }, [event, hold, tour, adjusting, scene, player.playing, settle]);

  function incoming(item: Chat, fromHistory = false) {
    setChat(item);
    setFromInbox(fromHistory);
    setReading(fromHistory ? 'expanded' : 'notice');
    if (fromHistory) threads.patch(item.id, { read: true });
    show('message');
  }
  function read(mode: Reading) {
    cancelTour();
    threads.patch(chat.id, { read: true });
    setReading(mode);
  }
  function openInbox() {
    cancelTour();
    setSection('messages');
    show('inbox');
  }
  function music(from: Device) {
    void player.start(from);
    show('music', 4600);
  }
  function nextSong() {
    player.advance();
    show('music', 4600);
  }
  const actions = {
    next: nextSong,
    flat,
    toggleFlat: () => {
      setFlat(!flat);
      show('rest');
    },
  };
  // A natural end and a manual skip use exactly the same player bounds.
  // Queue automatic changes behind a reply or another short-lived overlay.
  useEffect(() => {
    const audio = player.soundtrack;
    const ended = () => {
      if (document.hidden || audio.loop || !audio.ended) return;
      if (scene === 'rest' || scene === 'music') {
        setSection('music');
        nextSong();
      } else {
        player.advance();
        pendingMusic.current = true;
      }
    };
    audio.addEventListener('ended', ended);
    return () => audio.removeEventListener('ended', ended);
  }, [player.device, player.soundtrack, scene, show]);
  function backgroundMusic() {
    cancelTour();
    if (player.playing) {
      pendingMusic.current = false;
      player.pause();
      return;
    }
    pendingMusic.current = true;
    void player.start(player.device);
  }
  function selectAudio(file?: File) {
    player.replace(file);
    show('music', 4600);
  }
  function levelStart(event: React.PointerEvent) {
    if (!(event.target instanceof HTMLInputElement) || event.target.type !== 'range') return;
    setAdjusting(true);
    event.target.setPointerCapture(event.pointerId);
  }
  function adjust(kind: Effect, value?: number) {
    lastEffect.current = kind;
    if (kind === 'volume' && value !== undefined) {
      player.setVolume(value);
      player.setMuted(false);
    }
    if (kind === 'brightness' && value !== undefined) setBrightness(value);
    show(kind, kind === 'flow' ? 4900 : kind === 'volume' || kind === 'brightness' ? 2500 : 3600);
  }
  const light: Light = {
    brightness,
    intensity,
    adjust,
    intensityChange: (value) => {
      setIntensity(value);
      if (scene === 'rest') adjust(lastEffect.current);
      else setEvent((current) => ({ ...current, duration: 3000 }));
    },
    mute: () => {
      player.setMuted(!player.muted);
      if (player.muted && !player.volume) player.setVolume(32);
      adjust('volume');
    },
  };
  function switchSection(next: Section) {
    cancelTour();
    setSection(next);
    if (next === 'messages') incoming(chat);
    else if (next === 'music') music(player.device);
    else adjust('volume');
  }
  function repeat() {
    cancelTour();
    if (section === 'messages') incoming(chat);
    if (section === 'music') music(player.device);
    if (section === 'light') adjust(lastEffect.current);
  }
  function toggleFocus() {
    const next = !focus;
    setFocus(next);
    requestAnimationFrame(() => exitFocus.current?.focus({ preventScroll: true }));
  }
  function escape(e: KeyboardEvent) {
    if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return;
    e.preventDefault();
    cancelTour();
    if (composing) read('expanded');
    else if (message && fromInbox) openInbox();
    else if (message && reading === 'expanded') read('notice');
    else if (focus) toggleFocus();
    else settle();
  }

  useEffect(() => {
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  });

  // The song starts under the message. Its notice waits for the conversation
  // and then settles to cover + live audio, including after a device switch.
  function runTour() {
    if (tour) {
      cancelTour();
      player.pause();
      show('rest');
      return;
    }
    cancelTour();
    setTour(true);
    setSection('messages');
    incoming(chats[0]);
    setTourFlat(false);
    player.replace();
    pendingMusic.current = true;
    const at = (ms: number, action: () => void) => timers.current.push(window.setTimeout(action, ms));
    at(3900, settle);
    at(8500, () => show('rest'));
    at(10800, () => {
      setSection('light');
      adjust('volume', 24);
    });
    at(11400, () => adjust('volume', 72));
    at(13400, () => adjust('brightness', 42));
    at(14200, () => adjust('brightness', 90));
    at(15000, () => {
      setTourFlat(true);
      show('rest');
    });
    at(16400, () => {
      setSection('music');
      player.advance('Galaxy S24');
      show('music', 4600);
    });
    at(20100, () => {
      setTourFlat(false);
      show('rest');
    });
    at(22000, () => {
      setSection('light');
      adjust('bluetooth');
    });
    at(24700, () => adjust('charging'));
    at(27100, () => adjust('flow'));
    at(31000, () => {
      cancelTour();
      player.pause();
      setSection('messages');
      incoming(chats[0]);
    });
  }

  const tourButton = (
    <button className="la-tour" aria-pressed={tour} onClick={runTour}>
      {tour ? <Square size={11} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
      {tour ? 'Stop tour' : 'Play tour'}
    </button>
  );
  // Volume and brightness keep their meter mounted during continuous adjustments.
  function contentKey() {
    if (scene === 'music') return 'music:' + player.track.id;
    if (flattened) return 'flat';
    if (isCompact) return 'compact';
    if (message) return chat.id + event.serial;
    if (scene === 'flow' || scene === 'charging' || scene === 'bluetooth') return scene + event.serial;
    return scene;
  }
  function illumination() {
    if (message) return chat.app === 'Messages' ? 'blue' : 'mint';
    if (scene === 'rest') return isCompact ? 'music' : 'idle';
    if (scene === 'volume' && (player.muted || player.volume === 0)) return 'mute';
    return scene;
  }
  const level = scene === 'brightness' ? brightness : player.muted ? 0 : player.volume;
  function surface() {
    if (scene === 'rest') {
      if (flattened)
        return (
          <button
            className="la-flat"
            aria-label="Open player from flat notch"
            onClick={() => {
              setSection('music');
              show('music');
            }}
          />
        );
      if (isCompact)
        return (
          <MiniPlayer
            player={player}
            open={() => {
              setSection('music');
              show('music');
            }}
          />
        );
      return (
        <button onClick={openInbox} className="la-clock" aria-label="Open messages">
          <Clock />
          <ChevronDown size={13} />
        </button>
      );
    }
    if (scene === 'music') return <MusicPopup player={player} close={settle} next={nextSong} />;
    if (scene === 'message')
      return (
        <MessagePopup
          chat={chat}
          threads={threads}
          nextSong={pendingMusic.current && player.playing ? settle : undefined}
          expanded={reading !== 'notice'}
          replying={composing}
          read={() => read('expanded')}
          reply={() => read('reply')}
          cancel={() => read('expanded')}
          back={fromInbox ? openInbox : undefined}
          close={settle}
        />
      );
    if (scene === 'inbox')
      return <ChatInbox threads={threads} select={(item) => incoming(item, true)} close={settle} />;
    return <SystemPopup scene={scene} player={player} brightness={brightness} />;
  }
  return (
    <main className={'la-root' + (focus ? ' la-focus' : '')}>
      <header className="la-header">
        <a href="../index.html" aria-label="Back to Motion studio" title="Motion studio">
          <ArrowLeft size={16} />
          <span className="la-brand">
            <AudioLines size={21} strokeWidth={2.4} />
            Yuta
          </span>
        </a>
        <i />
        <h1>Live notch</h1>
        {tourButton}
      </header>
      <div className="la-layout">
        <section
          className="la-screen"
          aria-label="Notch preview"
          data-wall={wallpaper}
          data-tone={illumination()}
          data-state={scene}
          data-flat={flattened}
          data-track={player.track.id}
          data-playing={player.playing}
          data-read={composing ? 'compose' : message ? reading : 'none'}
          style={
            {
              ...palette,
              '--light': intensity / 100,
              '--shade': (100 - brightness) / 150,
              '--meter': level + '%',
            } as React.CSSProperties
          }
          onClickCapture={(event) => {
            if (tour && (event.target as Element).closest('.la-island')) cancelTour();
          }}
          onFocusCapture={(event) => {
            if (tour && event.target.closest('.la-island')) cancelTour();
          }}
        >
          <div className="la-wall" />
          <Edge
            scene={scene}
            level={level}
            stamp={scene === 'volume' || scene === 'brightness' ? 0 : event.serial}
          />
          <Island width={width} hold={setHold} identity={contentKey()}>
            {surface()}
          </Island>
          {(message || scene === 'inbox') && !focus && !tour && (
            <button
              className="la-bg-music"
              aria-label={player.playing ? 'Pause background music' : 'Start background music'}
              title={player.playing ? 'Pause music' : 'Start music without interrupting your reply'}
              onClick={backgroundMusic}
            >
              {player.playing ? <Pause size={13} fill="currentColor" /> : <Music2 size={15} />}
              {player.playing ? (pendingMusic.current ? 'Up next' : 'Playing') : 'Start music'}
            </button>
          )}
          {focus && section === 'music' && !tour && (
            <div className="la-quick-light la-quick-music">
              <SongControls {...actions} />
            </div>
          )}
          {focus && section === 'light' && !tour && (
            <div
              className="la-quick-light"
              onPointerDownCapture={levelStart}
              onLostPointerCapture={() => setAdjusting(false)}
            >
              <LightLevels player={player} light={light} active={scene} />
            </div>
          )}
          {focus && (
            <div className="la-focus-tools">
              {tourButton}
              {sections.map(({ id, title, Icon }) => (
                <button
                  key={id}
                  title={title}
                  aria-label={title}
                  aria-pressed={section === id}
                  onClick={() => switchSection(id)}
                >
                  <Icon size={16} />
                </button>
              ))}
            </div>
          )}
          <div className="la-screen-tools">
            <button
              aria-label="Change wallpaper"
              title="Change wallpaper"
              onClick={() => setWallpaper(wallpaper === 'ridge' ? 'silk' : 'ridge')}
            >
              <Photo size={16} />
            </button>
            <button aria-label="Replay event" title="Replay event" onClick={repeat}>
              <RotateCcw size={16} />
            </button>
            <button
              ref={exitFocus}
              aria-label={focus ? 'Exit full view' : 'Full view'}
              title={focus ? 'Exit full view' : 'Full view'}
              onClick={toggleFocus}
            >
              {focus ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
          </div>
          {tour && <div className="la-tour-progress" aria-hidden="true" />}
        </section>
        <aside
          className="la-sidebar"
          aria-label="Preview controls"
          onPointerDownCapture={(e) => {
            if (tour) cancelTour();
            levelStart(e);
          }}
          onLostPointerCapture={() => setAdjusting(false)}
          onKeyDownCapture={() => {
            if (tour) cancelTour();
          }}
        >
          <div className="la-tabs" role="group" aria-label="Preview scenes">
            {sections.map(({ id, title, Icon }) => (
              <button key={id} aria-pressed={section === id} onClick={() => switchSection(id)}>
                <Icon size={16} />
                {title}
              </button>
            ))}
          </div>
          {section === 'messages' && (
            <MessageControls
              chat={message ? chat : null}
              threads={threads}
              select={(item) => incoming(item)}
              inbox={openInbox}
            />
          )}
          {section === 'music' && (
            <MusicControls
              player={player}
              show={music}
              replace={selectAudio}
              {...actions}
              intensity={intensity}
              setIntensity={setIntensity}
            />
          )}
          {section === 'light' && <LightControls player={player} light={light} active={scene} />}
        </aside>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<LiveNotch />);
