// @ts-check
// Recently closed + open tabs panel (optional "sessions" + "tabs" permissions).
// Renders inside a glass popover anchored under #tabsBtn. All user/page strings via textContent.
import { note } from './quiet-errors.js';

const GLOBE_SVG = '<svg class="bm-ico bm-ico-fb" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path fill="none" stroke="currentColor" stroke-width="1.4" d="M3.8 12h16.4M12 3.5c2.6 2.5 2.6 14.5 0 17M12 3.5c-2.6 2.5-2.6 14.5 0 17"/></svg>';
const PIN_SVG = '<svg class="tp-badge-ico" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M16 3l5 5-2 2-2-1-4 4v5l-2 2-3-5-5-3 2-2h5l4-4-1-2z"/></svg>';
const SPEAKER_SVG = '<svg class="tp-badge-ico" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="M11 5L6 9H3v6h3l5 4V5zm4.5 3.5a5 5 0 0 1 0 7m2.8-9.5a8.5 8.5 0 0 1 0 12"/></svg>';

const SAFE_FAVICON_PROTOS = new Set(['http:', 'https:', 'file:', 'ftp:']);

function hostOf(raw) {
  try {
    const u = new URL(String(raw || ''));
    return u.hostname ? u.hostname.replace(/^www\./, '') : u.protocol.replace(':', '');
  } catch {
    return '';
  }
}

function faviconSrc(pageUrl) {
  try {
    const u = new URL(String(pageUrl || ''));
    if (!SAFE_FAVICON_PROTOS.has(u.protocol.toLowerCase())) return '';
  } catch {
    return '';
  }
  if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    const f = new URL(chrome.runtime.getURL('/_favicon/'));
    f.searchParams.set('pageUrl', pageUrl);
    f.searchParams.set('size', '32');
    return f.href;
  }
  return '';
}

function makeIcon(pageUrl) {
  const wrap = document.createElement('span');
  wrap.className = 'bm-ico-wrap';
  const src = faviconSrc(pageUrl);
  if (!src) {
    wrap.innerHTML = GLOBE_SVG;
    return wrap;
  }
  const img = document.createElement('img');
  img.className = 'bm-ico';
  img.alt = '';
  img.loading = 'lazy';
  img.src = src;
  img.addEventListener('error', () => {
    const fb = document.createElement('span');
    fb.className = 'bm-ico-wrap';
    fb.innerHTML = GLOBE_SVG;
    img.replaceWith(fb);
  }, { once: true });
  return img;
}

export function hasTabsPermission() {
  if (typeof chrome === 'undefined' || !chrome.permissions?.contains) return Promise.resolve(false);
  try {
    return Promise.resolve(chrome.permissions.contains({ permissions: ['sessions', 'tabs'] }))
      .catch((e) => { note('permissions.contains(sessions,tabs) failed', e); return false; });
  } catch (e) {
    note('permissions.contains(sessions,tabs) failed', e);
    return Promise.resolve(false);
  }
}

// Must run synchronously inside a user-gesture click handler.
export function requestTabsPermission() {
  if (typeof chrome === 'undefined' || !chrome.permissions?.request) {
    note('chrome.permissions.request unavailable');
    return Promise.resolve(false);
  }
  try {
    return Promise.resolve(chrome.permissions.request({ permissions: ['sessions', 'tabs'] }))
      .catch((e) => { note('permissions.request(sessions,tabs) failed', e); return false; });
  } catch (e) {
    note('permissions.request(sessions,tabs) failed', e);
    return Promise.resolve(false);
  }
}

/**
 * Create the Recently Closed + Open Tabs popover controller.
 * @param {{ button: HTMLElement | null, container: HTMLElement | null }} opts
 */
