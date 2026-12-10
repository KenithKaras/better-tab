// Optional settings sync via chrome.storage.sync (apps, modes and settings only).
// - Never syncs tokens, credentials, secret links, or device-local flags.
// - Splits JSON into <= 8KB-safe chunks (chrome.storage.sync.QUOTA_BYTES_PER_ITEM),
//   writing only changed chunks and debouncing >= 3s to stay well below write limits.
// - Falls back cleanly to local storage when sync quota is exceeded or unavailable.
import { note, isQuotaError } from './quiet-errors.js';

const META_KEY = 'sync:meta';
const CHUNK_PREFIX = 'sync:';
const LOCAL_META_KEY = 'sync:localAt';
// chrome.storage.sync limits each item (key + JSON value) to 8192 bytes, and total to 102400 bytes.
const MAX_ITEM_BYTES = 7600;
const MAX_TOTAL_BYTES = 96000;
const WRITE_DEBOUNCE = 3000;

const INSTANCE_ID = Math.random().toString(36).slice(2, 10);
const enc = new TextEncoder();
const byteLen = (s) => enc.encode(s).length;

const syncArea = () => (typeof chrome !== 'undefined' && chrome.storage?.sync) || null;
const localArea = () => (typeof chrome !== 'undefined' && chrome.storage?.local) || null;

const TOKEN_KEY_RE = /token|secret|auth|password|cookie/i;
const EXCLUDED_SETTING_KEYS = new Set(['weatherLoc', 'syncEnabled', 'bookmarksStrip', 'backupWallpapers', 'dockAutoFill', 'focusMode', 'tabsPanel', 'saveMenu']);

function sanitizeSettings(src) {
  if (!src || typeof src !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(src)) {
    if (TOKEN_KEY_RE.test(k) || EXCLUDED_SETTING_KEYS.has(k)) continue;
    out[k] = v;
  }
  return out;
}

function preserveLocalSettings(localSettings, targetSettings) {
  for (const k of EXCLUDED_SETTING_KEYS) {
    if (localSettings && k in localSettings) targetSettings[k] = localSettings[k];
  }
  return targetSettings;
}

/** Build a token-free sync snapshot of apps, modes and settings from state. */
export function extractSyncPayload(st) {
  if (!st || typeof st !== 'object') return null;
  const profiles = (st.profiles || []).map((p) => ({
    id: p.id,
    name: p.name,
    wallpaper: p.wallpaper,
    ...(p.wallClocks ? { wallClocks: p.wallClocks } : {}),
    ...(p.clock ? { clock: p.clock } : {}),
    ...(p.showSearch !== undefined ? { showSearch: p.showSearch } : {}),
    ...(p.showWatch !== undefined ? { showWatch: p.showWatch } : {}),
    apps: (p.apps || []).map((a) => ({
      id: a.id,
      name: a.name,
      url: a.url,
      ...(a.builtin ? { builtin: a.builtin } : {}),
      ...(a.icon?.kind === 'remote' ? { icon: { kind: 'remote', url: a.icon.url, source: a.icon.source } } : {}),
    })),
  }));

  const modeSettings = {};
  for (const [id, ms] of Object.entries(st.modeSettings || {})) {
    modeSettings[id] = sanitizeSettings(ms);
  }

  return {
    v: st.v || 2,
    activeProfile: st.activeProfile,
    settings: sanitizeSettings(st.settings),
    modeSettings,
    profiles,
    notesAdded: !!st.notesAdded,
    prairieDefault: !!st.prairieDefault,
    duskDefault: !!st.duskDefault,
    wxLocSet: !!st.wxLocSet,
  };
}

