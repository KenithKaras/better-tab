// Extra widgets (opt-in via Settings → Widgets → More widgets):
//   countdown, habits, rss, market (stocks/crypto), nowplaying
import { note } from './quiet-errors.js';
import { LATER_KEY, normalizeLaterUrl, loadLaterItems, addLaterItem, toggleLaterRead, removeLaterItem } from './later.js';

const uid = () => Math.random().toString(36).slice(2, 10);
const todayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const ICONS = {
  countdown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10M7 20h10M8 4c0 4 4 5.5 4 8s-4 4-4 8M16 4c0 4-4 5.5-4 8s4 4 4 8"/></svg>',
  habits: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="14" rx="3"/><path d="M8.5 12l2.3 2.3 4.7-4.8"/></svg>',
  rss: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M5 11a8 8 0 0 1 8 8M5 5a14 14 0 0 1 14 14"/><circle cx="6.2" cy="17.8" r="1.3" fill="currentColor" stroke="none"/></svg>',
  market: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17l5.5-5.5 4 3.5L20 7.5"/><path d="M15 7.5h5v5"/></svg>',
  nowplaying: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M6 15V9M10 18V6M14 16V8M18 13v-2"/></svg>',
  saved: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1z"/></svg>',
};

const REFRESH_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M20 11a8 8 0 0 0-14.6-4.5M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5M20 20v-4h-4"/></svg>';

function safeWebUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}

/* ---------------- 1. Countdown ---------------- */
function parseDateInput(s) {
  const m = String(s || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return Number.isNaN(d.getTime()) ? null : d;
}

const countdown = {
  extraPack: true,
  name: 'Countdown',
  description: 'Days left until a date or milestone.',
  icon: ICONS.countdown,
  size: '2x2',
  sizes: ['2x2', '4x2'],
  create: () => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return { title: 'Milestone', date: todayKey(d) };
  },
  mount(body, w, api) {
    const d = w.data;
    const draw = () => {
      body.innerHTML = '';
      const wrap = document.createElement('div');
      wrap.className = 'xw-cd';

      const target = parseDateInput(d.date);
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

      const num = document.createElement('div');
      num.className = 'xw-cd-num';
      const unit = document.createElement('div');
      unit.className = 'xw-cd-unit';
      const title = document.createElement('div');
      title.className = 'xw-cd-title';
      title.textContent = d.title || 'Countdown';
      const sub = document.createElement('div');
      sub.className = 'xw-cd-sub';

      if (!target) {
        num.textContent = '—';
        unit.textContent = 'Set a date';
        sub.textContent = 'Right-click → Settings';
      } else {
        const diff = Math.round((target - today) / 86400000);
        if (diff === 0) {
          num.textContent = 'Today';
          unit.textContent = 'is the day';
        } else if (diff > 0) {
          num.textContent = String(diff);
          unit.textContent = diff === 1 ? 'day left' : 'days left';
        } else {
          num.textContent = String(Math.abs(diff));
          unit.textContent = Math.abs(diff) === 1 ? 'day ago' : 'days ago';
        }
        sub.textContent = target.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      }
      wrap.append(num, unit, title, sub);
      body.append(wrap);
    };
    draw();
    const timer = setInterval(() => {
      if (!body.isConnected) return clearInterval(timer);
      draw();
    }, 60 * 1000);
  },
  settings: (w) => [
    { label: 'Title', text: true, max: 32, placeholder: 'Milestone', get: () => w.data.title || '', set: (v) => { w.data.title = v || 'Milestone'; } },
    { label: 'Target date', text: true, max: 10, placeholder: 'YYYY-MM-DD', hint: 'Format: YYYY-MM-DD', get: () => w.data.date || '', set: (v) => { w.data.date = v; } },
  ],
};

