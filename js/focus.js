// @ts-check
// Focus mode tied to the Pomodoro widget.
// Uses declarativeNetRequestWithHostAccess + per-site optional host permissions and chrome.alarms
// so distracting sites redirect to focus-blocked.html while a Pomodoro focus session is active.
import { note } from './quiet-errors.js';

export const RULE_BASE = 1000;
export const MAX_SITES = 20;
export const FOCUS_ALARM = 'focus-end';

const BLOCKED_SCHEMES = /^(chrome|chrome-extension|edge|about|file|javascript|data|view-source):/i;

/** Normalize a user-entered domain or URL into a safe hostname, or '' if disallowed. */
export function normalizeBlockedHost(raw) {
  let s = String(raw || '').trim().toLowerCase();
  if (!s || BLOCKED_SCHEMES.test(s)) return '';
  s = s.replace(/^[a-z]+:\/\//, '').replace(/^\*\./, '').replace(/^www\./, '').split(/[/?#:]/)[0];
  if (!s || s === 'newtab' || s === 'localhost') return '';
  if (typeof chrome !== 'undefined' && chrome.runtime?.id && s === chrome.runtime.id) return '';
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s)) return '';
  const tld = s.slice(s.lastIndexOf('.') + 1);
  if (!/^[a-z]{2,}$/.test(tld)) return '';
  return s;
}

export const siteOrigin = (host) => `*://*.${host}/*`;

export function hasSitePermission(host) {
  const clean = normalizeBlockedHost(host);
  if (!clean || typeof chrome === 'undefined' || !chrome.permissions?.contains) return Promise.resolve(false);
  try {
    return Promise.resolve(chrome.permissions.contains({ origins: [siteOrigin(clean)] }))
      .catch((e) => { note('permissions.contains(origin) failed', e); return false; });
  } catch (e) {
    note('permissions.contains(origin) failed', e);
    return Promise.resolve(false);
  }
}

// Must run synchronously inside a user-gesture click handler (no await before it).
export function requestSitePermission(host) {
  const clean = normalizeBlockedHost(host);
  if (!clean || typeof chrome === 'undefined' || !chrome.permissions?.request) {
    note('chrome.permissions.request unavailable');
    return Promise.resolve(false);
  }
  try {
    return Promise.resolve(chrome.permissions.request({ origins: [siteOrigin(clean)] }))
      .catch((e) => { note('permissions.request(origin) failed', e); return false; });
  } catch (e) {
    note('permissions.request(origin) failed', e);
    return Promise.resolve(false);
  }
}

export async function removeSitePermission(host, remainingSites = []) {
  const clean = normalizeBlockedHost(host);
  if (!clean || typeof chrome === 'undefined' || !chrome.permissions?.remove) return false;
  const origin = siteOrigin(clean);
  if (remainingSites.some((s) => siteOrigin(normalizeBlockedHost(s)) === origin)) return false;
  try {
    return await chrome.permissions.remove({ origins: [origin] });
  } catch (e) {
    note('permissions.remove(origin) failed', e);
    return false;
  }
}

/** Parse an array or comma/newline-separated string into unique, safe hostnames (max 20). */
export function parseBlockedDomains(raw) {
  const parts = Array.isArray(raw) ? raw : String(raw || '').split(/[\s,;]+/);
  const seen = new Set();
  const out = [];
  for (const part of parts) {
    const s = normalizeBlockedHost(part);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= MAX_SITES) break;
  }
  return out;
}

/** Latest endsAt timestamp (ms) for an actively running Pomodoro focus session, or 0. */
export function activeFocusEndsAt(st) {
  const now = Date.now();
  let latest = 0;
  for (const p of st?.profiles || []) {
    for (const w of p.widgets || []) {
      if (w.type !== 'pomodoro') continue;
      const run = w.data?.run;
      if (run?.running && run.phase === 'focus' && run.endsAt > now) {
        if (run.endsAt > latest) latest = run.endsAt;
      }
    }
  }
  return latest;
}

/** True when any Pomodoro widget across modes is actively running a focus session. */
export function isPomodoroFocusing(st) {
  return activeFocusEndsAt(st) > Date.now();
}

async function getDynamicFocusRuleIds() {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  return existing.map((r) => r.id).filter((id) => id >= RULE_BASE);
}

/** Start blocking `sites` until `endsAt` (ms timestamp) and schedule the focus-end alarm. */
export async function startFocus(endsAt, sites) {
  const cleanSites = parseBlockedDomains(sites);
  if (!endsAt || endsAt <= Date.now() || !cleanSites.length) {
    await stopFocus(cleanSites);
    return false;
  }
  if (typeof chrome === 'undefined' || !chrome.declarativeNetRequest?.updateDynamicRules) return false;
  try {
    const allowed = [];
    for (const host of cleanSites) {
      if (await hasSitePermission(host)) allowed.push(host);
    }
    const removeRuleIds = await getDynamicFocusRuleIds();
    const addRules = allowed.map((host, i) => ({
      id: RULE_BASE + i,
      priority: 1,
      action: {
        type: 'redirect',
        redirect: { extensionPath: `/focus-blocked.html?site=${encodeURIComponent(host)}` },
      },
      condition: { urlFilter: `||${host}`, resourceTypes: ['main_frame'] },
    }));
    if (removeRuleIds.length || addRules.length) {
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
    }
    if (addRules.length) {
      await chrome.storage?.local?.set({ focusEndsAt: endsAt, sites: allowed });
      chrome.alarms?.create?.(FOCUS_ALARM, { when: endsAt });
      return true;
    }
    await chrome.storage?.local?.set({ focusEndsAt: null, sites: cleanSites });
    await chrome.alarms?.clear?.(FOCUS_ALARM);
    return false;
  } catch (err) {
    note('startFocus failed', err);
    return false;
  }
}

/** Stop Focus mode immediately: remove rules >= 1000, clear focusEndsAt and alarm. */
export async function stopFocus(sites) {
  if (typeof chrome === 'undefined') return;
  try {
    if (chrome.declarativeNetRequest?.getDynamicRules) {
      const removeRuleIds = await getDynamicFocusRuleIds();
      if (removeRuleIds.length) {
        await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds });
      }
    }
    const patch = sites !== undefined ? { focusEndsAt: null, sites: parseBlockedDomains(sites) } : { focusEndsAt: null };
    await chrome.storage?.local?.set(patch);
    await chrome.alarms?.clear?.(FOCUS_ALARM);
  } catch (err) {
    note('stopFocus failed', err);
  }
}

/** Remove dynamic focus rules if focusEndsAt is missing or already expired. */
export async function cleanupExpiredFocus() {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  try {
    const { focusEndsAt } = await chrome.storage.local.get(['focusEndsAt']);
    if (!focusEndsAt || focusEndsAt <= Date.now()) await stopFocus();
  } catch (err) {
    note('cleanupExpiredFocus failed', err);
  }
}

/** Sync Chrome dynamic redirect rules with the current Focus mode & Pomodoro state. */
export async function syncFocusRules(st) {
  const sites = parseBlockedDomains(st?.settings?.focusSites);
  if (!st?.settings?.focusMode) {
    await stopFocus(sites);
    return false;
  }
  const endsAt = activeFocusEndsAt(st);
  if (!endsAt) {
    await stopFocus(sites);
    return false;
  }
  return startFocus(endsAt, sites);
}
