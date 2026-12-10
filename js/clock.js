// @ts-check
// Clock tone, positioning, and entrance animations.
import { clockFillFor } from './palette.js';

/**
 * The colour actually showing: 'white', 'dark', or a colour choice ('w0'–'w4', 'custom').
 * @param {any} settings
 * @param {boolean} lightWall
 */
export function clockToneFor(settings, lightWall) {
  const c = settings.clockColor || 'default';
  if (c === 'white' || c === 'dark') return c;
  if (c === 'default' || settings.clockMini) return lightWall ? 'dark' : 'white';
  return c;
}

/**
 * @param {any} settings
 * @param {string[]} wallPalette
 */
export function applyClockColorToDom(settings, wallPalette) {
  const lightWall = document.body.classList.contains('wall-light-top');
  const tone = clockToneFor(settings, lightWall);
  const fill = tone === 'white' || tone === 'dark' ? null : clockFillFor(settings.clockColor || 'default', wallPalette, settings.clockCustom);
  document.body.classList.toggle('clock-tint', !!fill);
  document.body.classList.toggle('clock-dark', tone === 'dark');
  if (fill) document.documentElement.style.setProperty('--clock-fill', fill);
  const fade = (settings.clockFade ?? 0) / 100;
  document.body.classList.toggle('clock-fade-off', !fade);
  document.documentElement.style.setProperty('--clock-fade', String(fade));
}

/**
 * @param {number} v
 * @param {number} iw
 * @param {number} ih
 */
export function applyClockTopTo(v, iw, ih) {
  const root = document.documentElement.style;
  const W = innerWidth, H = innerHeight;
  if (!iw || !ih) {
    root.setProperty('--clock-top', v + 'vh');
    root.removeProperty('--wall-h');
    return;
  }
  const dh = ih * Math.max(W / iw, H / ih);
  const y = (H - dh) * 0.42;
  root.setProperty('--clock-top', (y + (v / 100) * dh) + 'px');
  root.setProperty('--wall-h', dh + 'px');
}