/* ---------------- 2. Habit tracker ---------------- */
function streakFor(daysMap, today) {
  let s = 0;
  const cur = new Date(today);
  for (let i = 0; i < 365; i++) {
    const k = todayKey(cur);
    if (daysMap?.[k]) s++;
    else if (i > 0) break;
    cur.setDate(cur.getDate() - 1);
  }
  return s;
}

const habits = {
  extraPack: true,
  name: 'Habit tracker',
  description: 'Daily habits with a 7-day streak view.',
  icon: ICONS.habits,
  size: '2x2',
  sizes: ['2x2', '2x4', '4x2', '4x4'],
  create: () => ({
    items: [
      { id: uid(), name: 'Read 20 min', days: {} },
      { id: uid(), name: 'Exercise', days: {} },
    ],
  }),
  mount(body, w, api) {
    const d = w.data;
    d.items = d.items || [];

    const draw = () => {
      body.innerHTML = '';
      const wrap = document.createElement('div');
      wrap.className = 'xw-hb';

      const list = document.createElement('div');
      list.className = 'xw-hb-list';

      const now = new Date();
      const tKey = todayKey(now);
      const last7 = Array.from({ length: 7 }, (_, i) => {
        const dt = new Date(now);
        dt.setDate(now.getDate() - (6 - i));
        return todayKey(dt);
      });

      for (const h of d.items) {
        h.days = h.days || {};
        const row = document.createElement('div');
        row.className = 'xw-hb-row' + (h.days[tKey] ? ' done' : '');

        const chk = document.createElement('button');
        chk.type = 'button';
        chk.className = 'xw-hb-chk';
        chk.setAttribute('aria-pressed', String(!!h.days[tKey]));
        chk.setAttribute('aria-label', `Mark ${h.name} for today`);
        chk.textContent = h.days[tKey] ? '✓' : '';
        chk.addEventListener('click', () => {
          if (h.days[tKey]) delete h.days[tKey];
          else h.days[tKey] = true;
          api.save();
          draw();
        });

        const name = document.createElement('span');
        name.className = 'xw-hb-name';
        name.textContent = h.name;

        const dots = document.createElement('div');
        dots.className = 'xw-hb-dots';
        const st = streakFor(h.days, now);
        dots.title = `${st}-day streak`;
        for (const k of last7) {
          const dot = document.createElement('i');
          if (h.days[k]) dot.className = 'on';
          dots.append(dot);
        }

        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'xw-hb-del';
        del.setAttribute('aria-label', `Remove ${h.name}`);
        del.textContent = '×';
        del.addEventListener('click', () => {
          d.items = d.items.filter((x) => x !== h);
          api.save();
          draw();
        });

        row.append(chk, name, dots, del);
        list.append(row);
      }

      const form = document.createElement('form');
      form.className = 'xw-hb-add';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.maxLength = 32;
      inp.placeholder = d.items.length >= 12 ? 'Max 12 habits' : 'Add a habit…';
      inp.disabled = d.items.length >= 12;
      inp.setAttribute('aria-label', 'Add a habit');
      form.append(inp);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = inp.value.trim();
        if (!v || d.items.length >= 12) return;
        d.items.push({ id: uid(), name: v, days: {} });
        api.save();
        draw();
      });

      wrap.append(list, form);
      body.append(wrap);
    };
    draw();
  },
};

/* ---------------- 3. RSS Reader ---------------- */
const rssCache = new Map();
const RSS_TTL = 10 * 60 * 1000;

