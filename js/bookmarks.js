// Slim bookmarks strip inside BetterTab (optional "bookmarks" permission).
// Replaces Chrome's built-in bookmarks bar without touching browser chrome:
//   - Shows Bookmarks bar items as pills with 16px favicons and folder popovers.
//   - "All" button opens a searchable tree panel (including Other bookmarks).
//   - Real <a href> links for http/https/ftp/file; chrome:// opens via chrome.tabs.
import { note } from './quiet-errors.js';
import { classifyUrl, fallbackTitle } from './url-safety.js';

const MAX_SEARCH = 50;
const MIN_WIDTH = 900;

const FOLDER_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M3.5 6.5a2 2 0 0 1 2-2h4.2l1.8 2H18.5a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>';
const CHEVRON_SVG = '<svg class="bm-chev" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M9 6l6 6-6 6"/></svg>';
const GLOBE_SVG = '<svg class="bm-ico bm-ico-fb" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path fill="none" stroke="currentColor" stroke-width="1.4" d="M3.8 12h16.4M12 3.5c2.6 2.5 2.6 14.5 0 17M12 3.5c-2.6 2.5-2.6 14.5 0 17"/></svg>';
const ALL_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M4 7h16M4 12h16M4 17h10"/></svg>';

function faviconUrl(pageUrl) {
  if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    const u = new URL(chrome.runtime.getURL('/_favicon/'));
    u.searchParams.set('pageUrl', pageUrl);
    u.searchParams.set('size', '32');
    return u.href;
  }
  return '';
}

function makeIcon(href) {
  const src = faviconUrl(href);
  if (!src) {
    const span = document.createElement('span');
    span.className = 'bm-ico-wrap';
    span.innerHTML = GLOBE_SVG;
    return span;
  }
  const img = document.createElement('img');
  img.className = 'bm-ico';
  img.width = 16;
  img.height = 16;
  img.alt = '';
  img.decoding = 'async';
  img.src = src;
  img.addEventListener('error', () => {
    const span = document.createElement('span');
    span.className = 'bm-ico-wrap';
    span.innerHTML = GLOBE_SVG;
    img.replaceWith(span);
  }, { once: true });
  return img;
}

function openChromeUrl(url, inNewTab) {
  if (typeof chrome === 'undefined' || !chrome.tabs) return;
  try {
    if (inNewTab && chrome.tabs.create) chrome.tabs.create({ url }).catch((e) => note('tabs.create failed', e));
    else if (chrome.tabs.update) chrome.tabs.update({ url }).catch((e) => note('tabs.update failed', e));
  } catch (e) {
    note('open chrome URL failed', e);
  }
}

function hasPermission() {
  if (typeof chrome === 'undefined' || !chrome.permissions?.contains) return Promise.resolve(false);
  try {
    return Promise.resolve(chrome.permissions.contains({ permissions: ['bookmarks'] }))
      .catch((e) => { note('permissions.contains failed', e); return false; });
  } catch (e) {
    note('permissions.contains failed', e);
    return Promise.resolve(false);
  }
}

function findNode(nodes, id) {
  for (const n of nodes || []) {
    if (n.id === id) return n;
    if (n.children) {
      const hit = findNode(n.children, id);
      if (hit) return hit;
    }
  }
  return null;
}

