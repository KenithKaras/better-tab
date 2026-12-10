// @ts-check
// "Update now": installs a new release straight from GitHub, for BetterTab loaded with
// "Load unpacked" (the browser doesn't update those by itself).
//
//  1. The first time, you pick the BetterTab folder and allow BetterTab to edit it (browsers never
//     let a page change files without that). The folder is remembered; the browser may ask to
//     allow editing again on a later update.
//  2. The release's zip is downloaded from GitHub and unpacked here, in the browser.
//  3. Its files are written over the old ones (manifest.json last), then BetterTab reloads itself.
//
// Your settings, notes and wallpapers live in the browser, not the folder, so they stay.
// Safety checks: the folder must be the BetterTab that's running (same name and version), it must
// not be a code project (no .git), and the zip must hold BetterTab at the release's version.
//
// Not for a store install: the Chrome Web Store doesn't allow extensions to replace their own code.
import { unzip } from './unzip.js';
import { compareVersions, currentVersion, REPO, UPSTREAM_REPO } from './updates.js';
import * as store from './store.js';

const DB = 'bettertab-updater', STORE = 'handles', KEY = 'folder';
export const JUST_UPDATED = 'upd:just';

/** True where "Update now" can work: an extension page in a browser with folder access. */
export const canUpdateInPlace = () => typeof window.showDirectoryPicker === 'function' && !!globalThis.chrome?.runtime?.reload;

/* ---------- the remembered folder (a handle kept in IndexedDB) ---------- */
function db() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { d.close(); resolve(req?.result); };
    tx.onerror = () => { d.close(); reject(tx.error); };
  });
}
const savedFolder = () => idb('readonly', (s) => s.get(KEY)).catch(() => null);
const saveFolder = (h) => idb('readwrite', (s) => s.put(h, KEY));
export const forgetFolder = () => idb('readwrite', (s) => s.delete(KEY));
export async function folderName() { return (await savedFolder())?.name || ''; }

async function readText(dir, name) {
  try { return await (await (await dir.getFileHandle(name)).getFile()).text(); } catch { return null; }
}
async function hasEntry(dir, name) {
  try { await dir.getDirectoryHandle(name); return true; } catch { /* not a folder */ }
  try { await dir.getFileHandle(name); return true; } catch { return false; }
}

/** Is this the folder the running BetterTab is loaded from? Throws a message for the person if not. */
async function checkFolder(dir) {
  if (await hasEntry(dir, '.git')) throw new Error('That folder is a code project (it has .git). Update it with git instead, or pick the folder you installed BetterTab from.');
  let m = null;
  try { m = JSON.parse(await readText(dir, 'manifest.json')); } catch { /* not readable */ }
  if (!m || m.name !== 'BetterTab') throw new Error('That isn’t the BetterTab folder. Pick the folder that has BetterTab’s manifest.json in it.');
  const mine = await currentVersion();
  if (compareVersions(m.version, mine) !== 0) throw new Error(`That folder has BetterTab ${m.version}, but ${mine} is running. Pick the folder BetterTab is loaded from (see Details on the extensions page).`);
}

/** The BetterTab folder, with permission to edit it. Must start from a click (the browser asks).
    beforePick: shown before the folder picker opens (says which folder to choose); false cancels. */
async function folderToUpdate(beforePick) {
  let dir = await savedFolder();
  if (dir) {
    const perm = await dir.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted' && (await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') dir = null;
    if (dir) {
      try { await checkFolder(dir); return dir; } catch { dir = null; } // moved or replaced: ask again
    }
  }
  if (beforePick && !(await beforePick())) throw new DOMException('Cancelled', 'AbortError');
  dir = await window.showDirectoryPicker({ id: 'bettertab', mode: 'readwrite' });
  await checkFolder(dir);
  await saveFolder(dir);
  return dir;
}