async function fetchRss(url, force = false) {
  const hit = rssCache.get(url);
  if (hit && !force && Date.now() - hit.at < RSS_TTL) return hit;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch(url, { credentials: 'omit', cache: 'no-store', signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const doc = new DOMParser().parseFromString(await res.text(), 'text/xml');
    if (doc.querySelector('parsererror')) throw new Error('Not a valid RSS or Atom feed');
    const feedTitle = doc.querySelector('channel > title, feed > title')?.textContent?.trim() || '';
    const nodes = [...doc.querySelectorAll('item, entry')];
    const items = nodes.map((n) => {
      const title = n.querySelector('title')?.textContent?.trim() || 'Untitled';
      const atomLink = n.querySelector('link[href]')?.getAttribute('href');
      const rssLink = n.querySelector('link')?.textContent?.trim();
      const link = safeWebUrl(atomLink || rssLink || '');
      return link ? { title, link } : null;
    }).filter(Boolean);
    const out = { at: Date.now(), feedTitle, items };
    rssCache.set(url, out);
    return out;
  } finally {
    clearTimeout(t);
  }
}

const rss = {
  extraPack: true,
  name: 'RSS',
  description: 'Headlines from any RSS or Atom feed.',
  icon: ICONS.rss,
  size: '4x2',
  sizes: ['2x2', '2x4', '4x2', '4x4'],
  create: () => ({ url: '', count: 6 }),
  mount(body, w, api) {
    const d = w.data;
    const renderSetup = (msg = '') => {
      body.innerHTML = '';
      const box = document.createElement('form');
      box.className = 'xw-rss-setup';
      const p = document.createElement('p');
      p.textContent = msg || 'Paste an RSS or Atom feed link:';
      const row = document.createElement('div');
      row.className = 'xw-rss-form';
      const inp = document.createElement('input');
      inp.type = 'url';
      inp.placeholder = 'https://hnrss.org/frontpage';
      inp.value = d.url || '';
      inp.setAttribute('aria-label', 'Feed URL');
      const btn = document.createElement('button');
      btn.type = 'submit';
      btn.textContent = 'Load';
      row.append(inp, btn);
      box.append(p, row);
      box.addEventListener('submit', (e) => {
        e.preventDefault();
        const u = safeWebUrl(inp.value);
        if (!u) { p.textContent = 'Enter a valid https:// or http:// feed URL.'; return; }
        d.url = u;
        api.save();
        load(true);
      });
      body.append(box);
    };

    const load = async (force = false) => {
      const u = safeWebUrl(d.url);
      if (!u) { renderSetup(); return; }
      body.innerHTML = '';
      const wrap = document.createElement('div');
      wrap.className = 'xw-rss';
      const head = document.createElement('div');
      head.className = 'xw-head';
      const title = document.createElement('span');
      title.className = 'xw-head-title';
      title.textContent = d.title || 'RSS Feed';
      const ref = document.createElement('button');
      ref.type = 'button';
      ref.className = 'xw-ref';
      ref.setAttribute('aria-label', 'Refresh feed');
      ref.innerHTML = REFRESH_SVG;
      ref.addEventListener('click', () => load(true));
      head.append(title, ref);

      const list = document.createElement('div');
      list.className = 'xw-list';
      const status = document.createElement('div');
      status.className = 'xw-muted';
      status.textContent = 'Loading…';
      list.append(status);
      wrap.append(head, list);
      body.append(wrap);

      try {
        const res = await fetchRss(u, force);
        if (!body.isConnected) return;
        if (!d.title && res.feedTitle) title.textContent = res.feedTitle;
        list.innerHTML = '';
        const items = res.items.slice(0, d.count || 6);
        if (!items.length) {
          const em = document.createElement('div');
          em.className = 'xw-muted';
          em.textContent = 'No articles found in this feed.';
          list.append(em);
          return;
        }
        for (const it of items) {
          const a = document.createElement('a');
          a.className = 'xw-item';
          a.href = it.link;
          a.target = '_blank';
          a.rel = 'noopener';
          a.textContent = it.title;
          list.append(a);
        }
      } catch (err) {
        note('RSS fetch failed', err);
        if (!body.isConnected) return;
        status.textContent = 'Couldn’t load feed. Check the URL in Settings.';
      }
    };
    load();
  },
  settings: (w) => [
    { label: 'Feed URL', text: true, max: 300, placeholder: 'https://hnrss.org/frontpage', get: () => w.data.url || '', set: (v) => { w.data.url = safeWebUrl(v) || ''; } },
    { label: 'Title', text: true, max: 40, placeholder: 'Auto from feed', get: () => w.data.title || '', set: (v) => { w.data.title = v; } },
    { label: 'Items', choice: [[4, '4'], [6, '6'], [10, '10']], get: () => w.data.count || 6, set: (v) => { w.data.count = v; } },
  ],
};

/* ---------------- 4. Stocks & Crypto ---------------- */
const CRYPTO_IDS = {
  BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana', DOGE: 'dogecoin',
  ADA: 'cardano', XRP: 'ripple', LTC: 'litecoin', BNB: 'binancecoin',
  AVAX: 'avalanche-2', DOT: 'polkadot', LINK: 'chainlink', MATIC: 'matic-network',
  UNI: 'uniswap', TON: 'the-open-network', SUI: 'sui',
};
const marketCache = new Map();
const MARKET_TTL = 2 * 60 * 1000;

async function fetchQuotes(rawSymbols, currency = 'USD', force = false) {
  const syms = String(rawSymbols || '').split(/[\s,;]+/).map((s) => s.trim().toUpperCase()).filter(Boolean).slice(0, 6);
  const key = `${syms.join(',')}|${currency}`;
  const hit = marketCache.get(key);
  if (hit && !force && Date.now() - hit.at < MARKET_TTL) return hit.quotes;

  const cryptoSyms = syms.filter((s) => CRYPTO_IDS[s]);
  const stockSyms = syms.filter((s) => !CRYPTO_IDS[s] && /^[A-Z0-9.^=-]{1,10}$/.test(s));
  const out = new Map();
  const vs = currency.toLowerCase();

  if (cryptoSyms.length) {
    try {
      const ids = cryptoSyms.map((s) => CRYPTO_IDS[s]).join(',');
      const r = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=${encodeURIComponent(vs)}&include_24hr_change=true`, { credentials: 'omit', cache: 'no-store' });
      if (r.ok) {
        const j = await r.json();
        for (const s of cryptoSyms) {
          const rec = j[CRYPTO_IDS[s]];
          if (rec && typeof rec[vs] === 'number') {
            out.set(s, { sym: s, price: rec[vs], change: rec[`${vs}_24h_change`], cur: currency });
          }
        }
      }
    } catch (err) {
      note('crypto quote fetch failed', err);
    }
  }

  await Promise.allSettled(stockSyms.map(async (s) => {
    try {
      const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?interval=1d&range=2d`, { credentials: 'omit', cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      const meta = j?.chart?.result?.[0]?.meta;
      const price = meta?.regularMarketPrice;
      const prev = meta?.chartPreviousClose || meta?.previousClose;
      if (typeof price === 'number') {
        const change = prev ? ((price - prev) / prev) * 100 : null;
        out.set(s, { sym: s, price, change, cur: meta?.currency || 'USD' });
      }
    } catch (err) {
      note(`stock quote fetch failed (${s})`, err);
    }
  }));

  const quotes = syms.map((s) => out.get(s) || { sym: s, price: null, change: null, cur: currency });
  marketCache.set(key, { at: Date.now(), quotes });
  return quotes;
}