export function createBookmarks({ strip, newTab = false, showOther = true, onPermissionRevoked }) {
  const shouldNewTab = () => (typeof newTab === 'function' ? !!newTab() : !!newTab);
  const shouldShowOther = () => (typeof showOther === 'function' ? !!showOther() : !!showOther);

  strip.innerHTML = '';
  strip.setAttribute('role', 'navigation');
  strip.setAttribute('aria-label', 'Bookmarks');

  const scrollEl = document.createElement('div');
  scrollEl.className = 'bm-scroll';
  scrollEl.setAttribute('role', 'list');

  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = 'bm-all';
  allBtn.setAttribute('aria-haspopup', 'dialog');
  allBtn.setAttribute('aria-expanded', 'false');
  allBtn.title = 'All bookmarks';
  allBtn.innerHTML = `${ALL_SVG}<span>All</span>`; // safe-html (static SVG constant)
  strip.append(scrollEl, allBtn);

  let wanted = false;
  let permitted = false;
  let tree = [];
  let listenersAttached = false;
  let refreshTimer = null;
  let popover = null;
  let popAnchor = null;
  let popKind = null; // { type: 'folder', id } | { type: 'all', query }
  let searchSeq = 0;

  const narrowMQ = typeof window.matchMedia === 'function'
    ? window.matchMedia(`(max-width: ${MIN_WIDTH - 1}px)`)
    : { matches: false, addEventListener: null };

  function applyVisibility() {
    const show = wanted && permitted && !narrowMQ.matches;
    strip.hidden = !show;
    document.body.classList.toggle('has-bm', show);
    if (!show) closePopover();
    else requestAnimationFrame(updateOverflow);
  }

  function updateOverflow() {
    const max = scrollEl.scrollWidth - scrollEl.clientWidth;
    strip.classList.toggle('overflow-l', scrollEl.scrollLeft > 4);
    strip.classList.toggle('overflow-r', max > 4 && scrollEl.scrollLeft < max - 4);
  }

  scrollEl.addEventListener('scroll', updateOverflow, { passive: true });
  scrollEl.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && scrollEl.scrollWidth > scrollEl.clientWidth) {
      e.preventDefault();
      scrollEl.scrollBy({ left: e.deltaY, behavior: 'auto' });
    }
  }, { passive: false });

  if (typeof ResizeObserver === 'function') {
    let ovRaf = 0;
    new ResizeObserver(() => {
      cancelAnimationFrame(ovRaf);
      ovRaf = requestAnimationFrame(updateOverflow);
    }).observe(strip);
  }
  narrowMQ.addEventListener?.('change', () => applyVisibility());

  function makeLink(node, cls, { onActivate, showHost = false } = {}) {
    const info = classifyUrl(node.url);
    if (!info) return null;
    const label = (node.title || '').trim() || fallbackTitle(info.href);
    const tip = (node.title || '').trim() ? `${node.title}\n${info.href}` : info.href;

    const el = document.createElement(info.kind === 'web' ? 'a' : 'button');
    el.className = cls;
    el.title = tip;
    if (info.kind === 'web') {
      el.href = info.href;
      if (shouldNewTab()) {
        el.target = '_blank';
        el.rel = 'noopener';
      }
      el.addEventListener('click', (e) => {
        if (!e.ctrlKey && !e.metaKey && !e.shiftKey) onActivate?.();
      });
    } else {
      el.type = 'button';
      el.addEventListener('click', (e) => {
        e.preventDefault();
        const inNew = e.ctrlKey || e.metaKey || e.shiftKey || shouldNewTab();
        openChromeUrl(info.href, inNew);
        onActivate?.();
      });
      el.addEventListener('auxclick', (e) => {
        if (e.button === 1) {
          e.preventDefault();
          openChromeUrl(info.href, true);
        }
      });
    }

    el.append(makeIcon(info.href));
    const span = document.createElement('span');
    span.className = cls.includes('bm-pill') ? 'bm-pill-label' : 'bm-row-label';
    span.textContent = label;
    el.append(span);

    if (showHost) {
      const host = document.createElement('span');
      host.className = 'bm-row-host';
      host.textContent = fallbackTitle(info.href);
      el.append(host);
    }
    return el;
  }

  function buildTreeList(nodes, { openRoot = false } = {}) {
    const frag = document.createDocumentFragment();
    let count = 0;
    for (const n of nodes || []) {
      if (n.url) {
        const link = makeLink(n, 'bm-row', { onActivate: () => closePopover() });
        if (link) { frag.append(link); count++; }
      } else if (Array.isArray(n.children)) {
        const det = document.createElement('details');
        det.className = 'bm-sub';
        if (openRoot) det.open = true;
        const sum = document.createElement('summary');
        sum.className = 'bm-row bm-sub-head';
        sum.innerHTML = `${FOLDER_SVG}<span class="bm-row-label"></span>${CHEVRON_SVG}`; // safe-html (static SVG constants)
        sum.querySelector('.bm-row-label').textContent = (n.title || '').trim() || 'Folder';
        const body = document.createElement('div');
        body.className = 'bm-sub-body';
        const inner = buildTreeList(n.children);
        if (inner.count) body.append(inner.frag);
        else {
          const empty = document.createElement('div');
          empty.className = 'bm-empty';
          empty.textContent = 'Empty folder';
          body.append(empty);
        }
        det.append(sum, body);
        frag.append(det);
        count++;
      }
    }
    return { frag, count };
  }

  function closePopover({ restoreFocus = false } = {}) {
    if (!popover) return;
    const anchor = popAnchor;
    popover.remove();
    popover = null;
    popAnchor = null;
    popKind = null;
    strip.classList.remove('open');
    if (anchor) anchor.setAttribute('aria-expanded', 'false');
    if (restoreFocus && anchor?.isConnected) anchor.focus();
  }

  function positionPopover(el, anchor, alignRight = false) {
    const r = anchor.getBoundingClientRect();
    const w = el.offsetWidth;
    const left = alignRight
      ? Math.max(8, Math.min(r.right - w, innerWidth - w - 8))
      : Math.max(8, Math.min(r.left, innerWidth - w - 8));
    const top = Math.min(r.bottom + 8, innerHeight - 160);
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    el.style.maxHeight = Math.max(160, innerHeight - top - 16) + 'px';
  }

  function openFolderPopover(folderNode, anchor) {
    if (popAnchor === anchor && popover) { closePopover(); return; }
    closePopover();

    const pop = document.createElement('div');
    pop.className = 'bm-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', folderNode.title || 'Bookmarks folder');

    const head = document.createElement('div');
    head.className = 'bm-pop-head';
    head.textContent = (folderNode.title || '').trim() || 'Folder';

    const body = document.createElement('div');
    body.className = 'bm-pop-body';
    const built = buildTreeList(folderNode.children || []);
    if (built.count) body.append(built.frag);
    else {
      const empty = document.createElement('div');
      empty.className = 'bm-empty';
      empty.textContent = 'Empty folder';
      body.append(empty);
    }

    pop.append(head, body);
    document.body.append(pop);
    popover = pop;
    popAnchor = anchor;
    popKind = { type: 'folder', id: folderNode.id };
    strip.classList.add('open');
    anchor.setAttribute('aria-expanded', 'true');
    positionPopover(pop, anchor, false);
    pop.querySelector('.bm-row')?.focus();
  }

  function renderAllBody(body, query) {
    const q = (query || '').trim();
    if (!q) {
      body.innerHTML = '';
      const roots = tree[0]?.children || [];
      const bar = roots.find((n) => n.id === '1') || roots[0];
      const list = shouldShowOther()
        ? roots.filter((n) => n === bar || (n.children && n.children.length))
        : (bar ? [bar] : []);
      for (const root of list) {
        const built = buildTreeList([root], { openRoot: root === bar });
        body.append(built.frag);
      }
      if (!body.childElementCount) {
        const empty = document.createElement('div');
        empty.className = 'bm-empty';
        empty.textContent = 'No bookmarks yet';
        body.append(empty);
      }
      return;
    }

    const seq = ++searchSeq;
    if (typeof chrome === 'undefined' || !chrome.bookmarks?.search) return;
    chrome.bookmarks.search(q).then((hits) => {
      if (seq !== searchSeq || !popover) return;
      body.innerHTML = '';
      const items = [];
      for (const h of hits || []) {
        if (!h.url) continue;
        const link = makeLink(h, 'bm-row', { onActivate: () => closePopover(), showHost: true });
        if (link) items.push(link);
        if (items.length >= MAX_SEARCH) break;
      }
      if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'bm-empty';
        empty.textContent = 'No matching bookmarks';
        body.append(empty);
      } else {
        body.append(...items);
      }
    }).catch((e) => note('bookmarks.search failed', e));
  }

  function openAllPanel(preserveQuery = '') {
    if (popAnchor === allBtn && popover && !preserveQuery) { closePopover(); return; }
    closePopover();

    const pop = document.createElement('div');
    pop.className = 'bm-popover bm-all-panel';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'All bookmarks');

    const top = document.createElement('div');
    top.className = 'bm-all-top';
    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'bm-search';
    input.placeholder = 'Search bookmarks…';
    input.setAttribute('aria-label', 'Search bookmarks');
    input.value = preserveQuery;
    top.append(input);

    const body = document.createElement('div');
    body.className = 'bm-pop-body';

    let t = null;
    input.addEventListener('input', () => {
      if (popKind?.type === 'all') popKind.query = input.value;
      clearTimeout(t);
      t = setTimeout(() => renderAllBody(body, input.value), 120);
    });

    pop.append(top, body);
    document.body.append(pop);
    popover = pop;
    popAnchor = allBtn;
    popKind = { type: 'all', query: preserveQuery };
    strip.classList.add('open');
    allBtn.setAttribute('aria-expanded', 'true');
    renderAllBody(body, preserveQuery);
    positionPopover(pop, allBtn, true);
    input.focus();
  }

  allBtn.addEventListener('click', () => openAllPanel());

  function renderStrip() {
    scrollEl.innerHTML = '';
    const roots = tree[0]?.children || [];
    const bar = roots.find((n) => n.id === '1') || roots[0];
    const items = bar?.children || [];

    for (const node of items) {
      if (node.url) {
        const link = makeLink(node, 'bm-pill');
        if (link) {
          link.setAttribute('role', 'listitem');
          scrollEl.append(link);
        }
      } else if (Array.isArray(node.children)) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bm-pill bm-folder';
        btn.dataset.id = node.id;
        btn.setAttribute('role', 'listitem');
        btn.setAttribute('aria-haspopup', 'dialog');
        btn.setAttribute('aria-expanded', String(popKind?.type === 'folder' && popKind.id === node.id));
        const title = (node.title || '').trim() || 'Folder';
        btn.title = title;
        btn.innerHTML = `${FOLDER_SVG}<span class="bm-pill-label"></span>`; // safe-html (static SVG constant)
        btn.querySelector('.bm-pill-label').textContent = title;
        btn.addEventListener('click', () => openFolderPopover(node, btn));
        scrollEl.append(btn);
      }
    }

    if (!scrollEl.childElementCount) {
      const empty = document.createElement('span');
      empty.className = 'bm-bar-empty';
      empty.textContent = 'Bookmarks bar is empty';
      scrollEl.append(empty);
    }

    // Re-sync an open popover if bookmarks changed underneath it.
    if (popover && popKind) {
      if (popKind.type === 'all') {
        const body = popover.querySelector('.bm-pop-body');
        if (body) renderAllBody(body, popKind.query);
      } else if (popKind.type === 'folder') {
        const updated = findNode(tree, popKind.id);
        const anchor = [...scrollEl.querySelectorAll('.bm-folder')].find((b) => b.dataset.id === popKind.id);
        if (updated && anchor) {
          const body = popover.querySelector('.bm-pop-body');
          if (body) {
            body.innerHTML = '';
            const built = buildTreeList(updated.children || []);
            if (built.count) body.append(built.frag);
            else {
              const empty = document.createElement('div');
              empty.className = 'bm-empty';
              empty.textContent = 'Empty folder';
              body.append(empty);
            }
          }
          popAnchor = anchor;
          anchor.setAttribute('aria-expanded', 'true');
        } else {
          closePopover();
        }
      }
    }

    requestAnimationFrame(updateOverflow);
  }

  // Keyboard navigation between strip pills + All button, and inside open popovers.
  strip.addEventListener('keydown', (e) => {
    const pills = [...scrollEl.querySelectorAll('.bm-pill'), allBtn];
    const i = pills.indexOf(document.activeElement);
    if (i < 0) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = pills[(i + 1) % pills.length];
      next.focus();
      next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = pills[(i - 1 + pills.length) % pills.length];
      prev.focus();
      prev.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else if (e.key === 'Home') {
      e.preventDefault();
      pills[0]?.focus();
      pills[0]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else if (e.key === 'End') {
      e.preventDefault();
      pills[pills.length - 1]?.focus();
      pills[pills.length - 1]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else if (e.key === 'ArrowDown' && (document.activeElement.classList.contains('bm-folder') || document.activeElement === allBtn)) {
      e.preventDefault();
      document.activeElement.click();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (!popover) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closePopover({ restoreFocus: true });
      return;
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && popover.contains(document.activeElement)) {
      const rows = [...popover.querySelectorAll('.bm-search, .bm-row')].filter((el) => el.offsetParent !== null);
      const i = rows.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      const next = rows[(i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length];
      next?.focus();
    }
  });

  document.addEventListener('pointerdown', (e) => {
    if (!popover) return;
    if (popover.contains(e.target) || popAnchor?.contains(e.target)) return;
    closePopover();
  });

  if (typeof chrome !== 'undefined' && chrome.permissions?.onRemoved) {
    chrome.permissions.onRemoved.addListener((removed) => {
      if (!removed?.permissions?.includes('bookmarks')) return;
      permitted = false;
      wanted = false;
      clearTimeout(refreshTimer);
      applyVisibility();
      onPermissionRevoked?.();
    });
  }

  function scheduleRefresh() {
    if (!wanted || !permitted) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => { refresh(); }, 150);
  }

  function attachListeners() {
    if (listenersAttached || typeof chrome === 'undefined' || !chrome.bookmarks) return;
    listenersAttached = true;
    const events = ['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onChildrenReordered', 'onImportEnded'];
    for (const ev of events) chrome.bookmarks[ev]?.addListener(scheduleRefresh);
  }

  async function refresh() {
    if (!wanted) return;
    permitted = await hasPermission();
    if (!permitted || typeof chrome === 'undefined' || !chrome.bookmarks?.getTree) {
      applyVisibility();
      return;
    }
    attachListeners();
    try {
      tree = await chrome.bookmarks.getTree();
      renderStrip();
    } catch (e) {
      note('bookmarks.getTree failed', e);
    }
    applyVisibility();
  }

  // Must invoke chrome.permissions.request synchronously in the caller's user-gesture turn.
  function enable() {
    if (typeof chrome === 'undefined' || !chrome.permissions?.request) {
      note('chrome.permissions.request unavailable');
      return Promise.resolve(false);
    }
    try {
      return Promise.resolve(chrome.permissions.request({ permissions: ['bookmarks'] }))
        .then((granted) => {
          permitted = !!granted;
          if (permitted) attachListeners();
          return permitted;
        }, (e) => {
          note('bookmarks permission request failed', e);
          return false;
        });
    } catch (e) {
      note('bookmarks permission request failed', e);
      return Promise.resolve(false);
    }
  }

  async function sync(on) {
    wanted = !!on;
    if (!wanted) {
      applyVisibility();
      return false;
    }
    permitted = await hasPermission();
    if (!permitted) {
      applyVisibility();
      return false;
    }
    await refresh();
    return true;
  }

  return { enable, sync, refresh };
}