/** Merge a synced payload onto the current local state, keeping local widgets, icons and device-local settings. */
export function mergeSyncPayload(localState, synced) {
  if (!synced?.profiles?.length) return localState;
  const localProfiles = new Map((localState?.profiles || []).map((p) => [p.id, p]));
  const localApps = new Map();
  for (const p of localState?.profiles || []) {
    for (const a of p.apps || []) localApps.set(a.id, a);
  }

  const profiles = synced.profiles.map((sp) => {
    const lp = localProfiles.get(sp.id);
    const apps = (sp.apps || []).map((sa) => {
      const la = localApps.get(sa.id);
      if (!sa.icon && la?.icon && la.url === sa.url) return { ...sa, icon: la.icon };
      return { ...sa, icon: sa.icon || null };
    });
    return {
      ...sp,
      apps,
      ...(lp?.widgets ? { widgets: lp.widgets } : {}),
    };
  });

  const syncedSettings = sanitizeSettings(synced.settings);
  const mergedSettings = preserveLocalSettings(
    localState?.settings,
    { ...(localState?.settings || {}), ...syncedSettings },
  );

  const mergedModeSettings = {};
  const localModes = localState?.modeSettings || {};
  for (const [id, ms] of Object.entries(synced.modeSettings || {})) {
    mergedModeSettings[id] = preserveLocalSettings(localModes[id], sanitizeSettings(ms));
  }
  for (const [id, ms] of Object.entries(localModes)) {
    if (!mergedModeSettings[id]) mergedModeSettings[id] = ms;
  }

  return {
    ...localState,
    v: synced.v || localState?.v || 2,
    activeProfile: synced.activeProfile || localState?.activeProfile || 'chill',
    settings: mergedSettings,
    modeSettings: mergedModeSettings,
    profiles,
    notesAdded: synced.notesAdded ?? localState?.notesAdded,
    prairieDefault: synced.prairieDefault ?? localState?.prairieDefault,
    duskDefault: synced.duskDefault ?? localState?.duskDefault,
    wxLocSet: synced.wxLocSet ?? localState?.wxLocSet,
  };
}

/** Split string into chunks whose `key + JSON.stringify(chunk)` each fit in maxBytes. */
export function chunkString(str, maxBytes = MAX_ITEM_BYTES, keyFor = (i) => CHUNK_PREFIX + i) {
  const chunks = [];
  let pos = 0;
  while (pos < str.length) {
    const key = keyFor(chunks.length);
    const keyBytes = byteLen(key);
    let hi = Math.min(str.length, pos + maxBytes);
    let lo = pos + 1;
    let best = lo;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const slice = str.slice(pos, mid);
      if (keyBytes + byteLen(JSON.stringify(slice)) <= maxBytes) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (best < str.length && best - 1 > pos) {
      const code = str.charCodeAt(best);
      if (code >= 0xDC00 && code <= 0xDFFF) best--;
    }
    chunks.push(str.slice(pos, best));
    pos = best;
  }
  return chunks;
}

export function unchunkStrings(record, meta) {
  if (!meta || !Number.isInteger(meta.n) || meta.n < 0) return null;
  let out = '';
  for (let i = 0; i < meta.n; i++) {
    const part = record[CHUNK_PREFIX + i];
    if (typeof part !== 'string') return null;
    out += part;
  }
  return out;
}