const fmtPrice = (v, cur) => {
  if (v == null) return '—';
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency', currency: cur || 'USD',
      maximumFractionDigits: v >= 100 ? 2 : v >= 1 ? 2 : 4,
    }).format(v);
  } catch {
    return v.toFixed(2);
  }
};

const market = {
  extraPack: true,
  name: 'Stocks & Crypto',
  description: 'Prices for stocks and crypto coins.',
  icon: ICONS.market,
  size: '2x2',
  sizes: ['2x2', '4x2', '4x4'],
  create: () => ({ symbols: 'BTC, ETH, AAPL', currency: 'USD' }),
  mount(body, w) {
    const d = w.data;
    const load = async (force = false) => {
      body.innerHTML = '';
      const wrap = document.createElement('div');
      wrap.className = 'xw-mk';
      const head = document.createElement('div');
      head.className = 'xw-head';
      const title = document.createElement('span');
      title.className = 'xw-head-title';
      title.textContent = 'Markets';
      const ref = document.createElement('button');
      ref.type = 'button';
      ref.className = 'xw-ref';
      ref.setAttribute('aria-label', 'Refresh prices');
      ref.innerHTML = REFRESH_SVG;
      ref.addEventListener('click', () => load(true));
      head.append(title, ref);

      const list = document.createElement('div');
      list.className = 'xw-list';
      const loading = document.createElement('div');
      loading.className = 'xw-muted';
      loading.textContent = 'Loading…';
      list.append(loading);
      wrap.append(head, list);
      body.append(wrap);

      const quotes = await fetchQuotes(d.symbols || 'BTC, ETH, AAPL', d.currency || 'USD', force);
      if (!body.isConnected) return;
      list.innerHTML = '';
      if (!quotes.length) {
        const em = document.createElement('div');
        em.className = 'xw-muted';
        em.textContent = 'Add symbols in Settings';
        list.append(em);
        return;
      }
      for (const q of quotes) {
        const row = document.createElement('div');
        row.className = 'xw-mk-row';
        const sym = document.createElement('span');
        sym.className = 'xw-mk-sym';
        sym.textContent = q.sym;
        const price = document.createElement('span');
        price.className = 'xw-mk-price';
        price.textContent = fmtPrice(q.price, q.cur);
        const chg = document.createElement('span');
        const up = q.change != null && q.change >= 0;
        chg.className = 'xw-mk-chg' + (q.change == null ? '' : up ? ' up' : ' dn');
        chg.textContent = q.change == null ? '' : `${up ? '+' : ''}${q.change.toFixed(1)}%`;
        row.append(sym, price, chg);
        list.append(row);
      }
    };
    load();
  },
  settings: (w) => [
    { label: 'Symbols', text: true, max: 60, placeholder: 'BTC, ETH, AAPL', hint: 'Comma-separated crypto or stock tickers (max 6)', get: () => w.data.symbols || '', set: (v) => { w.data.symbols = v; } },
    { label: 'Crypto currency', choice: [['USD', 'USD'], ['EUR', 'EUR'], ['INR', 'INR']], get: () => w.data.currency || 'USD', set: (v) => { w.data.currency = v; } },
  ],
};

