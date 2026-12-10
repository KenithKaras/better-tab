// @ts-check
// Built-in wallpapers, photo/video wallpaper builders, and date helpers.
import { DEFAULT_SETTINGS, CLOCK_KEYS } from './modes.js';

/** @type {Record<string, { name: string, bg: string, fg: string, thumb: string, clockTop?: number, clockFade?: number }>} */
export const BUILTINS = {
  builtin: { name: 'Mountains', bg: 'assets/wallpaper.jpg', fg: 'assets/wallpaper-fg.webp', thumb: 'assets/wallpaper-thumb.jpg' },
  dusk: { name: 'Dusk', bg: 'assets/wallpaper-dusk.jpg', fg: 'assets/wallpaper-dusk-fg.webp', thumb: 'assets/wallpaper-dusk-thumb.jpg', clockTop: 20, clockFade: 30 },
  glen: { name: 'Glen', bg: 'assets/wallpaper-glen.jpg', fg: 'assets/wallpaper-glen-fg.webp', thumb: 'assets/wallpaper-glen-thumb.jpg', clockTop: 13.5, clockFade: 20 },
  mist: { name: 'Mist', bg: 'assets/wallpaper-mist.jpg', fg: 'assets/wallpaper-mist-fg.webp', thumb: 'assets/wallpaper-mist-thumb.jpg', clockTop: 10, clockFade: 20 },
};

export const DEFAULT_CLOCK_TOP = 14; // vh
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

/** @param {any} p */
export const wallKey = (p) => p?.wallpaper || 'builtin';

/** @param {string} id */
export function clockDefaults(id) {
  const b = BUILTINS[id];
  /** @type {Record<string, any>} */
  const d = {};
  for (const k of CLOCK_KEYS) d[k] = /** @type {any} */ (DEFAULT_SETTINGS)[k];
  if (b?.clockFade != null) d.clockFade = b.clockFade;
  return d;
}

/** @param {Date} [d] */
export const todayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/**
 * Plain photo wallpaper: no cut-out, so the clock sits in front of it.
 * @param {File} f
 */
export async function photoWallpaper(f) {
  const bmp = await createImageBitmap(f);
  /** @param {number} max @param {number} q */
  const fit = async (max, q) => {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
    const ctx = c.getContext('2d');
    if (ctx) ctx.drawImage(bmp, 0, 0, c.width, c.height);
    return c.convertToBlob({ type: 'image/jpeg', quality: q });
  };
  const [bg, thumb] = [await fit(3840, 0.9), await fit(360, 0.8)];
  bmp.close?.();
  const name = (f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'My photo').slice(0, 24);
  return { id: 'wp_' + Math.random().toString(36).slice(2, 10), name, createdAt: Date.now(), kind: 'photo', bg, fg: null, thumb };
}

/**
 * Muted looping video wallpaper (MP4/WebM < 100 MB).
 * @param {File} f
 */
export async function videoWallpaper(f) {
  if (f.size > MAX_VIDEO_BYTES) throw new Error('Video too large');
  if (!/^video\/(mp4|webm)$/i.test(f.type) && !/\.(mp4|webm)$/i.test(f.name)) throw new Error('Unsupported video format');
  const url = URL.createObjectURL(f);
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Video load timed out')), 8000);
      v.onloadeddata = () => { clearTimeout(t); resolve(undefined); };
      v.onerror = () => { clearTimeout(t); reject(new Error('Invalid video')); };
      v.src = url;
    });
    if (!v.videoWidth || !v.videoHeight) throw new Error('No video frame');
    const k = Math.min(1, 360 / Math.max(v.videoWidth, v.videoHeight));
    const c = new OffscreenCanvas(Math.max(1, Math.round(v.videoWidth * k)), Math.max(1, Math.round(v.videoHeight * k)));
    const ctx = c.getContext('2d');
    if (ctx) ctx.drawImage(v, 0, 0, c.width, c.height);
    const thumb = await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
    const name = (f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'My video').slice(0, 24);
    return { id: 'wp_' + Math.random().toString(36).slice(2, 10), name, createdAt: Date.now(), kind: 'video', bg: f, fg: null, thumb };
  } finally {
    v.removeAttribute('src');
    v.load();
    URL.revokeObjectURL(url);
  }
}
