// Background service worker for Gmail Basic-Auth suppression, Focus mode lifecycle, and "Save to BetterTab" context menu.
// Plain script (no ES module imports).

// Take the "sign in required" header off Gmail's feed replies, and fetch slots from the background
// so the browser never pops up a Username / Password box over the new tab.
const NO_SIGNIN_BOX = {
  id: 1,
  priority: 1,
  action: { type: 'modifyHeaders', responseHeaders: [{ header: 'www-authenticate', operation: 'remove' }] },
  condition: { urlFilter: '|https://mail.google.com/mail/u/*/feed/atom', resourceTypes: ['xmlhttprequest', 'other'] },
};
try {
  chrome.declarativeNetRequest?.updateSessionRules({ removeRuleIds: [1], addRules: [NO_SIGNIN_BOX] }).catch(() => {});
} catch { /* not supported: the background request alone already avoids the box */ }

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

async function readGmailSlot(u) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(`https://mail.google.com/mail/u/${u}/feed/atom`, { credentials: 'include', redirect: 'manual', cache: 'no-store', signal: ctrl.signal });
    if (r.type === 'opaqueredirect' || !r.ok) return null;
    const xml = await r.text();
    const email = ((xml.match(/<title>([^<]*)<\/title>/) || [])[1]?.match(EMAIL) || xml.match(EMAIL) || [])[0];
    return email ? { index: u, email } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

const FOCUS_RULE_BASE = 1000;
const FOCUS_ALARM = 'focus-end';
const LATER_MENU_ID = 'save-to-bettertab';
const LATER_KEY = 'later:items';
const MAX_LATER_ITEMS = 200;
const MAX_LATER_URL_LEN = 2048;
const MAX_LATER_TITLE_LEN = 300;

function logBg(...args) {
  console.debug('[BetterTab]', ...args);
}

/* ---------- Focus mode ---------- */

async function clearFocusRules() {
  try {
    if (chrome.declarativeNetRequest?.getDynamicRules) {
      const existing = await chrome.declarativeNetRequest.getDynamicRules();
      const removeRuleIds = existing
        .map((r) => r.id)
        .filter((id) => id >= FOCUS_RULE_BASE);
      if (removeRuleIds.length) {
        await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds });
      }
    }
    await chrome.storage.local.set({ focusEndsAt: null });
    await chrome.alarms?.clear?.(FOCUS_ALARM);
  } catch (err) {
    logBg('background clearFocusRules failed', err);
  }
}

async function cleanupExpiredFocus() {
  try {
    const { focusEndsAt } = await chrome.storage.local.get(['focusEndsAt']);
    if (!focusEndsAt || focusEndsAt <= Date.now()) {
      await clearFocusRules();
      return;
    }
    if (chrome.alarms?.create) {
      chrome.alarms.create(FOCUS_ALARM, { when: focusEndsAt });
    }
  } catch (err) {
    logBg('background cleanupExpiredFocus failed', err);
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm?.name === FOCUS_ALARM) clearFocusRules();
});

/* ---------- Save for later context menu ---------- */

function normalizeLaterUrl(raw) {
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

function hostFallback(url) {
  try { return new URL(url).hostname.replace(/^www\./, '') || url; } catch { return url; }
}

function capLaterItems(items) {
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

function syncContextMenu(on) {
  if (!chrome.contextMenus) return;
  try {
    if (on) {
      chrome.contextMenus.create(
        { id: LATER_MENU_ID, title: 'Save to BetterTab', contexts: ['page', 'link'] },
        () => {
          if (chrome.runtime?.lastError) logBg('contextMenus.create', chrome.runtime.lastError.message);
        }
      );
    } else {
      chrome.contextMenus.removeAll(() => {
        if (chrome.runtime?.lastError) logBg('contextMenus.removeAll', chrome.runtime.lastError.message);
      });
    }
  } catch (err) {
    logBg('syncContextMenu failed', err);
  }
}

async function initContextMenuFromStorage() {
  try {
    const { state } = await chrome.storage.local.get(['state']);
    syncContextMenu(!!state?.settings?.saveMenu);
  } catch (err) {
    logBg('initContextMenuFromStorage failed', err);
  }
}

async function saveLaterFromMenu(info, tab) {
  const rawUrl = info?.linkUrl || info?.pageUrl;
  const url = normalizeLaterUrl(rawUrl);
  if (!url) return false;
  const rawTitle = !info?.linkUrl && tab?.title ? tab.title : '';
  const title = String(rawTitle || '').trim().slice(0, MAX_LATER_TITLE_LEN) || hostFallback(url);
  try {
    const res = await chrome.storage.local.get([LATER_KEY]);
    const cur = Array.isArray(res?.[LATER_KEY]) ? res[LATER_KEY] : [];
    const existing = cur.find((it) => normalizeLaterUrl(it.url) === url);
    const filtered = cur.filter((it) => normalizeLaterUrl(it.url) !== url);
    const nextItem = {
      id: existing?.id || ('lt_' + Math.random().toString(36).slice(2, 10)),
      url,
      title: rawTitle ? title : (existing?.title || title),
      savedAt: Date.now(),
      read: false,
    };
    await chrome.storage.local.set({ [LATER_KEY]: capLaterItems([nextItem, ...filtered]) });
    return true;
  } catch (err) {
    logBg('contextMenus save failed', err);
    return false;
  }
}

if (chrome.contextMenus?.onClicked) {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== LATER_MENU_ID) return;
    saveLaterFromMenu(info, tab);
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.state) return;
  const prev = !!changes.state.oldValue?.settings?.saveMenu;
  const next = !!changes.state.newValue?.settings?.saveMenu;
  if (prev !== next) syncContextMenu(next);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'gmail-slot' && sender.id === chrome.runtime.id && !sender.tab?.url?.startsWith('http')) {
    readGmailSlot(Number(msg.u) | 0).then(sendResponse);
    return true;
  }
  if (msg?.type === 'later:menu') {
    syncContextMenu(!!msg.on);
    return;
  }
  if (msg?.type === 'later:save') {
    saveLaterFromMenu(msg.info || {}, msg.tab || {}).then((ok) => sendResponse({ ok }));
    return true;
  }
});

chrome.runtime.onStartup.addListener(() => {
  cleanupExpiredFocus();
  initContextMenuFromStorage();
});

chrome.runtime.onInstalled.addListener(() => {
  cleanupExpiredFocus();
  initContextMenuFromStorage();
});