/* ---------------- 5. Now playing ---------------- */
const nowplaying = {
  extraPack: true,
  name: 'Now playing',
  description: 'See and jump to tabs playing audio or video.',
  icon: ICONS.nowplaying,
  size: '2x2',
  sizes: ['2x2', '4x2'],
  create: () => ({}),
  mount(body) {
    const draw = async () => {
      body.innerHTML = '';
      const wrap = document.createElement('div');
      wrap.className = 'xw-np';
      const head = document.createElement('div');
      head.className = 'xw-head';
      const title = document.createElement('span');
      title.className = 'xw-head-title';
      title.textContent = 'Now playing';
      head.append(title);

      const list = document.createElement('div');
      list.className = 'xw-list';
      wrap.append(head, list);
      body.append(wrap);

      if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
        const em = document.createElement('div');
        em.className = 'xw-muted';
        em.textContent = 'Available in Chrome';
        list.append(em);
        return;
      }

      try {
        const tabs = await chrome.tabs.query({ audible: true });
        if (!body.isConnected) return;
        if (!tabs.length) {
          const em = document.createElement('div');
          em.className = 'xw-muted';
          em.textContent = 'Nothing playing right now';
          list.append(em);
          return;
        }
        for (const t of tabs.slice(0, 4)) {
          const row = document.createElement('div');
          row.className = 'xw-np-row';

          const go = document.createElement('button');
          go.type = 'button';
          go.className = 'xw-np-tab';
          go.title = t.title || 'Switch to tab';
          if (t.favIconUrl && /^https?:|^data:image\//i.test(t.favIconUrl)) {
            const img = document.createElement('img');
            img.src = t.favIconUrl;
            img.alt = '';
            img.width = 16;
            img.height = 16;
            go.append(img);
          }
          const lbl = document.createElement('span');
          lbl.textContent = t.title || 'Playing tab';
          go.append(lbl);
          go.addEventListener('click', () => {
            chrome.tabs.update(t.id, { active: true }).catch((e) => note('tabs.update failed', e));
            if (t.windowId != null) chrome.windows?.update?.(t.windowId, { focused: true }).catch(() => {});
          });

          const mute = document.createElement('button');
          mute.type = 'button';
          mute.className = 'xw-np-mute';
          const muted = !!t.mutedInfo?.muted;
          mute.textContent = muted ? 'Unmute' : 'Mute';
          mute.addEventListener('click', () => {
            chrome.tabs.update(t.id, { muted: !muted }).catch((e) => note('tabs.update mute failed', e));
          });

          row.append(go, mute);
          list.append(row);
        }
      } catch (err) {
        note('nowplaying tabs.query failed', err);
        const em = document.createElement('div');
        em.className = 'xw-muted';
        em.textContent = 'Nothing playing right now';
        list.append(em);
      }
    };

    draw();
    if (typeof chrome !== 'undefined' && chrome.tabs?.onUpdated) {
      const onUpd = (_id, info) => {
        if (!body.isConnected) {
          chrome.tabs.onUpdated.removeListener(onUpd);
          chrome.tabs.onRemoved.removeListener(onRem);
          return;
        }
        if ('audible' in info || 'mutedInfo' in info || 'title' in info) draw();
      };
      const onRem = () => {
        if (!body.isConnected) {
          chrome.tabs.onUpdated.removeListener(onUpd);
          chrome.tabs.onRemoved.removeListener(onRem);
          return;
        }
        draw();
      };
      chrome.tabs.onUpdated.addListener(onUpd);
      chrome.tabs.onRemoved.addListener(onRem);
    }
  },
};

