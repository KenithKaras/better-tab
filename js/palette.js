// @ts-check
// Five clock colours taken from a picture: by how much of it they cover (more vivid counts
// more), kept apart from each other, and lifted to a readable brightness. Used by the new tab
// and by the 3D Wallpaper Engine, so both offer the same five.
export function pictureColors(img) {
  const out = [];
  try {
    const W = 80, H = 45, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data, buckets = new Map();
    for (let i = 0; i < d.length; i += 4) {
      const [h, sat, l] = rgbToHsl(d[i], d[i + 1], d[i + 2]);
      if (l < 0.08 || l > 0.97) continue;
      const key = `${Math.round(h / 20)}|${Math.round(sat * 4)}|${Math.round(l * 5)}`;
      const b = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0, sat };
      b.n++; b.r += d[i]; b.g += d[i + 1]; b.b += d[i + 2];
      buckets.set(key, b);
    }
    const ranked = [...buckets.values()].map((b) => ({ rgb: [b.r / b.n, b.g / b.n, b.b / b.n], score: b.n * (0.25 + b.sat) }))
      .sort((a, b) => b.score - a.score);
    for (const { rgb } of ranked) {
      const [h, sat, l] = rgbToHsl(...rgb);
      const col = hslToRgb(h, Math.min(1, sat * 1.15 + 0.05), Math.min(0.86, Math.max(0.62, l)));
      if (out.every((o) => Math.hypot(o[0] - col[0], o[1] - col[1], o[2] - col[2]) > 46)) out.push(col);
      if (out.length === 5) break;
    }
  } catch { /* a picture we can't read */ }
  const fill = [[255, 214, 170], [214, 196, 255], [255, 170, 150], [190, 226, 255], [240, 240, 240]];
  while (out.length < 5) out.push(fill[out.length]);
  return out.map(([r, g, b]) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''));
}

/** The clock's fill for a choice: 'default' / 'white' (null = the usual soft white), 'dark', 'w0'–'w4', 'custom'. */
export function clockFillFor(choice, palette, custom) {
  if (choice === 'dark') return '#1a1e21'; // the soft charcoal used for dark text on light wallpapers
  if (choice === 'custom') return custom || '#ffffff';
  if (/^w[0-4]$/.test(choice || '')) return palette[+choice[1]] || null;
  return null;
}

export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const dd = mx - mn, sat = l > 0.5 ? dd / (2 - mx - mn) : dd / (mx + mn);
  const h = mx === r ? (g - b) / dd + (g < b ? 6 : 0) : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4;
  return [h * 60, sat, l];
}
export function hslToRgb(h, sat, l) {
  const k = (n) => (n + h / 30) % 12, a = sat * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}


/** A swatch drawn like the clock: lighter at the top, deeper at the bottom. */
export const swatchBg = (c) => `linear-gradient(to bottom, color-mix(in srgb, ${c} 55%, #fff), ${c} 60%, color-mix(in srgb, ${c} 78%, #000))`;
/** Default and Dark, the two choices before the wallpaper's five. */
export const BASE_SWATCHES = [
  { id: 'white', label: 'White', bg: 'linear-gradient(to bottom, #fff, #c4eaec)' },
  { id: 'dark', label: 'Dark', bg: 'linear-gradient(to bottom, #2a3034, #16191c)' },
];
