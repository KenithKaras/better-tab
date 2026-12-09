// Gmail accounts: every Gmail account signed in on this browser, in Gmail's own order (/u/0, /u/1,
// …). Click one to open its inbox.
//
// Found through Gmail's inbox feed (mail.google.com/mail/u/N/feed/atom), read with the browser's
// own Gmail sign-in: it says which email is signed in at each number. BetterTab asks /u/0, /u/1,
// … until a number isn't signed in. No password or token is involved, and the list is kept only
// on this computer ('gacc:list', left out of backups).
import * as store from './store.js';
import { note } from './quiet-errors.js';

const CACHE = 'gacc:list';
const MAX = 10;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

// In the extension, the background script asks Gmail (js/background.js): a page asking would make
// the browser pop up a Username / Password box for the first number nobody is signed in to.
// Outside the extension (a local preview) there's no background script, so the page asks itself.
async function readSlot(u) {
  if (globalThis.chrome?.runtime?.id && chrome.runtime.sendMessage) {
    try { return await chrome.runtime.sendMessage({ type: 'gmail-slot', u }); } catch { return null; }
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    // Don't follow a redirect to Google's sign-in page. That is what pops the account
    // chooser in the Chrome menu. A signed-in inbox answers here on its own.
    const r = await fetch(`https://mail.google.com/mail/u/${u}/feed/atom`, { credentials: 'include', redirect: 'manual', cache: 'no-store', signal: ctrl.signal });
    if (r.type === 'opaqueredirect' || !r.ok) return null;
    const xml = await r.text();
    // <title>Gmail - Inbox for name@gmail.com</title>
    const email = ((xml.match(/<title>([^<]*)<\/title>/) || [])[1]?.match(EMAIL) || xml.match(EMAIL) || [])[0];
    if (!email) return null;
    return { index: u, email };
  } finally {
    clearTimeout(t);
  }
}

/** [{ index, email }] in /u/N order. Throws when Gmail can't be reached at all. */
export async function fetchGoogleAccounts() {
  const list = [];
  for (let u = 0; u < MAX; u++) {
    const acc = await readSlot(u);
    // a number past the last account isn't signed in (or Gmail sends it back to /u/0)
    if (!acc || list.some((a) => a.email.toLowerCase() === acc.email.toLowerCase())) break;
    list.push(acc);
  }
  await store.set({ [CACHE]: list });
  return list;
}

/** The last list straight away (fresh: false), or a fresh one, falling back to the last. */
export async function loadGoogleAccounts({ fresh = true } = {}) {
  const cached = (await store.get(CACHE))[CACHE] || [];
  if (!fresh) return cached;
  try { return await fetchGoogleAccounts(); } catch (e) { note('Gmail accounts not readable right now', e); return cached; }
}