export function createTabsPanel({ button, container }) {
  let enabled = false;
  let isOpen = false;
  let activeSeg = 'closed'; // 'closed' | 'open'
  let query = '';
  let closedSessions = [];
  let openTabs = [];
  let currentTab = null;
  let refreshTimer = null;

  let searchInput = null;
  let segClosedBtn = null;
  let segOpenBtn = null;
  let listEl = null;

  function buildShell() {
    if (!container || container.childElementCount) return;
    const top = document.createElement('div');
    top.className = 'tp-top';

    searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'bm-search';
    searchInput.placeholder = 'Search tabs…';
    searchInput.setAttribute('aria-label', 'Search tabs');
    searchInput.addEventListener('input', () => {
      query = searchInput.value.trim().toLowerCase();
      renderList();
    });

    const segs = document.createElement('div');
    segs.className = 'tp-segs';
    segs.setAttribute('role', 'tablist');

    segClosedBtn = document.createElement('button');
    segClosedBtn.type = 'button';
    segClosedBtn.className = 'tp-seg';
    segClosedBtn.setAttribute('role', 'tab');
    segClosedBtn.textContent = 'Recently closed';
    segClosedBtn.addEventListener('click', () => { activeSeg = 'closed'; updateSegs(); renderList(); });

    segOpenBtn = document.createElement('button');
    segOpenBtn.type = 'button';
    segOpenBtn.className = 'tp-seg';
    segOpenBtn.setAttribute('role', 'tab');
    segOpenBtn.textContent = 'Open now';
    segOpenBtn.addEventListener('click', () => { activeSeg = 'open'; updateSegs(); renderList(); });

    segs.append(segClosedBtn, segOpenBtn);
    top.append(searchInput, segs);

    listEl = document.createElement('div');
    listEl.className = 'bm-pop-body tp-list';

    container.append(top, listEl);
    updateSegs();
  }

  function updateSegs() {
    segClosedBtn?.setAttribute('aria-selected', String(activeSeg === 'closed'));
    segOpenBtn?.setAttribute('aria-selected', String(activeSeg === 'open'));
  }

  function positionPopover() {
    if (!button || !container) return;
    const r = button.getBoundingClientRect();
    container.style.top = `${Math.round(r.bottom + 8)}px`;
    container.style.right = `${Math.max(8, Math.round(innerWidth - r.right))}px`;
    container.style.left = 'auto';
    container.style.maxHeight = `${Math.max(220, innerHeight - r.bottom - 24)}px`;
  }

  const matchesQuery = (title, url) => {
    if (!query) return true;
    const hay = `${title || ''} ${hostOf(url)}`.toLowerCase();
    return hay.includes(query);
  };

  function makeTabRow({ title, url, pinned = false, audible = false, onActivate, onClose = null }) {
    const rowWrap = document.createElement('div');
    rowWrap.className = 'tp-row-wrap';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bm-row tp-item';
    btn.append(makeIcon(url));

    const text = document.createElement('span');
    text.className = 'tp-text';
    const t = document.createElement('span');
    t.className = 'tp-title';
    t.textContent = title || hostOf(url) || 'Untitled';
    const h = document.createElement('span');
    h.className = 'tp-host';
    h.textContent = hostOf(url);
    text.append(t, h);
    btn.append(text);

    if (pinned) {
      const p = document.createElement('span');
      p.className = 'tp-glyph';
      p.title = 'Pinned';
      p.innerHTML = PIN_SVG;
      btn.append(p);
    }
    if (audible) {
      const a = document.createElement('span');
      a.className = 'tp-glyph';
      a.title = 'Playing audio';
      a.innerHTML = SPEAKER_SVG;
      btn.append(a);
    }

    btn.addEventListener('click', onActivate);
    rowWrap.append(btn);

    if (onClose) {
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'tp-close';
      rm.textContent = '×';
      rm.setAttribute('aria-label', `Close ${title || 'tab'}`);
      rm.addEventListener('click', (e) => {
        e.stopPropagation();
        onClose(rowWrap);
      });
      rowWrap.append(rm);
    }
    return rowWrap;
  }

  function renderClosed() {
    if (!listEl) return;
    let count = 0;

    for (const entry of closedSessions) {
      if (entry.tab) {
        const tab = entry.tab;
        if (!matchesQuery(tab.title, tab.url)) continue;
        count++;
        listEl.append(makeTabRow({
          title: tab.title,
          url: tab.url,
          onActivate: async () => {
            try {
              if (tab.sessionId) await chrome.sessions.restore(tab.sessionId);
            } catch (err) {
              note('sessions.restore(tab) failed', err);
            }
            close();
          },
        }));
      } else if (entry.window) {
        const win = entry.window;
        const tabs = (win.tabs || []).filter((t) => matchesQuery(t.title, t.url));
        if (query && !tabs.length) continue;
        count++;

        const det = document.createElement('details');
        det.className = 'tp-win-det';
        if (query) det.open = true;

        const sum = document.createElement('summary');
        sum.className = 'bm-row tp-item tp-win-sum';
        const label = document.createElement('span');
        label.className = 'tp-win-label';
        const total = win.tabs?.length || 0;
        label.textContent = `${total} ${total === 1 ? 'tab' : 'tabs'}`;
        const restoreBtn = document.createElement('button');
        restoreBtn.type = 'button';
        restoreBtn.className = 'tp-win-restore';
        restoreBtn.textContent = 'Restore';
        restoreBtn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          try {
            if (win.sessionId) await chrome.sessions.restore(win.sessionId);
          } catch (err) {
            note('sessions.restore(window) failed', err);
          }
          close();
        });
        sum.append(label, restoreBtn);
        det.append(sum);

        for (const t of tabs) {
          det.append(makeTabRow({
            title: t.title,
            url: t.url,
            onActivate: async () => {
              try {
                if (t.sessionId) await chrome.sessions.restore(t.sessionId);
                else if (win.sessionId) await chrome.sessions.restore(win.sessionId);
              } catch (err) {
                note('sessions.restore(window tab) failed', err);
              }
              close();
            },
          }));
        }
        listEl.append(det);
      }
    }

    if (!count) {
      const empty = document.createElement('div');
      empty.className = 'tp-empty';
      empty.textContent = query ? 'No matching closed tabs' : 'No recently closed tabs';
      listEl.append(empty);
    }
  }

  function renderOpen() {
    if (!listEl) return;
    const ownOrigin = typeof chrome !== 'undefined' && chrome.runtime?.id
      ? `chrome-extension://${chrome.runtime.id}/newtab.html`
      : '';
    const groups = new Map();
    const curWinId = currentTab?.windowId;

    for (const tab of openTabs) {
      if (currentTab && tab.id === currentTab.id) continue;
      if (ownOrigin && String(tab.url || '').startsWith(ownOrigin)) continue;
      if (!matchesQuery(tab.title, tab.url)) continue;
      if (!groups.has(tab.windowId)) groups.set(tab.windowId, []);
      groups.get(tab.windowId).push(tab);
    }

    if (!groups.size) {
      const empty = document.createElement('div');
      empty.className = 'tp-empty';
      empty.textContent = query ? 'No matching open tabs' : 'No other open tabs';
      listEl.append(empty);
      return;
    }

    const winIds = [...groups.keys()].sort((a, b) => (a === curWinId ? -1 : b === curWinId ? 1 : a - b));
    let otherNum = 2;
    for (const winId of winIds) {
      const head = document.createElement('div');
      head.className = 'tp-group-head';
      head.textContent = winId === curWinId ? 'This window' : `Window ${otherNum++}`;
      listEl.append(head);

      for (const tab of groups.get(winId)) {
        listEl.append(makeTabRow({
          title: tab.title,
          url: tab.url,
          pinned: !!tab.pinned,
          audible: !!tab.audible,
          onActivate: async () => {
            try {
              await chrome.tabs.update(tab.id, { active: true });
              await chrome.windows.update(tab.windowId, { focused: true });
            } catch (err) {
              note('activate tab failed', err);
            }
            close();
          },
          onClose: async (rowEl) => {
            try {
              await chrome.tabs.remove(tab.id);
              openTabs = openTabs.filter((t) => t.id !== tab.id);
              rowEl.remove();
            } catch (err) {
              note('tabs.remove failed', err);
            }
          },
        }));
      }
    }
  }

  function renderList() {
    if (!listEl) return;
    listEl.innerHTML = '';
    if (activeSeg === 'closed') renderClosed();
    else renderOpen();
  }

  async function refresh() {
    if (!enabled || !isOpen) return;
    buildShell();
    try {
      const [closed, tabs, cur] = await Promise.all([
        chrome.sessions?.getRecentlyClosed ? chrome.sessions.getRecentlyClosed({ maxResults: 15 }) : [],
        chrome.tabs?.query ? chrome.tabs.query({}) : [],
        chrome.tabs?.getCurrent ? chrome.tabs.getCurrent() : null,
      ]);
      closedSessions = Array.isArray(closed) ? closed : [];
      openTabs = Array.isArray(tabs) ? tabs : [];
      currentTab = cur || null;
      renderList();
    } catch (err) {
      note('tabs-panel refresh failed', err);
    }
  }

  function scheduleRefresh() {
    if (!isOpen) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => refresh(), 150);
  }

  const onTabCreated = () => scheduleRefresh();
  const onTabRemoved = () => scheduleRefresh();
  const onTabMoved = () => scheduleRefresh();
  const onSessionChanged = () => scheduleRefresh();
  const onTabUpdated = (_tabId, info) => {
    if (info && (info.title !== undefined || info.url !== undefined || info.status === 'complete')) {
      scheduleRefresh();
    }
  };

  function onDocPointerDown(e) {
    if (!isOpen) return;
    if (container?.contains(e.target) || button?.contains(e.target)) return;
    close();
  }

  function onDocKeyDown(e) {
    if (!isOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      button?.focus();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!container?.contains(document.activeElement)) return;
      const items = [...container.querySelectorAll('.tp-item')];
      if (!items.length) return;
      e.preventDefault();
      const idx = items.indexOf(/** @type {HTMLElement} */ (document.activeElement));
      const next = e.key === 'ArrowDown'
        ? (idx < 0 ? 0 : (idx + 1) % items.length)
        : (idx <= 0 ? items.length - 1 : idx - 1);
      /** @type {HTMLElement} */ (items[next]).focus();
    }
  }

  function attachListeners() {
    if (typeof chrome !== 'undefined') {
      chrome.tabs?.onCreated?.addListener(onTabCreated);
      chrome.tabs?.onRemoved?.addListener(onTabRemoved);
      chrome.tabs?.onUpdated?.addListener(onTabUpdated);
      chrome.tabs?.onMoved?.addListener(onTabMoved);
      chrome.sessions?.onChanged?.addListener(onSessionChanged);
    }
    document.addEventListener('pointerdown', onDocPointerDown);
    document.addEventListener('keydown', onDocKeyDown);
  }

  function detachListeners() {
    clearTimeout(refreshTimer);
    refreshTimer = null;
    if (typeof chrome !== 'undefined') {
      chrome.tabs?.onCreated?.removeListener(onTabCreated);
      chrome.tabs?.onRemoved?.removeListener(onTabRemoved);
      chrome.tabs?.onUpdated?.removeListener(onTabUpdated);
      chrome.tabs?.onMoved?.removeListener(onTabMoved);
      chrome.sessions?.onChanged?.removeListener(onSessionChanged);
    }
    document.removeEventListener('pointerdown', onDocPointerDown);
    document.removeEventListener('keydown', onDocKeyDown);
  }

  async function open() {
    if (!enabled || isOpen || !container || !button) return;
    buildShell();
    isOpen = true;
    container.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    button.setAttribute('aria-pressed', 'true');
    positionPopover();
    attachListeners();
    await refresh();
    searchInput?.focus({ preventScroll: true });
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    if (container) container.hidden = true;
    button?.setAttribute('aria-expanded', 'false');
    button?.setAttribute('aria-pressed', 'false');
    detachListeners();
  }

  async function sync(on) {
    let active = !!on;
    if (active) active = await hasTabsPermission();
    enabled = active;
    if (button) button.hidden = !enabled;
    document.body.classList.toggle('has-tabs', enabled);
    if (!enabled) close();
    return enabled;
  }

  button?.addEventListener('click', () => {
    if (isOpen) close();
    else open();
  });

  addEventListener('resize', () => { if (isOpen) positionPopover(); });

  return { sync, open, close, refresh };
}