/* ---------- download, unpack, write ---------- */
async function download(url, onProgress) {
  const r = await fetch(url, { credentials: 'omit', cache: 'no-store' });
  if (!r.ok) throw new Error(`Couldn’t download the update (${r.status}).`);
  const total = +r.headers.get('content-length') || 0;
  if (!r.body || !total) return r.arrayBuffer();
  const reader = r.body.getReader(), parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    onProgress?.(got / total);
  }
  return new Blob(parts).arrayBuffer();
}

/** The zip's files with its top folder ("BetterTab/…") taken off. */
export function stripTop(files) {
  const names = [...files.keys()];
  const top = names.length && names.every((n) => n.includes('/')) ? names[0].split('/')[0] + '/' : '';
  if (!top || !names.every((n) => n.startsWith(top))) return files;
  return new Map(names.map((n) => [n.slice(top.length), files.get(n)]));
}

/** Write files (path → bytes) into dir, making folders as needed. manifest.json goes last. */
export async function writeFiles(dir, files, onProgress) {
  const order = [...files.keys()].filter((n) => n !== 'manifest.json');
  if (files.has('manifest.json')) order.push('manifest.json');
  let i = 0;
  for (const path of order) {
    const parts = path.split('/').filter(Boolean);
    if (parts.some((p) => p === '..' || p === '.')) continue; // never outside the folder
    let d = dir;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
    const fh = await d.getFileHandle(parts.at(-1), { create: true });
    const w = await fh.createWritable();
    await w.write(files.get(path));
    await w.close();
    onProgress?.(++i / order.length);
  }
}

/** Lowercase SHA-256 hex digest of an ArrayBuffer / Uint8Array. */
export async function sha256Hex(buf) {
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Install release rel ({ version, download, sha256 }). onStep(text, fraction) reports progress
 * (fraction 0–1 of the whole update, or null while waiting on you).
 * Resolves just before BetterTab reloads itself; throws an Error with a message for the person.
 * @param {{ version?: string, download?: string, sha256?: string | null }} rel
 * @param {(text: string, fraction: number | null) => void} [onStep]
 * @param {{ beforePick?: () => Promise<void> }} [opts]
 */
export async function installUpdate(rel, onStep = () => {}, { beforePick } = {}) {
  if (REPO === UPSTREAM_REPO) throw new Error('In-place updates are disabled on this fork while REPO points to upstream. Set REPO in js/updates.js to your own repository.');
  if (!canUpdateInPlace()) throw new Error('This browser can’t update BetterTab in place. Use Download instead.');
  if (!/\.zip(\?|$)/i.test(rel.download || '')) throw new Error('This release has no zip to install. Use Download instead.');
  onStep('Choose your BetterTab folder…', null);
  const dir = await folderToUpdate(beforePick);
  onStep('Downloading…', 0);
  const buf = await download(rel.download, (f) => onStep(`Downloading… ${Math.round(f * 100)}%`, f * 0.7));
  onStep('Verifying checksum…', 0.71);
  const expected = String(rel.sha256 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error('This release does not list a SHA-256 checksum in its release notes.');
  const actual = await sha256Hex(buf);
  if (actual !== expected) throw new Error('The downloaded update failed SHA-256 verification and was not installed.');
  onStep('Unpacking…', 0.72);
  const files = stripTop(await unzip(buf));
  let m = null;
  try { m = JSON.parse(new TextDecoder().decode(files.get('manifest.json'))); } catch { /* checked below */ }
  if (!m || m.name !== 'BetterTab') throw new Error('The download isn’t a BetterTab release.');
  if (compareVersions(m.version, await currentVersion()) <= 0) throw new Error(`The download is BetterTab ${m.version}, which isn’t newer than what you have.`);
  onStep('Installing…', 0.75);
  await writeFiles(dir, files, (f) => onStep(`Installing… ${Math.round(f * 100)}%`, 0.75 + f * 0.25));
  await store.set({ [JUST_UPDATED]: m.version }); // the next new tab says "Updated to …"
  onStep('Restarting BetterTab…', 1);
  setTimeout(() => chrome.runtime.reload(), 600);
}