const GLOBE_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path fill="none" stroke="currentColor" stroke-width="1.4" d="M3.8 12h16.4M12 3.5c2.6 2.5 2.6 14.5 0 17M12 3.5c-2.6 2.5-2.6 14.5 0 17"/></svg>';

function laterHost(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}
function laterFavicon(url) {
  if (!normalizeLaterUrl(url) || typeof chrome === 'undefined' || !chrome.runtime?.getURL) return '';
  const u = new URL(chrome.runtime.getURL('/_favicon/'));
  u.searchParams.set('pageUrl', url);
  u.searchParams.set('size', '32');
  return u.href;
}
function relTime(ts) {
  const diff = Math.max(0, Date.now() - (ts || Date.now()));
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

const saved = {
  name: 'Saved',
  description: 'Save links for later from any page or paste a URL.',
  icon: ICONS.saved,
  size: '2x2',
  sizes: ['2x2', '2x4', '4x2', '4x4'],
  create: () => ({}),
  mount(body, _w, api) {
    body.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'later-wrap';

    const form = document.createElement('form');
    form.className = 'later-form';
    form.noValidate = true;
    const input = document.createElement('input');
    input.type = 'url';
    input.className = 'later-input';
    input.placeholder = 'Paste a URL to save…';
    input.setAttribute('aria-label', 'URL to save');
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'later-add';
    addBtn.textContent = 'Save';
    form.append(input, addBtn);

    const errEl = document.createElement('div');
    errEl.className = 'later-err';
    errEl.hidden = true;

    const listEl = document.createElement('div');
    listEl.className = 'later-list';

    wrap.append(form, errEl, listEl);
    body.append(wrap);

    const makeRow = (it) => {
      const row = document.createElement('div');
      row.className = 'later-row' + (it.read ? ' is-read' : '');

      const link = document.createElement('a');
      link.className = 'later-link';
      const safeUrl = normalizeLaterUrl(it.url);
      link.href = safeUrl || '#';
      if (api.settings?.().appsNewTab) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }

      const favSrc = laterFavicon(safeUrl);
      if (favSrc) {
        const img = document.createElement('img');
        img.className = 'later-ico';
        img.alt = '';
        img.loading = 'lazy';
        img.src = favSrc;
        img.addEventListener('error', () => {
          const fb = document.createElement('span');
          fb.className = 'later-ico-fb';
          fb.innerHTML = GLOBE_SVG;
          img.replaceWith(fb);
        }, { once: true });
        link.append(img);
      } else {
        const fb = document.createElement('span');
        fb.className = 'later-ico-fb';
        fb.innerHTML = GLOBE_SVG;
        link.append(fb);
      }

      const text = document.createElement('span');
      text.className = 'later-text';
      const title = document.createElement('span');
      title.className = 'later-title';
      title.textContent = it.title || laterHost(safeUrl) || 'Link';
      const meta = document.createElement('span');
      meta.className = 'later-meta';
      meta.textContent = `${laterHost(safeUrl)} · ${relTime(it.savedAt)}`;
      text.append(title, meta);
      link.append(text);

      const chk = document.createElement('button');
      chk.type = 'button';
      chk.className = 'later-act';
      chk.textContent = '✓';
      chk.title = it.read ? 'Mark unread' : 'Mark read';
      chk.setAttribute('aria-label', chk.title);
      chk.addEventListener('click', async () => {
        await toggleLaterRead(it.id, !it.read);
        draw();
      });

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'later-act';
      del.textContent = '×';
      del.title = 'Remove';
      del.setAttribute('aria-label', `Remove ${it.title || 'saved link'}`);
      del.addEventListener('click', async () => {
        await removeLaterItem(it.id);
        draw();
      });

      row.append(link, chk, del);
      return row;
    };

    const draw = async () => {
      const items = await loadLaterItems();
      const unread = items.filter((it) => !it.read);
      const read = items.filter((it) => it.read);
      api.setCount(unread.length ? String(unread.length) : '');
      listEl.innerHTML = '';

      if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'later-empty';
        empty.textContent = 'No saved links yet.';
        listEl.append(empty);
        return;
      }

      for (const it of unread) listEl.append(makeRow(it));

      if (read.length) {
        const det = document.createElement('details');
        det.className = 'later-read-det';
        const sum = document.createElement('summary');
        sum.className = 'later-read-sum';
        sum.textContent = `Read (${read.length})`;
        det.append(sum);
        for (const it of read) det.append(makeRow(it));
        listEl.append(det);
      }
    };

    const submitManual = async () => {
      errEl.hidden = true;
      const raw = input.value.trim();
      const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
      const norm = normalizeLaterUrl(withScheme);
      if (!norm) {
        errEl.textContent = 'Enter a valid http/https URL.';
        errEl.hidden = false;
        return;
      }
      await addLaterItem(norm);
      input.value = '';
      draw();
    };

    addBtn.addEventListener('click', submitManual);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); submitManual(); }
    });
    form.addEventListener('submit', (e) => { e.preventDefault(); submitManual(); });

    draw();

    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      const onChanged = (changes, area) => {
        if (!body.isConnected) {
          chrome.storage.onChanged.removeListener(onChanged);
          return;
        }
        if (area === 'local' && changes[LATER_KEY]) draw();
      };
      chrome.storage.onChanged.addListener(onChanged);
    }
  },
};

export const extraPackWidgets = { countdown, habits, rss, market, nowplaying, saved };