export function createSync({ onRemoteChange }) {
  let stateName = 'off'; // 'off' | 'synced' | 'quota' | 'unavailable'
  let selfWrite = false;
  let applyingRemote = false;
  let lastLocalAt = 0;
  let writeTimer = null;
  let listenerAdded = false;

  async function readLocalAt() {
    const loc = localArea();
    if (!loc) return 0;
    try { return (await loc.get(LOCAL_META_KEY))[LOCAL_META_KEY] || 0; } catch { return 0; }
  }
  async function writeLocalAt(at) {
    if (at > lastLocalAt) lastLocalAt = at;
    const loc = localArea();
    if (!loc) return;
    try { await loc.set({ [LOCAL_META_KEY]: lastLocalAt }); } catch { /* ignore */ }
  }

  async function pull() {
    const area = syncArea();
    if (!area) return null;
    try {
      const first = await area.get(META_KEY);
      const meta = first[META_KEY];
      if (!meta || !Number.isInteger(meta.n)) return null;
      const keys = Array.from({ length: meta.n }, (_, i) => CHUNK_PREFIX + i);
      const got = await area.get(keys);
      const raw = unchunkStrings(got, meta);
      if (!raw) return null;
      const updatedAt = meta.updatedAt ?? meta.at ?? 0;
      return { updatedAt, by: meta.by || '', data: JSON.parse(raw) };
    } catch (err) {
      note('sync read failed', err);
      return null;
    }
  }

  async function pushNow(st) {
    if (applyingRemote) return false;
    const area = syncArea();
    if (!area) { stateName = 'unavailable'; return false; }
    const payload = extractSyncPayload(st);
    if (!payload) return false;
    const raw = JSON.stringify(payload);
    if (byteLen(raw) > MAX_TOTAL_BYTES) {
      stateName = 'quota';
      note('sync payload exceeds sync storage quota; staying on local storage');
      return false;
    }
    const chunks = chunkString(raw);
    const updatedAt = Math.max(Date.now(), lastLocalAt + 1);

    try {
      const prevMeta = (await area.get(META_KEY))[META_KEY];
      const prevN = prevMeta?.n || 0;
      const prevKeys = prevN ? Array.from({ length: prevN }, (_, i) => CHUNK_PREFIX + i) : [];
      const existing = prevKeys.length ? await area.get(prevKeys) : {};

      const toWrite = {};
      let anyChunkChanged = prevN !== chunks.length;
      for (let i = 0; i < chunks.length; i++) {
        const k = CHUNK_PREFIX + i;
        if (existing[k] !== chunks[i]) {
          toWrite[k] = chunks[i];
          anyChunkChanged = true;
        }
      }

      if (!anyChunkChanged) {
        await writeLocalAt(updatedAt);
        stateName = 'synced';
        return true;
      }

      toWrite[META_KEY] = { v: 1, n: chunks.length, updatedAt, by: INSTANCE_ID };
      selfWrite = true;
      await area.set(toWrite);
      if (prevN > chunks.length) {
        const stale = Array.from({ length: prevN - chunks.length }, (_, k) => CHUNK_PREFIX + (chunks.length + k));
        await area.remove(stale).catch(() => {});
      }
      await writeLocalAt(updatedAt);
      stateName = 'synced';
      return true;
    } catch (err) {
      const msg = `${err?.name || ''} ${err?.message || err || ''}`;
      if (isQuotaError(err) || /max_items|quota|too large/i.test(msg)) {
        stateName = 'quota';
        note('sync quota exceeded, falling back to local storage:', err);
      } else {
        note('sync write failed, falling back to local storage:', err);
      }
      return false;
    } finally {
      setTimeout(() => { selfWrite = false; }, 300);
    }
  }

  function schedulePush(st) {
    if (applyingRemote) return;
    lastLocalAt = Math.max(lastLocalAt, Date.now());
    clearTimeout(writeTimer);
    writeTimer = setTimeout(() => { pushNow(st); }, WRITE_DEBOUNCE);
  }

  function ensureListener() {
    if (listenerAdded || typeof chrome === 'undefined' || !chrome.storage?.onChanged) return;
    listenerAdded = true;
    let pullTimer = null;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync' || selfWrite || applyingRemote) return;
      if (!Object.keys(changes).some((k) => k === META_KEY || k.startsWith(CHUNK_PREFIX))) return;
      clearTimeout(pullTimer);
      pullTimer = setTimeout(async () => {
        if (selfWrite || applyingRemote) return;
        const remote = await pull();
        if (!remote || remote.by === INSTANCE_ID || remote.updatedAt <= lastLocalAt) return;
        applyingRemote = true;
        clearTimeout(writeTimer);
        try {
          await writeLocalAt(remote.updatedAt);
          stateName = 'synced';
          await onRemoteChange?.(remote.data);
        } finally {
          applyingRemote = false;
        }
      }, 200);
    });
  }

  async function init(st) {
    if (!st?.settings?.syncEnabled) { stateName = 'off'; return null; }
    if (!syncArea()) { stateName = 'unavailable'; return null; }
    ensureListener();
    lastLocalAt = await readLocalAt();
    const remote = await pull();
    if (remote && remote.updatedAt > lastLocalAt) {
      applyingRemote = true;
      try {
        await writeLocalAt(remote.updatedAt);
        stateName = 'synced';
        return remote.data;
      } finally {
        applyingRemote = false;
      }
    }
    if (!remote) await pushNow(st);
    else stateName = 'synced';
    return null;
  }

  async function enable(st, { askMerge } = {}) {
    if (!syncArea()) { stateName = 'unavailable'; return { ok: false, reason: 'unavailable' }; }
    ensureListener();
    lastLocalAt = await readLocalAt();
    const remote = await pull();
    if (remote?.data && remote.updatedAt > lastLocalAt) {
      const useRemote = askMerge ? await askMerge() : true;
      if (useRemote) {
        applyingRemote = true;
        try {
          await writeLocalAt(remote.updatedAt);
          stateName = 'synced';
          return { ok: true, remote: remote.data };
        } finally {
          applyingRemote = false;
        }
      }
    }
    const pushed = await pushNow(st);
    return { ok: pushed || stateName === 'quota', quota: stateName === 'quota' };
  }

  function disable() {
    clearTimeout(writeTimer);
    stateName = 'off';
  }

  return {
    init,
    enable,
    disable,
    pushNow,
    schedulePush,
    status: () => stateName,
    supported: () => !!syncArea(),
  };
}
