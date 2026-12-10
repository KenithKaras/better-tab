// Wallpapers (IndexedDB) and the downloadable 3D Wallpaper Engine model (Cache Storage).
// Shared by the new tab page and the engine page — both run on the extension's origin.
import { note } from './quiet-errors.js';

export const MAX_IMPORT_WALLPAPERS = 10;
export const MAX_IMPORT_ITEM_BYTES = 8 * 1024 * 1024;
const ALLOWED_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,/i;

/* ---------------- wallpapers ---------------- */

const DB_NAME = 'bettertab';
const DB_VERSION = 1;
const STORE = 'wallpapers';

let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const s = t.objectStore(STORE);
    const out = fn(s);
    t.oncomplete = () => resolve(out?.result ?? out);
    t.onerror = () => reject(t.error);
  }));
}

/** { id, name, createdAt, bg: Blob, fg: Blob|null, thumb: Blob, clockTop: number(vh) } */
export const putWallpaper = (w) => tx('readwrite', (s) => { s.put(w); return w; });
export const getWallpaper = (id) => tx('readonly', (s) => s.get(id));
export const deleteWallpaper = (id) => tx('readwrite', (s) => s.delete(id));
export const clearWallpapers = () => tx('readwrite', (s) => s.clear());
export async function listWallpapers() {
  const all = await tx('readonly', (s) => s.getAll());
  return (all || []).sort((a, b) => a.createdAt - b.createdAt);
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export function dataUrlToBlob(url, maxBytes = MAX_IMPORT_ITEM_BYTES) {
  if (typeof url !== 'string' || !ALLOWED_DATA_URL_RE.test(url)) return null;
  const comma = url.indexOf(',');
  const b64 = url.slice(comma + 1);
  if (Math.floor((b64.length * 3) / 4) > maxBytes) return null;
  const head = url.slice(0, comma);
  const mime = head.slice(5, head.indexOf(';')).toLowerCase();
  try {
    const bin = atob(b64);
    if (bin.length > maxBytes) return null;
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  } catch (err) {
    note('invalid wallpaper data url', err);
    return null;
  }
}

/** Serialize custom wallpapers from IndexedDB for backup JSON export. */
export async function exportWallpapers(onProgress) {
  const list = await listWallpapers();
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const w = list[i];
    if (!(w.bg instanceof Blob) || w.kind === 'video') continue;
    onProgress?.(i + 1, list.length);
    out.push({
      id: w.id,
      name: w.name,
      createdAt: w.createdAt,
      ...(w.clockTop != null ? { clockTop: w.clockTop } : {}),
      ...(w.clockFade != null ? { clockFade: w.clockFade } : {}),
      bg: await blobToDataUrl(w.bg),
      fg: w.fg instanceof Blob ? await blobToDataUrl(w.fg) : null,
      thumb: w.thumb instanceof Blob ? await blobToDataUrl(w.thumb) : null,
    });
  }
  return out;
}

/** Restore serialized custom wallpapers into IndexedDB (max 10 wallpapers, max 8 MB each, PNG/JPEG/WebP only). */
export async function importWallpapers(list) {
  if (!Array.isArray(list)) return 0;
  if (list.length > MAX_IMPORT_WALLPAPERS) {
    note(`capping wallpaper import from ${list.length} to ${MAX_IMPORT_WALLPAPERS}`);
  }
  let count = 0;
  for (const w of list.slice(0, MAX_IMPORT_WALLPAPERS)) {
    if (!w || typeof w.id !== 'string') continue;
    const bg = dataUrlToBlob(w.bg, MAX_IMPORT_ITEM_BYTES);
    if (!bg) { note('skipped invalid or oversized wallpaper:', w.id); continue; }
    const fg = w.fg ? dataUrlToBlob(w.fg, MAX_IMPORT_ITEM_BYTES) : null;
    const thumb = w.thumb ? dataUrlToBlob(w.thumb, MAX_IMPORT_ITEM_BYTES) : null;
    const total = bg.size + (fg?.size || 0) + (thumb?.size || 0);
    if (total > MAX_IMPORT_ITEM_BYTES) { note('skipped wallpaper exceeding 8 MB item limit:', w.id); continue; }
    await putWallpaper({
      id: w.id,
      name: String(w.name || 'My wallpaper').slice(0, 80),
      createdAt: Number(w.createdAt) || Date.now(),
      bg,
      fg,
      thumb,
      ...(w.clockTop != null ? { clockTop: +w.clockTop } : {}),
      ...(w.clockFade != null ? { clockFade: +w.clockFade } : {}),
    });
    count++;
  }
  return count;
}

/* ---------------- engine model ---------------- */

// Depth Anything V2 Small (Apache-2.0), 8-bit quantised ONNX export — about 27 MB.
// "model_quantized" is the variant Transformers.js uses by default in browsers.
export const MODEL_URL = 'https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main/onnx/model_quantized.onnx';
export const MODEL_SIZE_MB = 27;
const CACHE = 'bettertab-engine-v2';
const OLD_CACHES = [];

export async function engineInstalled() {
  try {
    const c = await caches.open(CACHE);
    return !!(await c.match(MODEL_URL));
  } catch {
    return false;
  }
}

/** Download the model once, reporting progress (0–1). Resolves when cached. */
export async function downloadEngine(onProgress = () => {}, signal) {
  const res = await fetch(MODEL_URL, { signal, credentials: 'omit' });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  const total = +res.headers.get('content-length') || MODEL_SIZE_MB * 1024 * 1024;
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress(Math.min(1, got / total));
  }
  if (got < 1_000_000) throw new Error('Download was incomplete');
  const blob = new Blob(chunks, { type: 'application/octet-stream' });
  // ONNX files are protobuf; a stray HTML/JSON error page would start with "<" or "{".
  const head = new Uint8Array(await blob.slice(0, 1).arrayBuffer())[0];
  if (head === 0x3c || head === 0x7b) throw new Error('The server sent a web page instead of the model');
  const c = await caches.open(CACHE);
  await c.put(MODEL_URL, new Response(blob, { headers: { 'content-length': String(blob.size) } }));
  for (const old of OLD_CACHES) await caches.delete(old).catch(() => {});
  onProgress(1);
  return blob.size;
}

export async function loadModelBytes() {
  const c = await caches.open(CACHE);
  const r = await c.match(MODEL_URL);
  if (!r) throw new Error('Engine is not downloaded');
  return new Uint8Array(await r.arrayBuffer());
}

/** Remove the model (wallpapers you already made are kept). */
export async function removeEngine() {
  await caches.delete(CACHE);
  for (const old of OLD_CACHES) await caches.delete(old).catch(() => {});
}
