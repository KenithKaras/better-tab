// @ts-check
// Pure backup JSON parser and sanitizer (no DOM / storage side effects).
import { LATER_KEY, sanitizeLaterItems } from './later-core.js';

/**
 * Parse and sanitize backup JSON text without throwing.
 * @param {string} text
 * @param {{ includeLater?: boolean }} [opts]
 * @returns {{ ok: true, data: any, wallpapers: any[] | null } | { ok: false, error: string }}
 */
export function parseBackupJson(text, { includeLater = true } = {}) {
  let raw;
  try {
    raw = JSON.parse(String(text || ''));
  } catch {
    return { ok: false, error: 'Malformed JSON' };
  }
  if (!raw || typeof raw !== 'object' || !raw.state?.profiles || !Array.isArray(raw.state.profiles)) {
    return { ok: false, error: 'Missing state.profiles' };
  }
  const data = { ...raw };
  const wallpapers = Array.isArray(data.wallpapers) ? data.wallpapers : null;
  for (const k of Object.keys(data)) {
    if (k !== 'state' && !k.includes(':')) delete data[k];
  }
  if (LATER_KEY in data) {
    if (!includeLater) delete data[LATER_KEY];
    else data[LATER_KEY] = sanitizeLaterItems(data[LATER_KEY]);
  }
  return { ok: true, data, wallpapers };
}
