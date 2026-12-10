// @ts-check
// Local-only "Save for later" storage helpers (chrome.storage.local key 'later:items').
// Never synced via chrome.storage.sync.
import { note } from './quiet-errors.js';
import {
  LATER_KEY,
  MAX_LATER_ITEMS,
  MAX_LATER_URL_LEN,
  MAX_LATER_TITLE_LEN,
  normalizeLaterUrl,
  hostFallback,
  capLaterItems,
  sanitizeLaterItems,
} from './later-core.js';

export {
  LATER_KEY,
  MAX_LATER_ITEMS,
  MAX_LATER_URL_LEN,
  MAX_LATER_TITLE_LEN,
  normalizeLaterUrl,
  capLaterItems,
  sanitizeLaterItems,
};

export async function loadLaterItems() {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return [];
  try {
    const res = await chrome.storage.local.get([LATER_KEY]);
    return Array.isArray(res?.[LATER_KEY]) ? res[LATER_KEY] : [];
  } catch (err) {
    note('loadLaterItems failed', err);
    return [];
  }
}

export async function saveLaterItems(items) {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  try {
    await chrome.storage.local.set({ [LATER_KEY]: capLaterItems(items) });
  } catch (err) {
    note('saveLaterItems failed', err);
  }
}

export async function addLaterItem(rawUrl, rawTitle = '') {
  const url = normalizeLaterUrl(rawUrl);
  if (!url) return null;
  const title = String(rawTitle || '').trim().slice(0, MAX_LATER_TITLE_LEN) || hostFallback(url);
  const cur = await loadLaterItems();
  const existing = cur.find((it) => normalizeLaterUrl(it.url) === url);
  const filtered = cur.filter((it) => normalizeLaterUrl(it.url) !== url);
  const nextItem = {
    id: existing?.id || ('lt_' + Math.random().toString(36).slice(2, 10)),
    url,
    title: rawTitle ? title : (existing?.title || title),
    savedAt: Date.now(),
    read: false,
  };
  const next = capLaterItems([nextItem, ...filtered]);
  await saveLaterItems(next);
  return nextItem;
}

export async function toggleLaterRead(id, read) {
  const cur = await loadLaterItems();
  const next = cur.map((it) => (it.id === id ? { ...it, read: read === undefined ? !it.read : !!read } : it));
  await saveLaterItems(next);
  return next;
}

export async function removeLaterItem(id) {
  const cur = await loadLaterItems();
  const next = cur.filter((it) => it.id !== id);
  await saveLaterItems(next);
  return next;
}

export function hasContextMenuPermission() {
  if (typeof chrome === 'undefined' || !chrome.permissions?.contains) return Promise.resolve(false);
  try {
    return Promise.resolve(chrome.permissions.contains({ permissions: ['contextMenus'] }))
      .catch((e) => { note('permissions.contains(contextMenus) failed', e); return false; });
  } catch (e) {
    note('permissions.contains(contextMenus) failed', e);
    return Promise.resolve(false);
  }
}

// Must run synchronously inside a user-gesture click handler.
export function requestContextMenuPermission() {
  if (typeof chrome === 'undefined' || !chrome.permissions?.request) {
    note('chrome.permissions.request unavailable');
    return Promise.resolve(false);
  }
  try {
    return Promise.resolve(chrome.permissions.request({ permissions: ['contextMenus'] }))
      .catch((e) => { note('permissions.request(contextMenus) failed', e); return false; });
  } catch (e) {
    note('permissions.request(contextMenus) failed', e);
    return Promise.resolve(false);
  }
}