// Gmail's four-colour M, Drive's triangle, the Google G, and Calendar's date mark.
const GMAIL = '<svg viewBox="0 0 48 36" aria-hidden="true"><path fill="#4285f4" d="M3.3 36h7.6V17.5L0 9.4v23.3C0 34.5 1.5 36 3.3 36z"/><path fill="#34a853" d="M37.1 36h7.6c1.8 0 3.3-1.5 3.3-3.3V9.4l-10.9 8.1z"/><path fill="#fbbc04" d="M37.1 3.4v14.1L48 9.4V5c0-4.1-4.6-6.4-7.9-4z"/><path fill="#ea4335" d="M10.9 17.5V3.4L24 13.2l13.1-9.8v14.1L24 27.3z"/><path fill="#c5221f" d="M0 5v4.4l10.9 8.1V3.4L7.9 1C4.6-1.4 0 .9 0 5z"/></svg>';
const DRIVE = '<svg viewBox="0 0 87.3 78" aria-hidden="true"><path fill="#0066da" d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3L27.5 53H0c0 1.55.4 3.1 1.2 4.5z"/><path fill="#00ac47" d="M43.65 25 29.9 1.2c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0-1.2 4.5h27.5z"/><path fill="#ea4335" d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5H59.8l5.852 11.5z"/><path fill="#00832d" d="M43.65 25 57.4 1.2C56.05.4 54.5 0 52.9 0H34.4c-1.6 0-3.15.45-4.5 1.2z"/><path fill="#2684fc" d="M59.8 53H27.5L13.75 76.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z"/><path fill="#ffba00" d="M73.4 26.5 60.7 4.5c-.8-1.4-1.95-2.5-3.3-3.3L43.65 25 59.8 53h27.45c0-1.55-.4-3.1-1.2-4.5z"/></svg>';
const GOOGLE = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"/><path fill="#FF3D00" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z"/><path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"/><path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"/></svg>';
const CALENDAR = '<svg viewBox="0 0 200 200" aria-hidden="true"><g transform="translate(3.75 3.75)"><path fill="#FFFFFF" d="M148.882,43.618l-47.368-5.263l-57.895,5.263L38.355,96.25l5.263,52.632l52.632,6.579l52.632-6.579l5.263-53.947L148.882,43.618z"/><path fill="#1A73E8" d="M65.211,125.276c-3.934-2.658-6.658-6.539-8.145-11.671l9.132-3.763c0.829,3.158,2.276,5.605,4.342,7.342c2.053,1.737,4.553,2.592,7.474,2.592c2.987,0,5.553-0.908,7.697-2.724s3.224-4.132,3.224-6.934c0-2.868-1.132-5.211-3.395-7.026s-5.105-2.724-8.5-2.724h-5.276v-9.039H76.5c2.921,0,5.382-0.789,7.382-2.368c2-1.579,3-3.737,3-6.487c0-2.447-0.895-4.395-2.684-5.855s-4.053-2.197-6.803-2.197c-2.684,0-4.816,0.711-6.395,2.145s-2.724,3.197-3.447,5.276l-9.039-3.763c1.197-3.395,3.395-6.395,6.618-8.987c3.224-2.592,7.342-3.895,12.342-3.895c3.697,0,7.026,0.711,9.974,2.145c2.947,1.434,5.263,3.421,6.934,5.947c1.671,2.539,2.5,5.382,2.5,8.539c0,3.224-0.776,5.947-2.329,8.184c-1.553,2.237-3.461,3.947-5.724,5.145v0.539c2.987,1.25,5.421,3.158,7.342,5.724c1.908,2.566,2.868,5.632,2.868,9.211s-0.908,6.776-2.724,9.579c-1.816,2.803-4.329,5.013-7.513,6.618c-3.197,1.605-6.789,2.421-10.776,2.421C73.408,129.263,69.145,127.934,65.211,125.276z"/><path fill="#1A73E8" d="M121.25,79.961l-9.974,7.25l-5.013-7.605l17.987-12.974h6.895v61.197h-9.895L121.25,79.961z"/><path fill="#EA4335" d="M148.882,196.25l47.368-47.368l-23.684-10.526l-23.684,10.526l-10.526,23.684L148.882,196.25z"/><path fill="#34A853" d="M33.092,172.566l10.526,23.684h105.263v-47.368H43.618L33.092,172.566z"/><path fill="#4285F4" d="M12.039-3.75C3.316-3.75-3.75,3.316-3.75,12.039v136.842l23.684,10.526l23.684-10.526V43.618h105.263l10.526-23.684L148.882-3.75H12.039z"/><path fill="#188038" d="M-3.75,148.882v31.579c0,8.724,7.066,15.789,15.789,15.789h31.579v-47.368H-3.75z"/><path fill="#FBBC04" d="M148.882,43.618v105.263h47.368V43.618l-23.684-10.526L148.882,43.618z"/><path fill="#1967D2" d="M196.25,43.618V12.039c0-8.724-7.066-15.789-15.789-15.789h-31.579v47.368H196.25z"/></g></svg>';
const X = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>';

// Opened by the account's number, like Gmail's own addresses. Order is the settings control.
const SERVICES = {
  gmail: { label: 'Gmail', logo: GMAIL, url: (u) => `https://mail.google.com/mail/u/${u}/#inbox` },
  drive: { label: 'Drive', logo: DRIVE, url: (u) => `https://drive.google.com/drive/u/${u}/my-drive` },
  account: { label: 'Google', logo: GOOGLE, url: (u) => `https://myaccount.google.com/u/${u}/` },
  calendar: { label: 'Calendar', logo: CALENDAR, url: (u) => `https://calendar.google.com/calendar/u/${u}/r` },
};

