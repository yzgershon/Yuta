import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BatteryCharging, Bluetooth, Headphones, Mic, Sun, Volume1, Volume2, VolumeX, Zap } from 'lucide-react';
import { useReducedMotion } from '../../src/media/clock';
import type { Player } from './music';

export type Effect = 'volume' | 'brightness' | 'charging' | 'bluetooth' | 'flow';
export type Scene = Effect | 'message' | 'inbox' | 'music' | 'rest';
export type Light = {
  brightness: number;
  intensity: number;
  adjust: (effect: Effect, value?: number) => void;
  intensityChange: (value: number) => void;
  mute: () => void;
};

const events = [
  { kind: 'charging', title: 'Charging', Icon: BatteryCharging },
  { kind: 'bluetooth', title: 'Bluetooth', Icon: Bluetooth },
  { kind: 'flow', title: 'Flow', Icon: Mic },
] as const;

// One light source for the lip of the notch and the full top edge. Level
// changes move the same light, even when successive keypresses overlap.
export function Edge({ scene, level, stamp }: { scene: Scene; level: number; stamp: number }) {
  const meter = scene === 'volume' || scene === 'brightness';
  const trace = useRef<SVGPathElement>(null);
  useLayoutEffect(() => {
    const path = trace.current!;
    const screen = path.closest<HTMLElement>('.la-screen')!;
    const island = screen.querySelector<HTMLElement>('.la-island')!;
    function draw() {
      const w = screen.clientWidth;
      const rect = island.getBoundingClientRect();
      const l = (w - rect.width) / 2,
        r = w - l,
        h = rect.height;
      screen.style.setProperty('--lip', h + 'px');
      screen.style.setProperty('--span', rect.width + 'px');
      screen.style.setProperty('--reach', String((50 * (rect.width + 2 * h)) / (w + 2 * h)));
      const ear = Math.min(26, Math.max(15, w * 0.04));
      const shoulder = Math.min(24, h * 0.45),
        bottom = Math.min(35, h * 0.55);
      const a = Math.min(8, h * 0.2),
        b = Math.min(8, h * 0.12),
        corner = Math.min(w * 0.1, 30);
      path.setAttribute(
        'd',
        [
          'M 0 1 H',
          l - ear,
          'C',
          l - ear * 0.33,
          1,
          l,
          a,
          l,
          shoulder,
          'V',
          h - bottom,
          'C',
          l,
          h - b,
          l + 8,
          h,
          l + corner,
          h,
          'H',
          r - corner,
          'C',
          r - 8,
          h,
          r,
          h - b,
          r,
          h - bottom,
          'V',
          shoulder,
          'C',
          r,
          a,
          r + ear * 0.33,
          1,
          r + ear,
          1,
          'H',
          w,
        ].join(' ')
      );
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(screen);
    observer.observe(island);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <div className="la-aura" aria-hidden="true">
        <div className="la-crown" />
        <svg className="la-trace" width="100%" height="100%" fill="none" stroke="url(#light-ramp)">
          <use href="#top-edge" className="la-diffuse" strokeWidth="22" />
          <use href="#top-edge" className="la-bloom" strokeWidth="8" />
        </svg>
        <div className="la-pools">
          <i />
          <i />
          <i />
        </div>
        <div className="la-cast" key={stamp} />
        {meter && <div className="la-cursor" />}
        <svg className="la-silk" viewBox="0 0 600 100" preserveAspectRatio="none" fill="none">
          <defs>
            <linearGradient id="spectrum-ramp">
              <stop stopColor="var(--a)" stopOpacity="0" />
              <stop offset=".24" stopColor="var(--a)" />
              <stop offset=".51" stopColor="var(--core)" />
              <stop offset=".76" stopColor="var(--b)" />
              <stop offset="1" stopColor="var(--b)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <g stroke="url(#spectrum-ramp)">
            {[0, 1, 2, 3, 4].map((i) => (
              <path key={i} className="la-thread" />
            ))}
          </g>
        </svg>
      </div>
      <div className="la-edge" aria-hidden="true" data-meter={meter}>
        <svg className="la-trace" width="100%" height="100%" fill="none" strokeLinecap="round">
          <defs>
            <path id="top-edge" ref={trace} pathLength="100" />
            <linearGradient id="light-ramp">
              <stop stopColor="var(--a)" />
              <stop offset=".31" stopColor="var(--a)" />
              <stop offset=".5" stopColor="var(--core)" />
              <stop offset=".69" stopColor="var(--b)" />
              <stop offset="1" stopColor="var(--b)" />
            </linearGradient>
          </defs>
          <g stroke="url(#light-ramp)">
            <use href="#top-edge" className="la-outline" strokeWidth="2" />
            <use href="#top-edge" className="la-core" stroke="#fff" strokeWidth=".85" />
            <g stroke="white" className="la-glints" strokeWidth="2.1" strokeDasharray="3 100">
              <use href="#top-edge" />
              <use href="#top-edge" />
            </g>
            {meter && (
              <use
                href="#top-edge"
                strokeWidth="2.2"
                className="la-meter"
                strokeDasharray="100"
                strokeDashoffset={100 - level}
              />
            )}
          </g>
          <use
            key={stamp}
            href="#top-edge"
            stroke="white"
            strokeWidth="1.35"
            strokeDasharray="12 100"
            className="la-flare"
          />
        </svg>
      </div>
    </>
  );
}

function Flow() {
  const text = 'Can we move tomorrow’s meeting to ten?';
  const reduced = useReducedMotion();
  const [length, setLength] = useState(0);
  useEffect(() => {
    if (reduced) return;
    let count = 0;
    const handle = window.setInterval(() => {
      count++;
      setLength(count);
      if (count >= text.length) clearInterval(handle);
    }, 55);
    return () => clearInterval(handle);
  }, [reduced]);
  const finished = reduced || length >= text.length;
  return (
    <div className="la-flow">
      <div>
        <Mic size={16} />
        Flow <span>{finished ? 'Transcribed' : 'Listening'}</span>
      </div>
      <p>
        {finished ? text : text.slice(0, length)}
        {!finished && <i />}
      </p>
    </div>
  );
}

export function SystemPopup({
  scene,
  player,
  brightness,
}: {
  scene: Effect;
  player: Player;
  brightness: number;
}) {
  if (scene === 'flow') return <Flow />;
  if (scene === 'charging')
    return (
      <div className="la-power">
        <Zap size={17} fill="currentColor" />
        <strong>Charging</strong>
        <span>72%</span>
        <div className="la-battery">
          <i />
        </div>
      </div>
    );
  if (scene === 'bluetooth')
    return (
      <div className="la-buds">
        <Headphones size={25} />
        <div className="la-name">
          <small>Connected</small>
          <strong>Galaxy Buds</strong>
        </div>
        <span aria-label="82% battery">82%</span>
      </div>
    );
  const light = scene === 'brightness';
  const value = light ? brightness : player.muted ? 0 : player.volume;
  const Icon = light ? Sun : value === 0 ? VolumeX : value < 45 ? Volume1 : Volume2;
  const label = light ? 'Brightness' : player.muted ? 'Muted' : 'Volume';
  return (
    <div className="la-hud" aria-label={label} role="status">
      <Icon size={20} />
      <div>
        <i style={{ width: value + '%' }} />
      </div>
      <strong>{!light && player.muted ? 'Muted' : value + '%'}</strong>
    </div>
  );
}

export function Level({
  name,
  value,
  change,
  children,
}: {
  name: string;
  value: number;
  change: (n: number) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="la-level">
      {children}
      <input
        type="range"
        aria-label={name}
        min={0}
        max={100}
        value={value}
        style={{ '--fill': value + '%' } as React.CSSProperties}
        onChange={(e) => change(+e.target.value)}
      />
      <output>{value}%</output>
    </div>
  );
}

type LightProps = { player: Player; light: Light; active: Scene };

export function LightLevels({ player, light, active }: LightProps) {
  return (
    <div className="la-levels">
      <Level name="Volume" value={player.muted ? 0 : player.volume} change={(v) => light.adjust('volume', v)}>
        <button onClick={() => light.adjust('volume')} aria-pressed={active === 'volume'}>
          <Volume2 size={17} />
          Volume
        </button>
      </Level>
      <Level name="Brightness" value={light.brightness} change={(v) => light.adjust('brightness', v)}>
        <button onClick={() => light.adjust('brightness')} aria-pressed={active === 'brightness'}>
          <Sun size={17} />
          Brightness
        </button>
      </Level>
    </div>
  );
}

export function LightControls({ player, light, active }: LightProps) {
  return (
    <div className="la-options">
      <div className="la-options-head">
        <h2>Screen lighting</h2>
        <button className="la-text-action" onClick={light.mute}>
          {player.muted ? <Volume2 size={15} /> : <VolumeX size={15} />}
          {player.muted ? 'Unmute' : 'Mute'}
        </button>
      </div>
      <LightLevels player={player} light={light} active={active} />
      <div className="la-events">
        {events.map(({ title, kind, Icon }) => (
          <button key={kind} aria-pressed={active === kind} onClick={() => light.adjust(kind)}>
            <Icon size={21} strokeWidth={1.7} />
            {title}
          </button>
        ))}
      </div>
      <div className="la-strength">
        <Level name="Glow strength" value={light.intensity} change={light.intensityChange}>
          <span>Glow strength</span>
        </Level>
      </div>
      <p className="la-note">Drag a slider to move the light. These controls affect the preview only.</p>
    </div>
  );
}
