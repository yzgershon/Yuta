import { useEffect, useState, type CSSProperties } from 'react';

type Palette = [number, number, number];
const fallback: Record<string, Palette> = {
  breathe: [266, 330, 26],
  tidal: [177, 207, 247],
  ember: [340, 5, 36],
  local: [183, 222, 271],
};

// Sample once per cover, regardless of the playback frame rate. Weight bright
// chromatic pixels over shadows and keep the second hue distinct from the first.
function extract(image: HTMLImageElement, backup: Palette): Palette {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (!ctx) return backup;
  ctx.drawImage(image, 0, 0, 32, 32);
  const pixels = ctx.getImageData(0, 0, 32, 32).data;
  const hues = new Float32Array(36);
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2];
    const peak = Math.max(r, g, b);
    const range = peak - Math.min(r, g, b);
    if (range < 15 || peak < 48 || pixels[i + 3] < 120) continue;
    const sector = peak === r ? (g - b) / range : peak === g ? 2 + (b - r) / range : 4 + (r - g) / range;
    const bin = Math.round((sector + 6) * 6) % 36;
    hues[bin] += range * (peak / 255) ** 1.4;
  }
  const primary = hues.indexOf(Math.max(...hues));
  if (!hues[primary]) return backup;
  let distance = 0;
  let score = 0;
  for (let i = 0; i < hues.length; i++) {
    const offset = ((i - primary + 54) % 36) - 18;
    const weight = hues[i] * Math.min(10, Math.abs(offset)) ** 1.5;
    if (Math.abs(offset) >= 4 && weight > score) {
      score = weight;
      distance = offset;
    }
  }
  const center = primary * 10 + distance * 5;
  const radius = Math.max(30, Math.abs(distance) * 5);
  return [center - radius, center, center + radius];
}

const cached = new Map<string, Palette>();
export function useArtworkColors(id: string, art: string) {
  const [sampled, setSampled] = useState<{ src: string; palette: Palette }>();
  useEffect(() => {
    if (!art || cached.has(art)) return;
    let active = true;
    const img = new Image();
    img.src = art;
    void img
      .decode()
      .then(() => {
        if (!active) return;
        const palette = extract(img, fallback[id]);
        if (id !== 'local') cached.set(art, palette);
        setSampled({ src: art, palette });
      })
      .catch(() => {
        /* Keep the default colors for unreadable art. */
      });
    return () => {
      active = false;
    };
  }, [id, art]);
  const [a, b, c] = (sampled?.src === art ? sampled.palette : cached.get(art)) ?? fallback[id];
  return {
    '--song-a': 'hsl(' + a + ' 100% 62%)',
    '--song-b': 'hsl(' + b + ' 100% 59%)',
    '--song-c': 'hsl(' + c + ' 100% 62%)',
  } as CSSProperties;
}
