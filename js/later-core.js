// @ts-check
// Pure helpers for "Save for later" URL normalization, deduplication, and 200-item capping.

export const LATER_KEY = 'later:items';
export const MAX_LATER_ITEMS = 200;
export const MAX_LATER_URL_LEN = 2048;
export const MAX_LATER_TITLE_LEN = 300;

/** Normalize an http/https URL (strip fragment and trailing slash), or '' if invalid/disallowed. */
export function normalizeLaterUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return ''; }
  const proto = u.protocol.toLowerCase();
  if (proto !== 'http:' && proto !== 'https:') return '';
  u.hash = '';
  if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '');
  let href = u.href;
  if (u.pathname === '/' && !u.search && href.endsWith('/')) href = href.slice(0, -1);
  if (href.length > MAX_LATER_URL_LEN) return '';
  return href;
}

export function hostFallback(url) {
  try { return new URL(url).hostname.replace(/^www\./, '') || url; } catch { return url; }
}

/** Cap to 200 items by dropping oldest read items first, then oldest unread items. */
export function capLaterItems(items) {
  const list = [...items];
  while (list.length > MAX_LATER_ITEMS) {
    let dropIdx = -1;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].read) { dropIdx = i; break; }
    }
    if (dropIdx < 0) dropIdx = list.length - 1;
    list.splice(dropIdx, 1);
  }
  return list;
}

/** Validate and sanitize an untrusted array of saved items (e.g. from backup import). */
export function sanitizeLaterItems(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const it of raw) {
    if (!it || typeof it !== 'object') continue;
    const url = normalizeLaterUrl(it.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const title = String(it.title || hostFallback(url)).trim().slice(0, MAX_LATER_TITLE_LEN) || hostFallback(url);
    const savedAt = typeof it.savedAt === 'number' && Number.isFinite(it.savedAt) ? it.savedAt : Date.now();
    out.push({
      id: typeof it.id === 'string' && it.id ? it.id.slice(0, 40) : 'lt_' + Math.random().toString(36).slice(2, 10),
      url,
      title,
      savedAt,
      read: !!it.read,
    });
  }
  return capLaterItems(out);
}