export const googleWidgets = {
  gaccounts: {
    name: 'Gmail accounts',
    description: 'Every Gmail account signed in on this browser. Click one to open its inbox.',
    icon: GMAIL,
    theme: {}, // its own look ("Default"): white, like Gmail
    hideName: true, // it has its own heading with the Gmail logo
    size: '2x2',
    sizes: ['2x2', '2x4', '4x2', '4x4'],
    create: () => ({ open: 'gmail', hidden: [], showDomain: true }),
    mount(body, w, api) {
      const d = w.data;
      body.innerHTML = `
        <div class="gm">
          <div class="gm-head"><span class="gm-logo">${GMAIL}</span><span class="gm-title">Gmail</span></div>
          <ul class="gm-list" aria-label="Gmail accounts"></ul>
          <div class="gm-empty" hidden><p></p><a class="gm-open" target="_blank" rel="noopener" href="https://mail.google.com/mail/u/0/#inbox">Open Gmail</a></div>
        </div>`;
      const list = body.querySelector('.gm-list'), empty = body.querySelector('.gm-empty');
      let all = [];

      function draw(accounts = all) {
        all = accounts;
        const hidden = new Set((d.hidden || []).map((e) => e.toLowerCase()));
        const shown = all.filter((a) => !hidden.has(a.email.toLowerCase()));
        const svc = SERVICES[d.open] || SERVICES.gmail;
        body.querySelector('.gm-logo').innerHTML = svc.logo;
        body.querySelector('.gm-title').textContent = svc.label;
        list.setAttribute('aria-label', `${svc.label} accounts`);
        const open = empty.querySelector('.gm-open');
        open.href = svc.url(0);
        open.textContent = `Open ${svc.label}`;
        list.classList.toggle('gm-nodomain', d.showDomain === false);
        empty.hidden = shown.length > 0;
        list.hidden = !shown.length;
        empty.querySelector('p').textContent = all.length
          ? 'All your accounts are hidden. Show them again from Settings.'
          : 'Sign in to Gmail in this browser and your accounts show up here.';
        list.replaceChildren(...shown.map((acc) => {
          const li = document.createElement('li');
          li.className = 'gm-item';
          const a = document.createElement('a');
          a.className = 'gm-row';
          a.href = svc.url(acc.index);
          a.title = `Open ${svc.label} for ${acc.email}`;
          if (d.newTab) { a.target = '_blank'; a.rel = 'noopener'; }
          const [user, domain] = acc.email.split('@');
          a.innerHTML = '<span class="gm-mail"><b></b><span></span></span>';
          a.querySelector('b').textContent = user;
          a.querySelector('.gm-mail span').textContent = '@' + domain;
          // take it off this list (Settings → "Show hidden accounts" brings it back)
          const x = document.createElement('button');
          x.type = 'button';
          x.className = 'gm-x';
          x.innerHTML = X;
          x.title = 'Remove from this list';
          x.setAttribute('aria-label', `Remove ${acc.email} from this list`);
          x.addEventListener('click', () => {
            d.hidden = [...new Set([...(d.hidden || []), acc.email])];
            api.save();
            if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
              li.animate([{ opacity: 1, height: li.offsetHeight + 'px', marginBottom: '2px' }, { opacity: 0, height: '0px', marginBottom: '0px' }], { duration: 220, easing: 'ease' }).finished.then(() => draw(), () => draw());
            } else draw();
          });
          li.append(a, x);
          return li;
        }));
        api.setCount('');
      }

      // What we had straight away, then a fresh look; again when you come back to the tab and every few minutes.
      const refresh = () => { if (body.isConnected) loadGoogleAccounts().then((l) => { if (body.isConnected) draw(l); }, note); };
      loadGoogleAccounts({ fresh: false }).then((l) => draw(l), note);
      refresh();
      const every = setInterval(() => { if (!body.isConnected) clearInterval(every); else if (!document.hidden) refresh(); }, 5 * 60 * 1000);
      const onVis = () => { if (!body.isConnected) document.removeEventListener('visibilitychange', onVis); else if (!document.hidden) refresh(); };
      document.addEventListener('visibilitychange', onVis);
    },
    settings: (w) => [
      { label: 'Click opens', choice: Object.entries(SERVICES).map(([id, s]) => [id, s.label]), get: () => w.data.open || 'gmail', set: (v) => { w.data.open = v; } },
      { label: 'Show the part after @', hint: 'Like @gmail.com', get: () => w.data.showDomain !== false, set: (v) => { w.data.showDomain = v; } },
      { label: 'Open in a new tab', get: () => !!w.data.newTab, set: (v) => { w.data.newTab = v; } },
      { note: 'Accounts show in Gmail’s order. Hover one and press × to remove it from this list (you stay signed in).' },
      { actions: [{ label: 'Show hidden accounts', disabled: () => !(w.data.hidden || []).length, run: () => { w.data.hidden = []; } }] },
    ],
  },
};
