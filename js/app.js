import { note } from './quiet-errors.js'; // first: keeps handled failures off chrome://extensions
import * as store from './store.js';
import {
  normalizeUrl, prettyName, scanPage, resolveIcon,
  iconFromImageUrl, iconFromFile, letterTile, calendarTile, isCalendarApp, SOURCE_LABEL, ICON_PIPELINE,
} from './icons.js';
import { fetchCurrent, searchCities, currentPosition, iconSvg, describe } from './weather.js';
import { buildSettings } from './settings-ui.js';
import { uiConfirm, uiAlert } from './ui-dialog.js';
import { createWidgetLayer, WIDGET_TYPES } from './widgets.js';
import { createSearch, ENGINES } from './search.js';
import { createBookmarks } from './bookmarks.js';
import { createTabsPanel, requestTabsPermission, hasTabsPermission } from './tabs-panel.js';
import { LATER_KEY, hasContextMenuPermission, requestContextMenuPermission } from './later.js';
import { parseBackupJson } from './backup-core.js';
import { createSync, mergeSyncPayload } from './sync.js';
import { MAX_SITES, normalizeBlockedHost, requestSitePermission, removeSitePermission, parseBlockedDomains, isPomodoroFocusing, cleanupExpiredFocus, syncFocusRules } from './focus.js';
import { MAX_SCHEDULE_RULES, isValidScheduleRule, resolveScheduledMode } from './schedule.js';
import { createCommandPalette } from './cmd-palette.js';
import { flip, exit, measure, play, reducedMotion } from './motion.js';
import { openNotes, NOTES_ICON } from './notes.js';
import { setClock24 } from './timefmt.js';
import { loadGoogleAccounts } from './google-widget.js';
import { checkForUpdate, dismissUpdate, currentVersion, REPO, UPSTREAM_REPO } from './updates.js';
import { canUpdateInPlace, installUpdate, forgetFolder, folderName, JUST_UPDATED } from './updater.js';
import { pictureColors, swatchBg, BASE_SWATCHES } from './palette.js';
import {
  DEFAULT_SETTINGS, CLOCK_KEYS, MODES, MAX_MODES, EXTRA_MODE_ICON,
  modeMeta, activeOf, migrate, swapSettings,
} from './modes.js';
import {
  BUILTINS, DEFAULT_CLOCK_TOP, wallKey, clockDefaults, todayKey, photoWallpaper, videoWallpaper,
} from './wallpapers.js';
import { clockToneFor, applyClockColorToDom, applyClockTopTo } from './clock.js';
import { POP_KEY, POP_TTL, hostOf, popFresh, popSrc, POPULAR, updateDockArrows } from './dock.js';

// Built-in Notes app: a tile like any other, opening the notes overlay (newtab.html#notes).
const NOTES_URL = new URL('newtab.html#notes', location.href).href;
const notesApp = () => ({ id: 'notes_' + Math.random().toString(36).slice(2, 8), name: 'Notes', url: NOTES_URL, builtin: 'notes', icon: { kind: 'builtin', source: 'custom' } });
import {
  listWallpapers, getWallpaper, putWallpaper, deleteWallpaper, clearWallpapers, exportWallpapers, importWallpapers, engineInstalled, downloadEngine, removeEngine, MODEL_SIZE_MB,
} from './wallstore.js';

const $ = (s, el = document) => el.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 10);
const ICON_TTL = 1000 * 60 * 60 * 24 * 30; // re-check cached icons monthly

// Services that can show a "Keep watching" card. To add one: a content-script
// adapter (js/watch-<id>.js) plus an entry here.
const WATCH_SERVICES = [
  { id: 'prime', name: 'Prime Video', setting: 'continueWatching', color: '#1399ff', match: /primevideo\.com|amazon\.[a-z.]+\/(gp\/video|prime)/i },
  { id: 'netflix', name: 'Netflix', setting: 'watchNetflix', color: '#e50914', match: /netflix\.com/i },
  { id: 'hotstar', name: 'JioHotstar', setting: 'watchHotstar', color: '#1f6fe5', match: /hotstar\.com/i },
];
const watchKey = (id) => 'watch:' + id;

// The clock belongs to the wallpaper on each mode. profile.wallClocks[wallpaperId] keeps
// position (`top`), the CLOCK_KEYS, and whether the date shows. Switching pictures
// restores that picture's clock instead of carrying the last one over.
function stashClock(st = state) {
  const p = st?.profiles && activeOf(st);
  if (!p) return;
  const id = wallKey(p);
  const prev = p.wallClocks?.[id] || {};
  const next = { ...prev };
  for (const k of CLOCK_KEYS) next[k] = st.settings[k];
  if ('showDate' in st.settings) next.showDate = st.settings.showDate;
  else delete next.showDate;
  p.wallClocks = { ...p.wallClocks, [id]: next };
}
function loadClock(st = state) {
  const p = activeOf(st);
  if (!p) return;
  const id = wallKey(p);
  const saved = p.wallClocks?.[id];
  const d = clockDefaults(id);
  for (const k of CLOCK_KEYS) st.settings[k] = saved && k in saved ? saved[k] : d[k];
  if (saved && 'showDate' in saved) st.settings.showDate = saved.showDate;
  else delete st.settings.showDate;
}

/**
 * Bring stored state up to date and line it up with the active mode:
 *  - wallpapers live on each mode (profile.wallpaper)
 *  - with separate setups, state.settings is the active mode's settings and
 *    the other mode's are kept in state.modeSettings.
 */
function normalize(st) {
  st = migrate(st);
  st.settings = { ...DEFAULT_SETTINGS, ...st.settings };
  // "No location" used to mean "my location": keep that for anyone who already had weather on.
  if (!st.wxLocSet) {
    if (st.settings.weatherOn && !st.settings.weatherLoc) st.settings.weatherLoc = { auto: true };
    st.wxLocSet = true;
  }
  // Notes sits in every mode once by default; after that, removing it is respected.
  for (const p of st.profiles) {
    p.apps = p.apps || [];
    if (!st.notesAdded && !p.apps.some((a) => a.builtin === 'notes')) p.apps.push(notesApp());
    for (const a of p.apps) if (a.builtin === 'notes') a.url = NOTES_URL; // the extension's address can change
  }
  st.notesAdded = true;
  // The search bar and Keep watching show or hide per mode (from the old shared switches).
  for (const p of st.profiles) {
    if (p.showSearch === undefined) p.showSearch = st.settings.searchOn !== false;
    if (p.showWatch === undefined) p.showWatch = st.settings.watchOn !== false && (p.id !== 'work' || !!st.settings.watchInWork);
  }
  // Older versions had one wallpaper for everything.
  const legacyWall = st.settings.wallpaper;
  for (const p of st.profiles) if (!p.wallpaper) p.wallpaper = legacyWall || 'builtin';
  delete st.settings.wallpaper;
  // Prairie became Chill's wallpaper: switch Chill over once if it still had the old default.
  if (!st.prairieDefault) {
    const chill = st.profiles.find((p) => p.id === 'chill');
    if (chill?.wallpaper === 'builtin') { chill.wallpaper = 'dusk'; if (chill.clock) delete chill.clock.top; }
    st.prairieDefault = true;
  }
  // Dusk replaced Prairie as Chill's built-in wallpaper.
  for (const p of st.profiles) if (p.wallpaper === 'prairie') p.wallpaper = 'dusk';
  if (!st.duskDefault) {
    const chill = st.profiles.find((p) => p.id === 'chill');
    if (chill?.wallpaper === 'dusk' && chill.clock?.clockFade == null) chill.clock = { ...chill.clock, clockFade: 30 };
    st.duskDefault = true;
  }
  // Which settings sections are open stays in this tab. A new tab starts with them closed.
  delete st.settings.openSections;
  st.modeSettings = st.modeSettings || {};
  for (const ms of Object.values(st.modeSettings)) delete ms.openSections;
  // Older saves kept one clock per mode. That clock stays with the wallpaper it was set on.
  for (const p of st.profiles) {
    if (p.wallClocks) continue;
    const snap = { ...(p.clock || {}) };
    // Without separate setups the shared settings are the active mode's clock, so the other mode keeps its own.
    const src = st.settings.splitModes
      ? (p.id === st.activeProfile ? st.settings : st.modeSettings[p.id])
      : (p.id === st.activeProfile ? st.settings : null);
    if (src) for (const k of CLOCK_KEYS) if (k in src) snap[k] = src[k];
    if (src && 'showDate' in src) snap.showDate = src.showDate;
    else if (!st.settings.splitModes && 'showDate' in st.settings) snap.showDate = st.settings.showDate;
    p.wallClocks = Object.keys(snap).length ? { [p.wallpaper || 'builtin']: snap } : {};
  }
  if (st.settings.splitModes && st.settingsMode && st.settingsMode !== st.activeProfile) {
    swapSettings(st, st.settingsMode, st.activeProfile);
  }
  if (st.settings.splitModes) st.settingsMode = st.activeProfile;
  loadClock(st);
  return st;
}

/** Turning "Separate setups" on gives both modes a copy of the current settings. */
function setSplitModes(on) {
  state.settings.splitModes = on;
  if (on) {
    for (const p of state.profiles) state.modeSettings[p.id] = { ...state.settings };
    state.settingsMode = state.activeProfile;
  }
  save();
}

/** Re-apply everything that depends on settings (after a mode swap or sync). */
function applyAllSettings() {
  lastMinute = '';
  applyWidgetsShown();
  applyTypeStyle();
  applyNight();
  refreshWeather();
  syncAdvanced();
}

function applyTypeStyle() {
  const st = state.settings, root = document.documentElement.style;
  document.body.classList.toggle('no-date', st.showDate === false);
  root.setProperty('--clock-scale', st.clockScale / 100);
  root.setProperty('--clock-weight', st.clockWeight);
  root.setProperty('--wall-blur', st.wallBlur || 0);
  setClock24(st.clock24); // widgets, weather and Notes follow the clock's 12/24-hour choice
  root.setProperty('--bar-scale', st.barScale / 100);
  document.body.classList.toggle('clock-mini', !!st.clockMini);
  applyClockColor();
  if (typeof updateArrows === 'function') requestAnimationFrame(updateArrows);
  if (typeof fitTopbar === 'function') requestAnimationFrame(fitTopbar);
}

/* ============================ state ============================ */

const workDefaultWidgets = () => [
  { id: 'w_' + uid(), type: 'todo', dock: 'left', sz: 2, size: '2x4', data: WIDGET_TYPES.todo.create() },
  { id: 'w_' + uid(), type: 'pomodoro', dock: 'right', sz: 2, size: '2x2', showName: false, data: WIDGET_TYPES.pomodoro.create() },
];

function freshState() {
  return {
    v: 2,
    settings: { ...DEFAULT_SETTINGS },
    activeProfile: 'chill',
    profiles: MODES.map((m) => ({
      id: m.id, name: m.name,
      apps: m.defaults.map(([name, url]) => ({ id: uid(), name, url, icon: null })),
      wallpaper: m.id === 'chill' ? 'dusk' : 'builtin',
      ...(m.id === 'chill' ? { clock: { clockFade: 30 } } : {}), // Dusk looks best with the clock fading into the hills
      ...(m.id === 'work' ? { widgets: workDefaultWidgets() } : {}),
    })),
    prairieDefault: true, duskDefault: true, wxLocSet: true,
  };
}

let state;
const iconCache = new Map(); // appId -> data URL
const inflight = new Set();

const profile = () => state.profiles.find((p) => p.id === state.activeProfile) || state.profiles[0];
const findApp = (id) => profile().apps.find((a) => a.id === id);

let saveTimer = null;
let selfWrite = false;
function save() {
  stashClock();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    selfWrite = true;
    try {
      await store.set({ state });
      if (state.settings.syncEnabled) sync.schedulePush(state);
      syncFocusRules(state);
    } finally {
      setTimeout(() => (selfWrite = false), 50);
    }
  }, 60);
}

async function loadIcons(apps) {
  const keys = apps.filter((a) => a.icon?.kind === 'data' && !iconCache.has(a.id)).map((a) => 'icon:' + a.id);
  if (!keys.length) return;
  const got = await store.get(keys);
  for (const [k, v] of Object.entries(got)) {
    iconCache.set(k.slice(5), v);
    showIcon(k.slice(5), v);
  }
}
// Icons drawn before their image loaded (e.g. in an app folder) catch up here.
function showIcon(id, src) {
  document.querySelectorAll(`img[data-app-icon="${CSS.escape(id)}"]`).forEach((img) => { img.src = src; });
}

/* ============================ clock ============================ */

const dateEl = $('#dateText');
const clockEl = $('#clock');
let lastMinute = '';
let lastDayKey = '';
function refreshCalendarIcons() {
  const src = calendarTile();
  document.querySelectorAll('img[data-cal-icon="1"]').forEach((img) => { img.src = src; });
  if (typeof widgets !== 'undefined') widgets.reset();
  if (typeof searchUI !== 'undefined') searchUI.refresh();
}
function tick() {
  const now = new Date();
  setClock24(state.settings.clock24); // every time on the page follows the clock's 12/24-hour choice
  const dayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  if (dayKey !== lastDayKey) {
    const changed = !!lastDayKey;
    lastDayKey = dayKey;
    if (changed) {
      refreshCalendarIcons();
      if (state?.settings?.wallDaily) rotateDailyWallpaper();
    }
  }
  let h = now.getHours();
  const m = String(now.getMinutes()).padStart(2, '0');
  if (!state.settings.clock24) h = h % 12 || 12;
  const hh = state.settings.clock24 ? String(h).padStart(2, '0') : String(h);
  const key = hh + ':' + m;
  if (key !== lastMinute) {
    lastMinute = key;
    clockEl.textContent = `${hh}:${m}`;
    dateEl.textContent = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    document.title = 'New Tab';
    if (typeof fitTopbar === 'function') requestAnimationFrame(fitTopbar);
    if (booted) evaluateSchedule(now);
  }
  setTimeout(tick, 1000 - now.getMilliseconds() + 5);
}

/* ============================ top bar ============================ */

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dockStack = $('#dockStack');

function moveThumb(animate = true) {
  const nav = $('#profiles');
  const thumb = nav.querySelector('.pill-thumb');
  const active = nav.querySelector('button[aria-pressed="true"]');
  if (!thumb || !active) return;
  nav.classList.toggle('no-anim', !animate);
  const from = { x: thumb._x ?? active.offsetLeft, w: thumb._w ?? active.offsetWidth };
  const to = { x: active.offsetLeft, w: active.offsetWidth };
  thumb.style.width = to.w + 'px';
  thumb.style.transform = `translateX(${to.x}px)`;
  thumb._x = to.x; thumb._w = to.w;
  if (!animate) { requestAnimationFrame(() => nav.classList.remove('no-anim')); return; }
  if (reducedMotion() || (from.x === to.x && from.w === to.w)) return;
  // Jelly: the thumb stretches across to the new mode, then its trailing edge catches up with a little bounce.
  const left = Math.min(from.x, to.x), span = Math.max(from.x + from.w, to.x + to.w) - left;
  thumb.getAnimations().forEach((an) => an.cancel());
  thumb.animate([
    { transform: `translateX(${from.x}px)`, width: from.w + 'px' },
    { transform: `translateX(${to.x > from.x ? from.x : left}px)`, width: span + 'px', offset: 0.45 },
    { transform: `translateX(${to.x}px)`, width: to.w + 'px' },
  ], { duration: 520, easing: 'cubic-bezier(.3, 1.25, .5, 1)' });
  active.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 380, delay: 120, easing: 'cubic-bezier(.3,1.4,.5,1)' });
}

const modesOn = () => state.settings.modesOn !== false;
// Per-mode switches: the search bar and Keep watching can be hidden in one mode and shown in another.
const searchShown = () => profile().showSearch !== false;
const watchShown = () => profile().showWatch !== false;

function renderProfiles() {
  const nav = $('#profiles');
  nav.hidden = !modesOn();
  nav.innerHTML = '<span class="pill-thumb" aria-hidden="true"></span>';
  for (const p of state.profiles) {
    const b = document.createElement('button');
    b.innerHTML = (modeMeta(p.id)?.icon || EXTRA_MODE_ICON) + '<span></span>';
    b.querySelector('span').textContent = p.name;
    b.title = `${p.name} mode`;
    b.dataset.mode = p.id;
    b.setAttribute('aria-pressed', String(p.id === state.activeProfile));
    b.addEventListener('click', () => {
      // Small window: the switch is one round button; tapping it opens the full switch first.
      if (document.body.classList.contains('tb-compact') && !nav.classList.contains('open')) {
        nav.classList.add('open');
        moveThumb(false);
        return;
      }
      nav.classList.remove('open');
      switchMode(p.id);
      requestAnimationFrame(() => moveThumb(false));
    });
    nav.append(b);
  }
  moveThumb(false);
  document.fonts?.ready.then(() => { moveThumb(false); fitTopbar(); }); // widths settle once Inter loads
  fitTopbar();
}

// The top bar keeps its height at any size, giving things up as the window narrows:
// 1. the mode switch shrinks to one round button (tap to open it),
// 2. the small clock drops the date,
// 3. the night button goes, then 4. the widgets button, and the small clock moves to the right end.
// The small clock stays centred until then.
const TB_CLASSES = ['tb-compact', 'tb-no-date', 'tb-no-night', 'tb-no-widgets', 'tb-clock-right'];
function fitTopbar() {
  const body = document.body, nav = $('#profiles'), time = $('.time');
  if (!state || !time) return;
  nav.classList.remove('open');
  body.classList.remove(...TB_CLASSES);
  const W = innerWidth, pad = 26, room = 16, btn = 44, btnGap = 10;
  const mini = body.classList.contains('clock-mini');
  const tabsBtn = $('#tabsBtn');
  const hasTabsBtn = !!(tabsBtn && !tabsBtn.hidden);
  const navOn = !nav.hidden;
  const fullNav = navOn ? nav.offsetWidth : 0;
  body.classList.add('tb-compact');
  const smallNav = navOn ? nav.offsetWidth : 0;
  body.classList.remove('tb-compact');
  // the small clock's width with and without the date
  const span = (els) => {
    const rs = els.filter((e) => e && e.offsetParent !== null).map((e) => e.getBoundingClientRect());
    return rs.length ? Math.max(...rs.map((x) => x.right)) - Math.min(...rs.map((x) => x.left)) : 0;
  };
  const withDate = mini ? span([...time.children]) : 0;
  const timeOnly = mini ? span([clockEl]) : 0;
  const levels = mini
    ? [[], ['tb-compact'], ['tb-compact', 'tb-no-date'], ['tb-compact', 'tb-no-date', 'tb-no-night'],
      ['tb-compact', 'tb-no-date', 'tb-no-night', 'tb-no-widgets', 'tb-clock-right']]
    : [[], ['tb-compact'], ['tb-compact', 'tb-no-night'], ['tb-compact', 'tb-no-night', 'tb-no-widgets']];
  const fits = (lv) => {
    const left = lv.includes('tb-compact') ? smallNav : fullNav;
    const nBtn = (hasTabsBtn ? 1 : 0) + (lv.includes('tb-no-night') ? 0 : 1) + (lv.includes('tb-no-widgets') ? 0 : 1);
    const right = nBtn ? nBtn * btn + (nBtn - 1) * btnGap : 0;
    const bm = body.classList.contains('has-bm') ? 200 : 0;
    if (!mini || body.classList.contains('has-bm')) return pad + left + room + bm + right + pad <= W;
    const cw = lv.includes('tb-no-date') ? timeOnly : withDate;
    if (lv.includes('tb-clock-right')) return true;
    return W / 2 - cw / 2 >= pad + left + room && W / 2 + cw / 2 <= W - pad - right - room;
  };
  const pick = levels.find(fits) || levels[levels.length - 1];
  body.classList.add(...pick);
  moveThumb(false);
}
addEventListener('resize', () => fitTopbar());
document.addEventListener('pointerdown', (e) => {
  const nav = $('#profiles');
  if (nav.classList.contains('open') && !nav.contains(e.target)) nav.classList.remove('open');
});

let switching = false;
let switchTurn = 0;
let booted = false;   // no entrance animations on first paint

/** Animate the bar from its old width to its new natural width (FLIP). */
function glideDockWidth(fromW) {
  dock.style.width = '';
  const toW = dock.getBoundingClientRect().width;
  if (Math.abs(toW - fromW) < 1) return;
  dock.style.width = fromW + 'px';
  dock.getBoundingClientRect();     // commit the starting width
  dock.classList.add('gliding');
  dock.style.width = toW + 'px';
  clearTimeout(glideDockWidth.t);
  glideDockWidth.t = setTimeout(() => {
    dock.classList.remove('gliding');
    dock.style.width = '';
    updateArrows();
  }, 520);
}
const SCHEDULE_OV_KEY = 'schedule:override';
let scheduleOverride = null;

async function getScheduleOverride() {
  if (scheduleOverride) return scheduleOverride;
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.session?.get) {
      const res = await chrome.storage.session.get(SCHEDULE_OV_KEY);
      if (res?.[SCHEDULE_OV_KEY]?.segmentId) {
        scheduleOverride = res[SCHEDULE_OV_KEY];
        return scheduleOverride;
      }
    }
    const got = await store.get(SCHEDULE_OV_KEY);
    const rec = got?.[SCHEDULE_OV_KEY];
    if (rec?.segmentId && Date.now() - (rec.at || 0) < 24 * 60 * 60 * 1000) {
      scheduleOverride = rec;
      return rec;
    }
  } catch (err) {
    note('getScheduleOverride failed', err);
  }
  return null;
}

async function setScheduleOverride(segmentId) {
  const rec = { segmentId, at: Date.now() };
  scheduleOverride = rec;
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.session?.set) {
      await chrome.storage.session.set({ [SCHEDULE_OV_KEY]: rec });
    } else {
      await store.set({ [SCHEDULE_OV_KEY]: rec });
    }
  } catch (err) {
    note('setScheduleOverride failed', err);
  }
}

async function clearScheduleOverride() {
  scheduleOverride = null;
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.session?.remove) {
      await chrome.storage.session.remove(SCHEDULE_OV_KEY);
    } else {
      await store.remove(SCHEDULE_OV_KEY);
    }
  } catch (err) {
    note('clearScheduleOverride failed', err);
  }
}

function scheduleInfo(now = new Date()) {
  const validIds = new Set((state?.profiles || []).map((p) => p.id));
  const def = validIds.has(state?.settings?.scheduleDefault) ? state.settings.scheduleDefault : state?.profiles?.[0]?.id || 'chill';
  return resolveScheduledMode(state?.settings?.scheduleRules || [], def, now, validIds);
}

async function evaluateSchedule(now = new Date()) {
  if (!state?.settings?.scheduleOn || !modesOn() || (state.profiles?.length || 0) <= 1) return;
  const res = scheduleInfo(now);
  const ov = await getScheduleOverride();
  if (ov && ov.segmentId === res.segmentId) return;
  if (res.mode && res.mode !== state.activeProfile) {
    await switchMode(res.mode, { manual: false });
  }
}

async function switchMode(id, { manual = true } = {}) {
  if (id === state.activeProfile || switching) return;
  if (manual && state.settings.scheduleOn && modesOn() && state.profiles.length > 1) {
    const res = scheduleInfo();
    setScheduleOverride(res.segmentId);
  }
  switching = true;
  setDrawer(false);
  const prev = state.activeProfile;
  stashClock();
  state.activeProfile = id;
  if (state.settings.splitModes) swapSettings(state, prev, id);
  loadClock();
  document.body.dataset.mode = id;
  for (const b of $('#profiles').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.mode === id));
  moveThumb(true);
  save();
  // Order: everything fades out, the new wallpaper starts blending in, then the apps
  // and widgets come back, and the clock (in the new mode's style) follows.
  const turn = ++switchTurn;
  document.body.classList.add('clock-out');
  const fromW = dock.getBoundingClientRect().width;
  dockStack.classList.add('mode-out');
  widgetLayer.classList.add('mode-out');
  await wait(220);
  lastMinute = '';
  applyTypeStyle();
  if (state.settings.splitModes) applyAllSettings();
  applySearchOn();
  bookmarks.sync(!!state.settings.bookmarksStrip).then(() => fitTopbar());
  if (state.settings.wallDaily) await rotateDailyWallpaper();
  let shown;
  const wallShown = new Promise((r) => { shown = r; });
  applyWallpaper(shown).catch(() => {}).finally(shown);
  await wallShown;
  widgets.reset();
  requestAnimationFrame(() => widgetLayer.classList.remove('mode-out'));
  await renderDock();
  await renderContinue();
  track.scrollLeft = 0;
  glideDockWidth(fromW);
  if (sdlg.open) settingsUI.refresh();
  syncAdvanced();
  requestAnimationFrame(() => dockStack.classList.remove('mode-out'));
  switching = false;
  await wait(250); // partway into the wallpaper blend
  if (turn === switchTurn) document.body.classList.remove('clock-out');
}

function applyWidgetsShown() {
  const on = state.settings.widgetsShown !== false;
  $('#widgetLayer').classList.toggle('hidden-widgets', !on);
  const b = $('#widgetsBtn');
  b.setAttribute('aria-pressed', String(on));
  b.title = on ? 'Hide widgets' : 'Show widgets';
  b.setAttribute('aria-label', b.title);
}
$('#widgetsBtn').addEventListener('click', () => {
  state.settings.widgetsShown = state.settings.widgetsShown === false;
  applyWidgetsShown();
  save();
});

function applyNight() {
  document.body.classList.toggle('night', !!state.settings.night);
  $('#nightBtn').setAttribute('aria-pressed', String(!!state.settings.night));
}
$('#nightBtn').addEventListener('click', () => {
  state.settings.night = !state.settings.night;
  applyNight();
  save();
});

/* ============================ dock ============================ */

const track = $('#track');
const dock = $('#dock');
const tip = $('#tip');

function iconSrc(app) {
  if (app.builtin === 'notes') return NOTES_ICON;
  if (isCalendarApp(app)) return calendarTile();
  if (!app.icon) return iconCache.get(app.id) || letterTile(app.name);
  if (app.icon.kind === 'remote') return app.icon.url;
  return iconCache.get(app.id) || letterTile(app.name);
}

function tileFor(app) {
  const a = document.createElement('a');
  a.className = 'tile';
  a.href = app.url;
  if (state.settings.appsNewTab && !app.builtin) { a.target = '_blank'; a.rel = 'noopener'; }
  a.dataset.id = app.id;
  a.setAttribute('role', 'listitem');
  a.setAttribute('aria-label', app.name);
  a.draggable = true;
  const cal = isCalendarApp(app);
  const img = document.createElement('img');
  img.alt = '';
  img.decoding = 'async';
  img.draggable = false;
  if (cal) img.dataset.calIcon = '1';
  else if (app.icon?.kind === 'remote') img.referrerPolicy = 'strict-origin-when-cross-origin';
  img.src = iconSrc(app);
  img.addEventListener('error', () => {
    // Brandfetch hotlink failed (blocked / removed) → fall back to the site's own icon.
    if (!isCalendarApp(app) && app.icon?.kind === 'remote') {
      app.icon = null;
      app.bfMissAt = Date.now();
      img.src = letterTile(app.name);
      queueIcon(app, { skipBrandfetch: true });
    }
  }, { once: false });
  a.append(img);
  if (!cal && (!app.icon || inflight.has(app.id))) a.classList.add('loading');
  return a;
}

const drawerEl = $('#drawer');
const drawerGrid = $('#drawerGrid');

function drawerButton() {
  const b = document.createElement('button');
  b.className = 'tile util drawer-btn';
  b.id = 'drawerBtn';
  b.setAttribute('aria-label', 'All apps');
  b.setAttribute('aria-expanded', String(dock.classList.contains('open')));
  b.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M6 15l6-6 6 6"/></svg>';
  b.addEventListener('click', () => setDrawer(!dock.classList.contains('open')));
  return b;
}

function setDrawer(open, { focus = false } = {}) {
  if (open && state.settings.barStyle !== 'drawer') open = false;
  dock.classList.toggle('open', open);
  drawerEl.inert = !open;
  $('#drawerBtn')?.setAttribute('aria-expanded', String(open));
  hideTip();
  if (open && focus) setTimeout(() => drawerGrid.querySelector('.tile')?.focus(), 60);
}

function renderDrawer(apps) {
  drawerGrid.innerHTML = '';
  $('#drawerTitle').textContent = `${profile().name} apps`;
  $('#drawerCount').textContent = `${apps.length} app${apps.length === 1 ? '' : 's'}`;
  for (const app of apps) {
    const item = document.createElement('div');
    item.className = 'drawer-item';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = app.name;
    item.append(tileFor(app), name);
    drawerGrid.append(item);
  }
}

function needsIcon(app) {
  if (!app.icon) return true;
  const src = app.icon.source;
  if (src === 'custom') return false;
  const stale = app.icon.kind === 'data' && Date.now() - (app.icon.at || 0) > ICON_TTL;
  const oldPipeline = (app.icon.pv || 1) < ICON_PIPELINE;
  // Try Brandfetch once for icons found before a client ID was set.
  // (App Store and site app icons still win, so those don't need it).
  const upgrade = state.settings.brandfetchId && !['brandfetch', 'appstore', 'touch', 'maskable'].includes(src) && !app.bfTriedAt;
  return stale || oldPipeline || upgrade;
}

// Ids of apps kept in a folder widget in this mode: they're shown there, not on the bar.
// App folders hold shortcuts: every app stays on the bar.
const barApps = () => profile().apps;

async function renderDock() {
  const apps = barApps();
  const { barStyle, barCount } = state.settings;
  const drawerMode = barStyle === 'drawer';
  await loadIcons(profile().apps);

  const animate = booted && !switching;
  const fromW = dock.getBoundingClientRect().width;
  const tiles = () => [...track.children, searchEl, continueEl];
  const tileKey = (el) => el.dataset.id || el.id || el.className;
  const before = animate ? measure(tiles(), tileKey) : null;

  dock.classList.toggle('style-drawer', drawerMode);
  dock.style.setProperty('--count', barCount);
  track.innerHTML = '';
  if (!apps.length) {
    const e = document.createElement('div');
    e.className = 'empty';
    e.innerHTML = 'No apps yet. Press <b>+</b> to add some';
    track.append(e);
  }
  for (const app of drawerMode ? apps.slice(0, barCount) : apps) track.append(tileFor(app));
  if (drawerMode) {
    if (apps.length) track.append(drawerButton());
    renderDrawer(apps);
  } else {
    drawerGrid.innerHTML = '';
    setDrawer(false);
  }
  if (!apps.length) setDrawer(false);
  updateArrows();
  if (animate) {
    glideDockWidth(fromW);
    play(before, tiles(), { key: tileKey });
  }
  for (const app of apps) if (!isCalendarApp(app) && needsIcon(app)) queueIcon(app);
}

function refreshTile(app) {
  dock.querySelectorAll(`.tile[data-id="${app.id}"]`).forEach((old) => old.replaceWith(tileFor(app)));
}

/* ---------- icon queue (3 at a time) ---------- */

const queue = [];
let running = 0;
function queueIcon(app, opts = {}) {
  if (inflight.has(app.id)) return;
  inflight.add(app.id);
  dock.querySelectorAll(`.tile[data-id="${app.id}"]`).forEach((t) => t.classList.add('loading'));
  queue.push([app, opts]);
  pump();
}
function pump() {
  while (running < 3 && queue.length) {
    const [app, opts] = queue.shift();
    running++;
    fetchIconFor(app, opts).finally(() => { running--; inflight.delete(app.id); refreshTile(app); pump(); });
  }
}
async function fetchIconFor(app, { skipBrandfetch = false } = {}) {
  const bf = state.settings.brandfetchId;
  const recentMiss = app.bfMissAt && Date.now() - app.bfMissAt < ICON_TTL;
  if (bf) app.bfTriedAt = Date.now();
  try {
    const res = await resolveIcon(app.url, { brandfetchId: bf, skipBrandfetch: skipBrandfetch || recentMiss, name: app.name });
    await applyIcon(app, res);
  } catch (err) {
    note('icon lookup failed for', app.url, err); // it keeps its current icon
  }
}

async function applyIcon(app, res) {
  if (res.kind === 'remote') {
    app.icon = { kind: 'remote', url: res.url, source: res.source, at: Date.now(), pv: ICON_PIPELINE };
    iconCache.delete(app.id);
    await store.remove('icon:' + app.id);
  } else {
    app.icon = { kind: 'data', source: res.source, at: Date.now(), pv: ICON_PIPELINE };
    iconCache.set(app.id, res.dataUrl);
    showIcon(app.id, res.dataUrl);
    await store.set({ ['icon:' + app.id]: res.dataUrl });
  }
  if (res.source === 'brandfetch') delete app.bfMissAt;
  save();
}

/* ---------- carousel scrolling ---------- */

function updateArrows() {
  updateDockArrows(dock, track);
}
track.addEventListener('scroll', updateArrows, { passive: true });
window.addEventListener('resize', () => { updateArrows(); hideTip(); });
const page = () => Math.max(track.clientWidth * 0.8, 120);
$('#arrowL').addEventListener('click', () => track.scrollBy({ left: -page() }));
$('#arrowR').addEventListener('click', () => track.scrollBy({ left: page() }));
track.addEventListener('wheel', (e) => {
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && track.scrollWidth > track.clientWidth) {
    e.preventDefault();
    track.scrollBy({ left: e.deltaY, behavior: 'auto' });
  }
}, { passive: false });

/* ---------- name tooltip ---------- */

function showTip(tile) {
  const app = findApp(tile.dataset.id);
  const label = app ? app.name : tile.getAttribute('aria-label');
  if (!label) return;
  tip.textContent = label;
  const r = tile.getBoundingClientRect();
  const wrap = tip.parentElement.getBoundingClientRect();
  const bar = dock.getBoundingClientRect();
  tip.style.left = (r.left + r.width / 2 - wrap.left) + 'px';
  tip.style.bottom = (wrap.bottom - bar.top + 12) + 'px';
  tip.classList.add('show');
}
const hideTip = () => tip.classList.remove('show');
const barTile = (el) => { const t = el.closest?.('.tile'); return t && !t.closest('.drawer') && !dock.classList.contains('open') ? t : null; };
dock.addEventListener('pointerover', (e) => { const t = barTile(e.target); if (t) showTip(t); else if (e.target.closest('.drawer')) hideTip(); });
dock.addEventListener('pointerout', (e) => { if (!e.relatedTarget || !dock.contains(e.relatedTarget.closest?.('.tile'))) hideTip(); });
dock.addEventListener('focusin', (e) => {
  const t = e.target.closest('.tile');
  if (!t) return;
  if (barTile(t)) showTip(t); else hideTip();
  t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
});
dock.addEventListener('focusout', hideTip);

document.addEventListener('pointerdown', (e) => {
  if (!dock.classList.contains('open')) return;
  if (dock.contains(e.target) || $('#menu').contains(e.target) || document.querySelector('dialog[open]')) return;
  setDrawer(false);
});

/* ---------- keyboard: TV-style left/right ---------- */

function allTiles() { return [...dock.querySelectorAll('.tile')].filter((t) => !t.closest('[inert]')); }
document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]') || !$('#menu').hidden || !$('#engineOverlay').hidden) return;
  if (e.target?.matches?.('input, textarea')) return;
  const open = dock.classList.contains('open');
  if (e.key === 'Escape' && open) { setDrawer(false); $('#drawerBtn')?.focus(); return; }
  if (e.key === 'ArrowUp' && state.settings.barStyle === 'drawer' && !open && dock.contains(document.activeElement)) {
    e.preventDefault(); setDrawer(true, { focus: true }); return;
  }
  const tiles = allTiles();
  const i = tiles.indexOf(document.activeElement);
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    const step = e.key === 'ArrowRight' ? 1 : -1;
    const next = i < 0 ? (step > 0 ? 0 : tiles.length - 1) : Math.min(tiles.length - 1, Math.max(0, i + step));
    tiles[next]?.focus();
  } else if (e.key === 'Delete' && i >= 0 && tiles[i].dataset.id) {
    openEditor(findApp(tiles[i].dataset.id));
  }
});

/* ---------- drag to reorder ---------- */

let dragId = null;
const clearDropMarks = () => dock.querySelectorAll('.drop-before,.drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
dock.addEventListener('dragstart', (e) => {
  const t = e.target.closest('.tile[data-id]');
  if (!t) return;
  dragId = t.dataset.id;
  t.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/uri-list', t.href);
  e.dataTransfer.setData('application/x-app-id', dragId); // lets an app folder widget take it
  hideTip();
});
dock.addEventListener('dragover', (e) => {
  if (!dragId) return;
  const t = e.target.closest('.tile[data-id]');
  e.preventDefault();
  clearDropMarks();
  if (t && t.dataset.id !== dragId) {
    const r = t.getBoundingClientRect();
    t.classList.add(e.clientX < r.left + r.width / 2 ? 'drop-before' : 'drop-after');
  }
  // auto-scroll the bar near its edges
  if (track.contains(e.target)) {
    const tr = track.getBoundingClientRect();
    if (e.clientX < tr.left + 40) track.scrollLeft -= 12;
    else if (e.clientX > tr.right - 40) track.scrollLeft += 12;
  }
});
dock.addEventListener('drop', (e) => {
  if (!dragId) return;
  e.preventDefault();
  const t = dock.querySelector('.drop-before,.drop-after');
  if (t) {
    const apps = profile().apps;
    const from = apps.findIndex((a) => a.id === dragId);
    const [moved] = apps.splice(from, 1);
    let to = apps.findIndex((a) => a.id === t.dataset.id);
    if (t.classList.contains('drop-after')) to++;
    apps.splice(to, 0, moved);
    save();
    renderDock();
  }
});
dock.addEventListener('dragend', () => {
  dragId = null;
  dock.querySelectorAll('.dragging').forEach((x) => x.classList.remove('dragging'));
  clearDropMarks();
});

/* ============================ context menu ============================ */

const menu = $('#menu');
let menuApp = null;
dock.addEventListener('contextmenu', (e) => {
  const t = e.target.closest('.tile[data-id]');
  if (!t) return;
  e.preventDefault();
  menuApp = findApp(t.dataset.id);
  const apps = barApps();
  const idx = apps.indexOf(menuApp);
  menu.querySelector('[data-act="left"]').disabled = idx === 0;
  menu.querySelector('[data-act="right"]').disabled = idx === apps.length - 1;
  const other = state.profiles.find((p) => p.id !== state.activeProfile);
  menu.querySelector('[data-act="swap-mode"]').textContent = `Move to ${other.name}`;
  menu.hidden = false;
  const { innerWidth: W, innerHeight: H } = window;
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = Math.min(e.clientX, W - mw - 8) + 'px';
  menu.style.top = Math.max(8, Math.min(e.clientY - mh, H - mh - 8)) + 'px';
  menu.querySelector('button:not(:disabled)').focus();
  hideTip();
});
const closeMenu = () => { menu.hidden = true; };
document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) closeMenu(); });
window.addEventListener('blur', closeMenu);
menu.addEventListener('click', async (e) => {
  const act = e.target.closest('button')?.dataset.act;
  if (!act || !menuApp) return;
  closeMenu();
  const apps = profile().apps;
  const i = apps.indexOf(menuApp);
  switch (act) {
    case 'open-new': window.open(menuApp.url, '_blank', 'noopener'); break;
    case 'edit': openEditor(menuApp); break;
    case 'refetch':
      if (menuApp.icon?.source === 'custom') menuApp.icon = null;
      delete menuApp.bfMissAt;
      queueIcon(menuApp);
      break;
    case 'left': case 'right': {
      // Swap with the neighbour on the bar (skipping apps tucked in folders).
      const shown = barApps();
      const k = shown.indexOf(menuApp) + (act === 'left' ? -1 : 1);
      const j = apps.indexOf(shown[k]);
      if (j < 0) break;
      [apps[i], apps[j]] = [apps[j], apps[i]];
      save(); await renderDock();
      dock.querySelector(`.tile[data-id="${menuApp.id}"]`)?.focus();
      break;
    }
    case 'swap-mode': {
      const other = state.profiles.find((p) => p.id !== state.activeProfile);
      apps.splice(i, 1);
      other.apps.push(menuApp);
      save(); renderDock();
      break;
    }
    case 'remove': removeApp(menuApp); break;
  }
});

async function removeApp(app) {
  const p = profile();
  p.apps = p.apps.filter((a) => a !== app);
  iconCache.delete(app.id);
  await store.remove('icon:' + app.id);
  save();
  renderDock();
}

/* ============================ add / edit dialog ============================ */

const dlg = $('#appDialog');
const f = {
  title: $('#appTitle'), url: $('#appUrl'), name: $('#appName'),
  prevIcon: $('#previewIcon'), prevName: $('#previewName'), prevSrc: $('#previewSrc'),
  err: $('#appError'), save: $('#appSave'), remove: $('#appRemove'),
  iconUrl: $('#iconUrl'), iconFile: $('#iconFile'), opts: $('.icon-opts'),
};
let draft = null;   // { app (existing or null), url, name, nameTouched, icon:{kind,url|dataUrl,source} }
let lookupSeq = 0;

function setPreview() {
  const img = draft.icon
    ? (draft.icon.kind === 'remote' ? draft.icon.url : draft.icon.dataUrl)
    : null;
  const spin = f.prevIcon.querySelector('.spinner');
  f.prevIcon.querySelectorAll('img').forEach((x) => x.remove());
  if (img) {
    const el = document.createElement('img');
    el.referrerPolicy = 'strict-origin-when-cross-origin';
    el.src = img;
    el.alt = '';
    f.prevIcon.prepend(el);
  }
  spin.hidden = !draft.busy;
  f.prevName.textContent = draft.name || (draft.url ? prettyName(draft.url) : 'New app');
  f.prevSrc.textContent = draft.busy ? 'Finding the best icon…'
    : draft.icon ? `Icon: ${SOURCE_LABEL[draft.icon.source] || draft.icon.source}`
      : 'Paste a link to find its icon';
  f.save.disabled = !!draft.busy || !f.url.value.trim();
}

function showError(msg) {
  f.err.textContent = msg || '';
  f.err.hidden = !msg;
}

function openEditor(app = null) {
  draft = {
    app,
    url: app?.url || '',
    name: app?.name || '',
    nameTouched: !!app,
    icon: app ? (app.icon?.kind === 'remote' ? { ...app.icon } : app.icon ? { ...app.icon, dataUrl: iconCache.get(app.id) } : null) : null,
    busy: false,
  };
  f.title.textContent = app ? 'Edit app' : 'Add an app';
  f.save.textContent = app ? 'Save' : 'Add';
  f.remove.hidden = !app;
  f.url.value = draft.url;
  f.name.value = draft.name;
  f.iconUrl.value = '';
  f.opts.open = false;
  showError('');
  setPreview();
  dlg.showModal();
  (app ? f.name : f.url).focus();
}

async function lookup() {
  let url;
  try { url = normalizeUrl(f.url.value); } catch (e) { if (f.url.value.trim()) showError(e.message); return; }
  showError('');
  if (url === draft.url && draft.icon) return;
  draft.url = url;
  const seq = ++lookupSeq;
  draft.busy = true;
  draft.icon = null;
  if (!draft.nameTouched) { draft.name = prettyName(url); f.name.value = draft.name; }
  setPreview();
  const page = await scanPage(url);
  if (seq !== lookupSeq) return;
  if (!draft.nameTouched && page.name) { draft.name = page.name; f.name.value = page.name; }
  const res = await resolveIcon(url, { brandfetchId: state.settings.brandfetchId, page, name: draft.name });
  if (seq !== lookupSeq) return;
  draft.icon = res;
  draft.busy = false;
  setPreview();
}

let urlTimer;
f.url.addEventListener('input', () => {
  f.save.disabled = !!draft.busy || !f.url.value.trim();
  clearTimeout(urlTimer);
  urlTimer = setTimeout(lookup, 650);
});
f.url.addEventListener('blur', () => { clearTimeout(urlTimer); lookup(); });
f.url.addEventListener('paste', () => { clearTimeout(urlTimer); setTimeout(lookup, 0); });
f.name.addEventListener('input', () => { draft.nameTouched = true; draft.name = f.name.value.trim(); setPreview(); });

async function withBusy(fn) {
  draft.busy = true; setPreview(); showError('');
  const seq = ++lookupSeq;
  try {
    const res = await fn();
    if (seq === lookupSeq) draft.icon = res;
  } catch (e) {
    showError(e.message || 'That image could not be loaded');
  } finally {
    if (seq === lookupSeq) { draft.busy = false; setPreview(); }
  }
}
$('#iconUrlBtn').addEventListener('click', () => withBusy(() => iconFromImageUrl(f.iconUrl.value)));
f.iconUrl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#iconUrlBtn').click(); } });
f.iconFile.addEventListener('change', () => { const file = f.iconFile.files[0]; f.iconFile.value = ''; withBusy(() => iconFromFile(file)); });
$('#iconAutoBtn').addEventListener('click', () => {
  let url;
  try { url = normalizeUrl(f.url.value); } catch (e) { showError(e.message); return; }
  draft.url = url;
  withBusy(() => resolveIcon(url, { brandfetchId: state.settings.brandfetchId, name: draft.name }));
});

$('#appCancel').addEventListener('click', () => { lookupSeq++; dlg.close(); });
f.remove.addEventListener('click', () => { if (draft.app) removeApp(draft.app); dlg.close(); });

$('#appForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  let url;
  try { url = normalizeUrl(f.url.value); } catch (err) { showError(err.message); return; }
  if (draft.busy) return;
  if (!draft.app) requestHostPermission(url);
  const name = (f.name.value.trim() || draft.name || prettyName(url)).slice(0, 28);
  const app = draft.app || { id: uid() };
  app.name = name;
  app.url = url;
  if (draft.icon && (draft.icon.kind === 'remote' || draft.icon.dataUrl)) {
    await applyIcon(app, draft.icon);
  } else {
    app.icon = null; // found in the background after saving
  }
  if (!draft.app) profile().apps.push(app);
  save();
  dlg.close();
  await renderDock();
  const tile = track.querySelector(`[data-id="${app.id}"]`);
  tile?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
});
/* ============================ + menu (apps / widgets) ============================ */

const addSheet = $('#addSheet');
let popSet = 'chill';

function openAddSheet(tab = 'apps') {
  setDrawer(false);
  closeSettings();
  popSet = state.activeProfile === 'work' ? 'work' : 'chill';
  showAddTab(tab);
  renderPopular();
  renderWidgetCards();
  addSheet.showModal();
}
function showAddTab(tab) {
  addSheet.querySelectorAll('#addTabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  addSheet.querySelectorAll('.as-pane').forEach((p) => {
    const was = p.hidden;
    p.hidden = p.dataset.pane !== tab;
    if (was && !p.hidden && !reducedMotion()) p.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' });
  });
}
addSheet.querySelectorAll('#addTabs button').forEach((b) => b.addEventListener('click', () => showAddTab(b.dataset.tab)));
$('#addClose').addEventListener('click', () => addSheet.close());
addSheet.addEventListener('click', (e) => { if (e.target === addSheet) addSheet.close(); }); // click on the backdrop
addSheet.addEventListener('close', () => { quick.seq++; resetQuick(); });

/* ---------- popular-pick icons: found like bar icons, cached briefly ---------- */
// Kept for two weeks then dropped; an icon moves to the app itself once it's added.
let popIcons = null;
let popSaveTimer;
const popQueue = [];
let popRunning = 0;
async function loadPopIcons() {
  if (popIcons) return popIcons;
  const all = (await store.get(POP_KEY))[POP_KEY] || {};
  popIcons = {};
  for (const [host, v] of Object.entries(all)) if (Date.now() - v.at < POP_TTL) popIcons[host] = v;
  if (Object.keys(popIcons).length !== Object.keys(all).length) savePopIcons();
  return popIcons;
}
function savePopIcons() {
  clearTimeout(popSaveTimer);
  popSaveTimer = setTimeout(() => store.set({ [POP_KEY]: popIcons }), 400);
}
const popPending = new Set();
function queuePopIcon(name, url, host) {
  if (popPending.has(host)) return;
  popPending.add(host);
  popQueue.push([name, url, host]);
  pumpPop();
}
function pumpPop() {
  while (popRunning < 3 && popQueue.length) {
    const [name, url, host] = popQueue.shift();
    if (popFresh(popIcons[host])) { popPending.delete(host); continue; }
    popRunning++;
    resolveIcon(url, { brandfetchId: state.settings.brandfetchId, name, withBare: true })
      .then((res) => {
        if (res.source === 'letter') return;
        const { bare, ...icon } = res;
        popIcons[host] = { at: Date.now(), icon, bare: bare || '' };
        savePopIcons();
        const img = $('#popGrid').querySelector(`[data-host="${host}"] img`);
        if (img) { img.src = bare || popSrc(icon); img.parentElement.classList.add('full'); }
      })
      .catch(() => {})
      .finally(() => { popRunning--; popPending.delete(host); pumpPop(); });
  }
}

/* ---------- add a link, right in the sheet ---------- */
const quick = { seq: 0, url: '', icon: null, custom: false, busy: false, nameTouched: false };
const qUrl = $('#asUrl'), qName = $('#asName'), qBtn = $('#asAddBtn'), qIcon = $('#asAddIcon'), qNote = $('#asAddNote');
const ICON_SVG = qIcon.innerHTML;
function drawQuick(note) {
  qIcon.innerHTML = quick.busy && !quick.custom ? '<span class="spinner"></span>' : quick.icon ? '' : ICON_SVG;
  if (quick.icon && !(quick.busy && !quick.custom)) {
    const img = document.createElement('img');
    img.alt = '';
    img.referrerPolicy = 'strict-origin-when-cross-origin';
    img.src = popSrc(quick.icon);
    qIcon.append(img);
  }
  qIcon.classList.toggle('full', !!quick.icon);
  qBtn.disabled = quick.busy || !qUrl.value.trim();
  const text = note || (quick.busy && !quick.custom ? 'Finding an icon…' : '');
  qNote.textContent = text;
  qNote.classList.toggle('error', !!note);
}
function resetQuick() {
  Object.assign(quick, { url: '', icon: null, custom: false, busy: false, nameTouched: false });
  qUrl.value = qName.value = '';
  $('#asIconUrl').value = '';
  closeIconMenu();
  drawQuick();
}
async function withQuick(fn) {
  const seq = ++quick.seq;
  quick.busy = true;
  drawQuick();
  let err = '';
  try {
    const icon = await fn();
    if (seq === quick.seq) { quick.icon = icon; quick.custom = true; }
  } catch (e) {
    err = e.message || 'That image could not be loaded';
  } finally {
    if (seq === quick.seq) { quick.busy = false; drawQuick(err); }
  }
}
async function quickLookup() {
  let url;
  try { url = normalizeUrl(qUrl.value); } catch (e) { if (qUrl.value.trim()) drawQuick(e.message); return; }
  if (url === quick.url && (quick.icon || quick.busy)) return;
  const seq = ++quick.seq;
  quick.url = url;
  quick.busy = !quick.custom;
  if (!quick.custom) quick.icon = null;
  if (!quick.nameTouched) qName.value = prettyName(url);
  drawQuick();
  const page = await scanPage(url);
  if (seq !== quick.seq) return;
  if (!quick.nameTouched && page.name) qName.value = page.name.slice(0, 28);
  const icon = quick.custom ? null : await resolveIcon(url, { brandfetchId: state.settings.brandfetchId, page, name: qName.value });
  if (seq !== quick.seq) return;
  if (!quick.custom && icon) quick.icon = icon;
  quick.busy = false;
  drawQuick();
}
let quickTimer;
qUrl.addEventListener('input', () => {
  qBtn.disabled = quick.busy || !qUrl.value.trim();
  clearTimeout(quickTimer);
  quickTimer = setTimeout(quickLookup, 650);
});
qUrl.addEventListener('paste', () => { clearTimeout(quickTimer); setTimeout(quickLookup, 0); });
qUrl.addEventListener('blur', () => { clearTimeout(quickTimer); quickLookup(); });
qName.addEventListener('input', () => { quick.nameTouched = true; });
const iconMenu = $('#asIconMenu');
function closeIconMenu() {
  iconMenu.hidden = true;
  $('#asIconUrlRow').hidden = true;
  qIcon.setAttribute('aria-expanded', 'false');
}
function openIconMenu() {
  iconMenu.hidden = false;
  qIcon.setAttribute('aria-expanded', 'true');
  // The sheet clips anything past its edge, and the button sits at the bottom, so the menu opens upward.
  const d = addSheet.getBoundingClientRect();
  const b = qIcon.getBoundingClientRect();
  const mw = iconMenu.offsetWidth, mh = iconMenu.offsetHeight;
  iconMenu.style.left = Math.max(8, Math.min(b.left - d.left, d.width - mw - 8)) + 'px';
  const above = b.top - d.top - 6 - mh;
  iconMenu.style.top = (above >= 8 ? above : b.bottom - d.top + 6) + 'px';
}
qIcon.addEventListener('click', () => (iconMenu.hidden ? openIconMenu() : closeIconMenu()));
document.addEventListener('pointerdown', (e) => {
  if (!iconMenu.hidden && !iconMenu.contains(e.target) && !qIcon.contains(e.target)) closeIconMenu();
});
addSheet.addEventListener('cancel', (e) => { if (!iconMenu.hidden) { e.preventDefault(); closeIconMenu(); } });
$('#asIconFileBtn').addEventListener('click', () => { closeIconMenu(); $('#asIconFile').click(); });
$('#asIconFile').addEventListener('change', () => {
  const file = $('#asIconFile').files[0];
  $('#asIconFile').value = '';
  if (file) withQuick(() => iconFromFile(file));
});
$('#asIconLink').addEventListener('click', () => {
  $('#asIconUrlRow').hidden = false;
  openIconMenu();
  $('#asIconUrl').focus();
});
$('#asIconUrlBtn').addEventListener('click', () => {
  closeIconMenu();
  withQuick(() => iconFromImageUrl($('#asIconUrl').value));
});
$('#asIconUrl').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#asIconUrlBtn').click(); } });
$('#asAdd').addEventListener('submit', async (e) => {
  e.preventDefault();
  let url;
  try { url = normalizeUrl(qUrl.value); } catch (err) { drawQuick(err.message); return; }
  if (quick.busy) return;
  requestHostPermission(url);
  const app = { id: uid(), name: (qName.value.trim() || prettyName(url)).slice(0, 28), url, icon: null };
  if (quick.icon && (quick.custom || quick.url === url)) await applyIcon(app, quick.icon);
  profile().apps.push(app);
  save();
  resetQuick();
  drawQuick(`${app.name} added`);
  qNote.classList.remove('error');
  renderPopular();
  await renderDock();
});

async function renderPopular({ fan = false } = {}) {
  const sets = $('#popSets');
  sets.innerHTML = '';
  for (const [id, label] of [['chill', 'Chill picks'], ['work', 'Work picks']]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.textContent = label;
    b.setAttribute('aria-checked', String(popSet === id));
    b.addEventListener('click', () => { if (popSet === id) return; popSet = id; renderPopular({ fan: true }); });
    sets.append(b);
  }
  $('#popTitle').textContent = modesOn() ? `Popular apps · adding to ${profile().name}` : 'Popular apps';
  const have = new Map(profile().apps.map((a) => [hostOf(a.url), a]));
  const cache = await loadPopIcons();
  const grid = $('#popGrid');
  grid.innerHTML = '';
  grid.append(notesPopItem());
  for (const [name, url] of POPULAR[popSet]) {
    const host = hostOf(url);
    const mine = have.get(host);
    const saved = cache[host];
    const hit = saved?.bare ? { kind: 'data', dataUrl: saved.bare }
      : mine?.icon ? { kind: 'remote', url: iconSrc(mine) } : saved?.icon;
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.host = host;
    b.className = 'pop-item' + (have.has(host) ? ' added' : '');
    b.title = have.has(host) ? `Remove ${name} from your bar` : `Add ${name}`;
    b.setAttribute('aria-pressed', String(have.has(host)));
    b.innerHTML = `<span class="pop-icon${hit ? ' full' : ''}"><img alt=""></span><span class="pop-name"></span><span class="pop-tick" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12"><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>`;
    b.querySelector('.pop-name').textContent = name;
    const img = b.querySelector('img');
    img.referrerPolicy = 'strict-origin-when-cross-origin';
    img.src = hit ? popSrc(hit) : `https://www.google.com/s2/favicons?domain=${host}&sz=64`;
    img.onerror = () => { img.onerror = null; img.parentElement.classList.add('full'); img.src = letterTile(name); };
    if (!popFresh(saved)) queuePopIcon(name, url, host);
    b.addEventListener('click', async () => {
      if (b.classList.contains('added')) {
        // Ticked: untick to take it off the bar.
        const p = profile();
        p.apps = p.apps.filter((a) => hostOf(a.url) !== host);
        popAnim(b, false);
        b.classList.remove('added');
        b.title = `Add ${name}`;
        b.setAttribute('aria-pressed', 'false');
        save();
        await renderDock();
        return;
      }
      requestHostPermission(url);
      const app = { id: uid(), name, url, icon: null };
      const cached = popIcons[host]?.icon;
      if (cached) await applyIcon(app, cached);
      profile().apps.push(app);
      popAnim(b, true);
      b.classList.add('added');
      b.title = `Remove ${name} from your bar`;
      b.setAttribute('aria-pressed', 'true');
      save();
      await renderDock();          // without a cached icon it's looked up in the background
    });
    grid.append(b);
  }
  // Switching between Chill and Work picks: the new ones fan in.
  if (fan && !reducedMotion()) [...grid.children].forEach((el, i) => el.animate(
    [{ opacity: 0, transform: 'translateY(10px) scale(.94)' }, { opacity: 1, transform: 'none' }],
    { duration: 380, delay: Math.min(i, 18) * 18, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }));
}

// Adding pops the icon up; removing gives it a little squash.
function popAnim(b, added) {
  if (reducedMotion()) return;
  const icon = b.querySelector('.pop-icon');
  icon.animate(added
    ? [{ transform: 'scale(1)' }, { transform: 'scale(.82)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }]
    : [{ transform: 'scale(1)' }, { transform: 'scale(.86)' }, { transform: 'scale(1)' }],
  { duration: added ? 420 : 300, easing: 'cubic-bezier(.3,1.4,.5,1)' });
}

// "Notes" in the add sheet: ticked when it's on the bar; tap to add it back or take it off.
function notesPopItem() {
  const b = document.createElement('button');
  b.type = 'button';
  const sync = () => {
    const on = profile().apps.some((a) => a.builtin === 'notes');
    b.className = 'pop-item builtin' + (on ? ' added' : '');
    b.title = on ? 'Remove Notes from your bar' : 'Add Notes';
    b.setAttribute('aria-pressed', String(on));
  };
  b.innerHTML = `<span class="pop-icon full"><img alt="" src="${NOTES_ICON}"></span><span class="pop-name">Notes</span><span class="pop-tick" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12"><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>`;
  b.addEventListener('click', async () => {
    const apps = profile().apps;
    const i = apps.findIndex((a) => a.builtin === 'notes');
    if (i >= 0) apps.splice(i, 1); else apps.push(notesApp());
    popAnim(b, i < 0);
    sync();
    save();
    await renderDock();
  });
  sync();
  return b;
}

function renderWidgetCards() {
  const box = $('#widgetCards');
  box.innerHTML = '';
  for (const [type, t] of Object.entries(WIDGET_TYPES)) {
    if (t.extraPack && !state?.settings?.extraWidgetsOn) continue;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'widget-card';
    card.innerHTML = '<span class="wc-name"></span><span class="wc-desc"></span>';
    card.querySelector('.wc-name').textContent = t.name;
    card.querySelector('.wc-desc').textContent = t.description;
    card.addEventListener('click', async () => {
      if (!reducedMotion()) await card.animate([{ transform: 'scale(1)' }, { transform: 'scale(.95)' }, { transform: 'scale(1.02)' }], { duration: 220, easing: 'cubic-bezier(.3,1.4,.5,1)' }).finished.catch(() => {});
      addSheet.close();
      if (state.settings.widgetsShown === false) { state.settings.widgetsShown = true; applyWidgetsShown(); }
      widgets.add(type);
    });
    box.append(card);
  }
}

$('#addBtn').addEventListener('click', () => openAddSheet());

/* ============================ settings ============================ */

const sdlg = $('#settingsDialog');
const ICON = {
  widgets: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="16" height="7" rx="2"/></svg>',
  wallpaper: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18l6-8 4 5 2.5-3L21 18z"/><circle cx="16.5" cy="7" r="1.6"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l4.5 4.5"/></svg>',
  bar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="3" y="14" width="18" height="6" rx="2.5"/><rect x="5" y="4" width="5" height="5" rx="1.5"/><rect x="14" y="4" width="5" height="5" rx="1.5"/></svg>',
  bookmarks: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 4.5h11a1 1 0 0 1 1 1v14.5l-6.5-4-6.5 4V5.5a1 1 0 0 1 1-1z"/></svg>',
  watch: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="3" y="5" width="18" height="12" rx="2.5"/><path d="M10 9l4 2-4 2z" fill="currentColor"/><path d="M8 20h8" stroke-linecap="round"/></svg>',
  weather: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="8.5" cy="8" r="3"/><path d="M8.5 2.5v1M3 8h1M4.6 4.1l.7.7"/><path d="M8 19h9.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.2A2.9 2.9 0 0 0 8 19z"/></svg>',
  modes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="10" rx="5"/><circle cx="16" cy="12" r="3" fill="currentColor"/></svg>',
  about: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r=".6" fill="currentColor"/></svg>',
  sync: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.6-4.5M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5M20 20v-4h-4"/></svg>',
  data: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="6" rx="7" ry="2.8"/><path d="M5 6v6c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6M5 12v6c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-6"/></svg>',
};
const pct = (v) => `${v}%`;
const typeSlider = (key, label, min, max, step, format) => ({
  type: 'slider', key, label, min, max, step, format, onChange: () => applyTypeStyle(),
});

// ---- The settings, by section. Add new settings here. ----
const SETTINGS = [
  {
    id: 'wallpaper',
    title: 'Wallpaper',
    icon: ICON.wallpaper,
    summary: () => `${modesOn() ? profile().name + ': ' : ''}${currentWallRec?.name || BUILTINS[profile().wallpaper]?.name || 'Mountains'}${state.settings.wallBlur ? ' · blurred' : ''}`,
    items: [
      {
        type: 'custom',
        render: (el) => { el.innerHTML = '<div class="s-hint wall-for" id="wallFor"></div><div class="wall-grid" id="wallGrid"></div>'; },
        refresh: () => { $('#wallFor').textContent = modesOn() ? `Wallpaper for ${profile().name} mode` : 'Wallpaper'; renderWallGrid(); },
      },
      {
        type: 'custom',
        render: (el) => {
          // A drop-down: the name and its state; the description and buttons open below it.
          el.innerHTML = `<details class="engine-dd">
            <summary><span class="s-title">3D Wallpaper Engine</span><span class="engine-state" id="engineState"></span>
              <svg class="chev" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M9 6l6 6-6 6"/></svg></summary>
            <div class="engine-body">
              <p class="engine-desc" id="engineSub"></p>
              <div class="engine-progress" id="engineProg" hidden><span></span></div>
              <div class="engine-btns" id="engineActions"></div>
            </div></details>`;
        },
        refresh: () => renderEngineRow(),
      },
      { type: 'slider', key: 'wallBlur', label: 'Wallpaper blur', advanced: true, min: 0, max: 20, step: 1, format: (v) => (+v ? String(v) : 'Off'), onChange: () => applyTypeStyle() },
      {
        type: 'toggle', key: 'wallDaily', label: 'Daily wallpaper rotation',
        hint: 'Cycles through built-in and custom wallpapers once a day for this mode',
        onChange: (v) => { if (v) { profile().wallDailyDay = todayKey(); save(); } },
      },
      {
        type: 'buttons', label: 'Rotation', when: () => !!state.settings.wallDaily,
        hint: 'Jump to the next wallpaper in the rotation now',
        buttons: [{ label: 'Next wallpaper', onClick: () => rotateDailyWallpaper({ force: true }) }],
      },
      {
        type: 'toggle', key: 'videoWallOn', label: 'Allow video wallpapers', advanced: true,
        hint: 'Use muted MP4 or WebM videos from your computer as wallpapers',
        onChange: (v) => {
          if (!v && currentWallRec?.kind === 'video') {
            profile().wallpaper = 'builtin';
            loadClock(); applyTypeStyle(); save();
          }
          applyWallpaper();
          renderWallGrid();
        },
      },
    ],
  },
  {
    id: 'clock',
    title: 'Clock',
    icon: ICON.clock,
    summary: () => (state.settings.clockMini ? 'Small, in the top bar' : `At ${currentClockTop()}% · ${state.settings.clockScale}% size`) + ` · ${state.settings.clock24 ? '24' : '12'}-hour`,
    items: [
      // Everyday: Position, Size, 24-hour time. Advanced adds Weight, Fade, Colour and the rest.
      {
        type: 'slider', label: 'Position', hint: 'Saved with this wallpaper, along with the rest of the clock', min: 2, max: 40, step: 0.5, format: pct,
        get: currentClockTop, set: setClockTop, off: () => !!state.settings.clockMini,
      },
      { ...typeSlider('clockScale', 'Size', 50, 150, 1, pct), off: () => !!state.settings.clockMini },
      { ...typeSlider('clockWeight', 'Weight', 200, 700, 1), advanced: true, off: () => !!state.settings.clockMini },
      {
        type: 'slider', label: 'Fade', hint: 'Fades out toward the bottom, into the scene', advanced: true, min: 0, max: 100, step: 5, format: (v) => (+v ? v + '%' : 'Off'),
        get: () => state.settings.clockFade ?? 0, set: (v) => { state.settings.clockFade = +v; applyClockColor(); save(); },
        off: () => !!state.settings.clockMini,
      },
      { type: 'custom', advanced: true, render: renderClockColors, refresh: (el) => { if (!el.contains(document.activeElement)) renderClockColors(el); } },
      {
        type: 'toggle', key: 'clock24', label: '24-hour time',
        hint: () => (state.settings.clock24 ? 'Like 15:45, here and in widgets and weather' : 'Off: 12-hour, like 3:45 pm, everywhere'),
        onChange: (v) => { setClock24(v); lastMinute = ''; widgets.reset(); },
      },
      {
        type: 'toggle', label: 'Show date', advanced: true, hint: 'The day and date above the time',
        get: () => state.settings.showDate !== false, set: (v) => { state.settings.showDate = v; save(); }, onChange: () => applyTypeStyle(),
      },
      {
        type: 'toggle', key: 'clockMini', label: 'Small, in the top bar', advanced: true,
        hint: 'In line with the mode switch',
        onChange: () => { applyTypeStyle(); settingsUI.refresh(); },
      },
      { type: 'buttons', buttons: [{ label: 'Reset clock', onClick: resetClock }] },
    ],
  },
  {
    id: 'search',
    title: 'Search',
    icon: ICON.search,
    summary: () => (!searchShown() ? (modesOn() ? `Off in ${profile().name}` : 'Off') : `${(ENGINES.find((e) => e.id === state.settings.searchEngine) || ENGINES[0]).name}${state.settings.searchApps === false ? '' : ' · finds your apps too'}`),
    items: [
      {
        type: 'toggle', label: 'Show search bar',
        hint: () => (modesOn() ? `Just for ${profile().name} mode` : ''),
        get: () => searchShown(), set: (v) => { profile().showSearch = v; save(); },
        onChange: () => applySearchOn(),
      },
      {
        type: 'custom', when: () => searchShown(),
        render: (el) => { el.innerHTML = '<div class="s-label"><div class="s-title">Search with</div><div class="s-hint">You can also pick it in the search bar</div></div><select class="s-select" id="engineSelect"></select>'; el.querySelector('select').addEventListener('change', (e) => { state.settings.searchEngine = e.target.value; save(); searchUI.refresh(); settingsUI.refresh(); }); },
        refresh: () => {
          const sel = $('#engineSelect');
          if (!sel.options.length) for (const e of ENGINES) sel.add(new Option(e.name, e.id));
          sel.value = state.settings.searchEngine || 'google';
        },
      },
      {
        type: 'toggle', label: 'Remember last service', advanced: true, when: () => searchShown(),
        hint: () => (state.settings.searchRemember === false ? 'Each new tab starts with the service above' : 'The one you pick in the search bar becomes the default'),
        get: () => state.settings.searchRemember !== false, set: (v) => { state.settings.searchRemember = v; save(); },
      },
      {
        type: 'toggle', label: 'Find my apps', advanced: true, when: () => searchShown(),
        hint: 'Show your apps that match as you type',
        get: () => state.settings.searchApps !== false, set: (v) => { state.settings.searchApps = v; save(); }, onChange: () => searchUI.refresh(),
      },
      {
        type: 'segment', label: 'Open in', advanced: true, when: () => searchShown(),
        options: [{ value: false, label: 'Same tab' }, { value: true, label: 'New tab' }],
        get: () => !!state.settings.searchNewTab, set: (v) => { state.settings.searchNewTab = v; save(); },
      },
      {
        type: 'toggle', label: 'Start typing anywhere', advanced: true, when: () => searchShown(),
        hint: 'Click the page first (Chrome focuses the address bar), then type or press /',
        get: () => state.settings.searchAnywhere !== false, set: (v) => { state.settings.searchAnywhere = v; save(); },
      },
      {
        type: 'toggle', label: 'Keyboard hints', advanced: true, when: () => searchShown(),
        hint: 'The Enter / Shift + Enter line under the search bar',
        get: () => state.settings.searchHints !== false, set: (v) => { state.settings.searchHints = v; save(); }, onChange: () => searchUI.refresh(),
      },
      {
        type: 'toggle', key: 'commandPaletteOn', label: 'Command palette (Ctrl+K)',
        hint: 'Press Ctrl+K (or Cmd+K) to switch modes, open settings, or add widgets',
      },
    ],
  },
  {
    id: 'appbar',
    title: 'App bar',
    icon: ICON.bar,
    summary: () => `${state.settings.barStyle === 'drawer' ? 'Drawer' : 'Bar'} · ${state.settings.barCount} icons · ${state.settings.barScale}% size`,
    items: [
      {
        type: 'segment', key: 'barStyle', label: 'Style',
        hint: () => (state.settings.barStyle === 'drawer' ? 'First apps in the bar, the arrow opens the rest' : 'Scrolls sideways when apps don’t fit'),
        options: [{ value: 'bar', label: 'Bar' }, { value: 'drawer', label: 'Drawer' }],
        onChange: () => renderDock(),
      },
      { type: 'slider', key: 'barScale', label: 'Bar size', min: 70, max: 150, step: 1, format: pct, onChange: () => applyTypeStyle() },
      { type: 'slider', key: 'barCount', label: 'Icons shown', min: 3, max: 16, step: 1, advanced: true, onChange: () => renderDock() },
      {
        type: 'toggle', key: 'appsNewTab', label: 'Open apps in a new tab', advanced: true,
        hint: 'Keeps this page open behind them', onChange: () => { renderDock(); bookmarks.refresh(); },
      },
      {
        type: 'text', key: 'brandfetchId', label: 'Brandfetch client ID', advanced: true,
        placeholder: 'Optional',
        hint: 'Extra icon source. Free ID at developers.brandfetch.com',
        onChange: () => {
          for (const p of state.profiles) for (const a of p.apps) { delete a.bfTriedAt; delete a.bfMissAt; }
          renderDock();
        },
      },
      {
        type: 'buttons', label: 'App icons', hint: 'Look up every icon in this mode again', advanced: true,
        buttons: [{
          label: 'Refresh icons',
          onClick: (btn) => {
            for (const a of profile().apps) { if (a.icon?.source === 'custom') continue; delete a.bfMissAt; queueIcon(a); }
            btn.textContent = 'Refreshing…';
            setTimeout(() => { btn.textContent = 'Refresh icons'; }, 1500);
          },
        }],
      },
      {
        type: 'toggle', label: 'Auto-fill empty dock slots', advanced: true,
        hint: () => `Fills up to ${state.settings.barCount} icons from Chrome ${state.settings.dockAutoFillSource === 'bookmarks' ? 'bookmarks' : 'top sites'} (asks permission)`,
        get: () => !!state.settings.dockAutoFill,
        set: (v) => {
          if (!v) {
            state.settings.dockAutoFill = false;
            save();
            return;
          }
          const perm = state.settings.dockAutoFillSource === 'bookmarks' ? 'bookmarks' : 'topSites';
          const req = requestOptionalPermission(perm);
          state.settings.dockAutoFill = true;
          req.then(async (ok) => {
            if (ok) {
              save();
              await autoFillDock();
            } else {
              state.settings.dockAutoFill = false;
              save();
            }
            if (sdlg.open) settingsUI.refresh();
          });
        },
      },
      {
        type: 'segment', label: 'Auto-fill source', advanced: true, when: () => !!state.settings.dockAutoFill,
        options: [{ value: 'topSites', label: 'Top sites' }, { value: 'bookmarks', label: 'Bookmarks' }],
        get: () => state.settings.dockAutoFillSource || 'topSites',
        set: (v) => {
          const prev = state.settings.dockAutoFillSource || 'topSites';
          if (v === prev) return;
          const perm = v === 'bookmarks' ? 'bookmarks' : 'topSites';
          const req = requestOptionalPermission(perm);
          state.settings.dockAutoFillSource = v;
          req.then(async (ok) => {
            if (ok) {
              save();
              await autoFillDock();
            } else {
              state.settings.dockAutoFillSource = prev;
              save();
            }
            if (sdlg.open) settingsUI.refresh();
          });
        },
      },
      {
        type: 'buttons', label: 'Import bookmarks to dock', advanced: true,
        hint: 'Add links from your Chrome bookmarks bar or an exported bookmarks.html file',
        buttons: [
          {
            label: 'From Chrome',
            onClick: () => {
              const req = requestOptionalPermission('bookmarks');
              req.then((ok) => {
                if (ok) importChromeBookmarksToDock();
                else uiAlert({ title: 'Permission needed', message: 'Allow bookmarks permission to import links from Chrome.' });
              });
            },
          },
          { label: 'HTML file', file: true, accept: '.html,text/html', onFile: importBookmarksHtmlToDock },
        ],
      },
    ],
  },
  {
    id: 'bookmarks',
    title: 'Bookmarks',
    icon: ICON.bookmarks,
    summary: () => (state.settings.bookmarksStrip ? 'Shown at top' : 'Off'),
    items: [
      {
        type: 'toggle', label: 'Show bookmarks bar',
        hint: 'Slim strip at the top so you can hide Chrome’s bookmarks bar (asks for bookmarks permission)',
        get: () => !!state.settings.bookmarksStrip,
        set: (v) => {
          if (!v) {
            state.settings.bookmarksStrip = false;
            save();
            bookmarks.sync(false).then(() => fitTopbar());
            return;
          }
          // Call chrome.permissions.request synchronously inside the toggle click turn.
          const req = bookmarks.enable();
          state.settings.bookmarksStrip = true;
          req.then((ok) => {
            if (ok) {
              save();
              bookmarks.sync(true).then(() => fitTopbar());
            } else {
              state.settings.bookmarksStrip = false;
              save();
              bookmarks.sync(false).then(() => fitTopbar());
            }
            if (sdlg.open) settingsUI.refresh();
          });
        },
      },
      {
        type: 'toggle', key: 'bookmarksOther', label: 'Show “Other bookmarks” in All', advanced: true,
        hint: 'Include Other bookmarks alongside the bookmarks bar in the All panel',
        onChange: () => bookmarks.refresh(),
      },
    ],
  },
  {
    id: 'tabsSaved',
    title: 'Tabs & saved',
    icon: ICON.bookmarks,
    summary: () => {
      const parts = [];
      if (state.settings.tabsPanel) parts.push('Tabs panel');
      if (state.settings.saveMenu) parts.push('Right-click save');
      return parts.length ? parts.join(' · ') : 'Off';
    },
    items: [
      {
        type: 'toggle',
        label: 'Tabs panel (recently closed and open tabs)',
        hint: 'Shows a Tabs button in the top bar for recently closed and open tabs (asks for sessions and tabs)',
        get: () => !!state.settings.tabsPanel,
        set: (v) => {
          if (!v) {
            state.settings.tabsPanel = false;
            save();
            tabsPanel.sync(false).then(() => fitTopbar());
            return;
          }
          // Call chrome.permissions.request synchronously inside the toggle click handler.
          const req = requestTabsPermission();
          state.settings.tabsPanel = true;
          req.then((ok) => {
            if (ok) {
              save();
              tabsPanel.sync(true).then(() => fitTopbar());
            } else {
              state.settings.tabsPanel = false;
              save();
              tabsPanel.sync(false).then(() => fitTopbar());
            }
            if (sdlg.open) settingsUI.refresh();
          });
        },
      },
      {
        type: 'toggle',
        label: 'Right-click menu: Save to BetterTab',
        hint: 'Adds “Save to BetterTab” to Chrome’s right-click menu for pages and links (asks for contextMenus)',
        get: () => !!state.settings.saveMenu,
        set: (v) => {
          if (!v) {
            state.settings.saveMenu = false;
            save();
            chrome.runtime?.sendMessage?.({ type: 'later:menu', on: false }).catch?.(() => {});
            return;
          }
          // Call chrome.permissions.request synchronously inside the toggle click handler.
          const req = requestContextMenuPermission();
          state.settings.saveMenu = true;
          req.then((ok) => {
            state.settings.saveMenu = !!ok;
            save();
            chrome.runtime?.sendMessage?.({ type: 'later:menu', on: !!ok }).catch?.(() => {});
            if (sdlg.open) settingsUI.refresh();
          });
        },
      },
    ],
  },
  {
    id: 'widgets',
    title: 'Widgets',
    icon: ICON.widgets,
    summary: () => (state.settings.widgetsFree ? 'Move freely' : 'Snap to grid') + (state.settings.extraWidgetsOn ? ' · +5 extra' : ''),
    items: [
      {
        type: 'toggle', key: 'extraWidgetsOn', label: 'More widgets',
        hint: 'Adds Countdown, Habit tracker, RSS, Stocks & Crypto, and Now playing to + → Widgets',
        onChange: () => { if (addSheet.open) renderWidgetCards(); },
      },
      {
        type: 'toggle', key: 'widgetsFree', label: 'Move widgets freely', advanced: true,
        hint: () => (state.settings.widgetsFree ? 'Widgets stay exactly where you drop them' : 'Widgets snap to an invisible grid that shows while you move them'),
        onChange: () => widgets.render(),
      },
    ],
  },
  {
    id: 'focus',
    title: 'Focus mode',
    icon: ICON.clock,
    summary: () => (state.settings.focusMode ? 'Blocks distracting sites during Pomodoro' : 'Off'),
    items: [
      {
        type: 'toggle', label: 'Block distracting sites during Pomodoro',
        hint: 'Redirects distracting sites while a Pomodoro focus timer is running',
        get: () => !!state.settings.focusMode,
        set: (v) => {
          state.settings.focusMode = !!v;
          save();
          syncFocusRules(state);
        },
      },
      {
        type: 'custom',
        when: () => !!state.settings.focusMode,
        render(el) {
          el.classList.add('focus-custom');
          const lab = document.createElement('div');
          lab.className = 's-label';
          const title = document.createElement('div');
          title.className = 's-title';
          title.textContent = 'Distracting sites';
          const hint = document.createElement('div');
          hint.className = 's-hint';
          hint.textContent = `Up to ${MAX_SITES} domains. Chrome asks for site access when you add each site.`;
          lab.append(title, hint);

          const addRow = document.createElement('div');
          addRow.className = 'focus-add';
          const input = document.createElement('input');
          input.type = 'text';
          input.className = 's-input';
          input.placeholder = 'e.g. youtube.com';
          input.setAttribute('aria-label', 'Distracting site domain');
          const addBtn = document.createElement('button');
          addBtn.type = 'button';
          addBtn.className = 's-btn';
          addBtn.textContent = 'Add';
          addRow.append(input, addBtn);

          const noteEl = document.createElement('div');
          noteEl.className = 's-hint focus-note';
          noteEl.hidden = true;

          const list = document.createElement('div');
          list.className = 'focus-list';

          const setNote = (msg) => {
            noteEl.textContent = msg || '';
            noteEl.hidden = !msg;
          };

          const drawList = () => {
            list.innerHTML = '';
            const sites = parseBlockedDomains(state.settings.focusSites);
            for (const host of sites) {
              const row = document.createElement('div');
              row.className = 'focus-item';
              const name = document.createElement('span');
              name.className = 'focus-host';
              name.textContent = host;
              const rm = document.createElement('button');
              rm.type = 'button';
              rm.className = 's-btn s-btn-ghost';
              rm.textContent = 'Remove';
              rm.setAttribute('aria-label', `Remove ${host}`);
              rm.addEventListener('click', () => {
                const next = parseBlockedDomains(state.settings.focusSites).filter((s) => s !== host);
                state.settings.focusSites = next;
                setNote('');
                save();
                syncFocusRules(state);
                removeSitePermission(host, next);
                drawList();
              });
              row.append(name, rm);
              list.append(row);
            }
          };

          const onAdd = () => {
            setNote('');
            const host = normalizeBlockedHost(input.value);
            if (!host) {
              setNote('Enter a valid domain like youtube.com (chrome:// and extension pages cannot be blocked).');
              return;
            }
            const cur = parseBlockedDomains(state.settings.focusSites);
            if (cur.includes(host)) {
              setNote(`${host} is already in the list.`);
              return;
            }
            if (cur.length >= MAX_SITES) {
              setNote(`Maximum of ${MAX_SITES} distracting sites reached.`);
              return;
            }
            // Request host access synchronously inside the click handler (no await before it).
            const req = requestSitePermission(host);
            req.then((ok) => {
              if (!ok) {
                setNote(`Site access for ${host} was denied, so it was not added.`);
                return;
              }
              const next = [...parseBlockedDomains(state.settings.focusSites), host].slice(0, MAX_SITES);
              state.settings.focusSites = next;
              input.value = '';
              save();
              syncFocusRules(state);
              drawList();
            });
          };

          addBtn.addEventListener('click', onAdd);
          input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); onAdd(); }
          });

          el.append(lab, addRow, noteEl, list);
          el._drawFocusList = drawList;
          drawList();
        },
        refresh(el) {
          el._drawFocusList?.();
        },
      },
    ],
  },
  {
    id: 'watching',
    title: 'Keep watching',
    icon: ICON.watch,
    summary: () => {
      if (!watchShown()) return modesOn() ? `Off in ${profile().name}` : 'Off';
      const on = WATCH_SERVICES.filter((svc) => state.settings[svc.setting] !== false).map((svc) => svc.name);
      return on.length ? on.join(', ') : 'Off';
    },
    items: [
      {
        type: 'toggle', label: 'Show Keep watching',
        hint: () => (modesOn() ? `Just for ${profile().name} mode` : 'Pick up shows where you left off'),
        get: () => watchShown(),
        set: (v) => {
          // Keep watching takes room from the bottom of the widget area: refuse while widgets fill it.
          if (v && !roomForWatch()) {
            uiAlert({ title: 'No room for Keep watching', message: 'Your widgets fill the space Keep watching needs. Remove some widgets to turn on Keep watching.' });
            return;
          }
          profile().showWatch = v; save();
        },
        onChange: () => renderContinue(),
      },
    ].concat(WATCH_SERVICES.map((svc) => ({
      type: 'toggle', key: svc.setting, label: svc.name, advanced: true, when: () => watchShown(),
      hint: {
        prime: 'Your last show with time left',
        netflix: 'Artwork appears once you’ve browsed Netflix in this browser',
        hotstar: 'Best effort: JioHotstar’s pages change often',
      }[svc.id],
      onChange: async (on) => { if (!on) await store.remove(watchKey(svc.id)); renderContinue(); },
    }))),
  },
  {
    id: 'weather',
    title: 'Weather',
    icon: ICON.weather,
    summary: () => (state.settings.weatherOn
      ? `${state.settings.weatherUnit === 'fahrenheit' ? '°F' : '°C'} · ${locName() || 'No location set'}`
      : 'Off'),
    items: [
      { type: 'toggle', key: 'weatherOn', label: 'Show weather', hint: () => (state.settings.weatherOn && !state.settings.weatherLoc ? 'Choose a location below to see it' : 'Next to the date'), onChange: () => { refreshWeather(true); settingsUI.refresh(); } },
      {
        type: 'segment', key: 'weatherUnit', label: 'Units',
        options: [{ value: 'celsius', label: '°C' }, { value: 'fahrenheit', label: '°F' }],
        onChange: () => refreshWeather(true),
      },
      { type: 'custom', render: renderLocationRow, refresh: refreshLocationRow },
    ],
  },
  {
    id: 'modes',
    title: 'Modes',
    icon: ICON.modes,
    summary: () => {
      if (!modesOn()) return 'One mode';
      const n = state.profiles.length;
      return `${n} modes · ${state.settings.splitModes ? 'separate setups' : 'shared setup'}`;
    },
    items: [
      {
        type: 'toggle', key: 'modesOn', label: 'Mode switcher',
        hint: () => (modesOn() ? 'Switch between Chill, Work and any extra modes from the top left' : `Off: one mode, using your ${profile().name} apps and wallpaper`),
        onChange: () => { renderProfiles(); syncAdvanced(); renderContinue(); applyWallpaper(); },
      },
      {
        type: 'custom', advanced: true, when: modesOn,
        render: (el) => { el.innerHTML = '<div class="s-label"><div class="s-title">Extra modes</div><div class="s-hint">Up to 5 modes in total, each with its own apps, wallpaper and widgets</div></div><div class="mode-list" id="modeList"></div>'; },
        refresh: renderModeList,
      },
      {
        type: 'toggle', label: 'Separate setups', advanced: true, when: modesOn,
        hint: 'Each mode keeps its own app bar, weather and night mode. Wallpapers and the clock are always separate.',
        get: () => !!state.settings.splitModes,
        set: (v) => { setSplitModes(v); syncAdvanced(); },
      },
      {
        type: 'group',
        label: 'Schedule',
        when: () => modesOn() && state.profiles.length > 1,
        items: [
          {
            type: 'toggle', key: 'scheduleOn', label: 'Switch modes automatically',
            hint: 'Automatically switch modes by time of day unless you pick one manually',
            onChange: () => { clearScheduleOverride(); evaluateSchedule(); },
          },
          {
            type: 'custom',
            when: () => !!state.settings.scheduleOn,
            render(el) {
              el.classList.add('sched-custom');
              const DAY_LABELS = [
                [1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun'],
              ];
              const list = document.createElement('div');
              list.className = 'sched-list';
              const errEl = document.createElement('div');
              errEl.className = 's-hint sched-err';
              errEl.hidden = true;
              const addBtn = document.createElement('button');
              addBtn.type = 'button';
              addBtn.className = 's-btn';
              addBtn.textContent = '+ Add rule';

              const setErr = (msg) => {
                errEl.textContent = msg || '';
                errEl.hidden = !msg;
              };

              const draw = () => {
                list.innerHTML = '';
                const rules = Array.isArray(state.settings.scheduleRules) ? state.settings.scheduleRules : [];
                const validIds = new Set(state.profiles.map((p) => p.id));

                rules.forEach((rule, idx) => {
                  const card = document.createElement('div');
                  card.className = 'sched-rule';

                  const top = document.createElement('div');
                  top.className = 'sched-row';
                  const daysWrap = document.createElement('div');
                  daysWrap.className = 'sched-days';

                  for (const [dayNum, dayLabel] of DAY_LABELS) {
                    const chip = document.createElement('button');
                    chip.type = 'button';
                    chip.className = 'sched-day';
                    const active = Array.isArray(rule.days) && rule.days.includes(dayNum);
                    chip.setAttribute('aria-pressed', String(active));
                    chip.textContent = dayLabel;
                    chip.addEventListener('click', () => {
                      const nextDays = active
                        ? rule.days.filter((d) => d !== dayNum)
                        : [...(rule.days || []), dayNum];
                      const candidate = { ...rule, days: nextDays };
                      if (!isValidScheduleRule(candidate, validIds)) {
                        setErr('Pick at least one day for each rule.');
                        return;
                      }
                      setErr('');
                      state.settings.scheduleRules[idx] = candidate;
                      save();
                      clearScheduleOverride();
                      evaluateSchedule();
                      settingsUI.refresh();
                    });
                    daysWrap.append(chip);
                  }

                  const rmBtn = document.createElement('button');
                  rmBtn.type = 'button';
                  rmBtn.className = 's-btn s-btn-ghost';
                  rmBtn.textContent = '×';
                  rmBtn.setAttribute('aria-label', 'Remove schedule rule');
                  rmBtn.addEventListener('click', () => {
                    setErr('');
                    state.settings.scheduleRules = rules.filter((_, i) => i !== idx);
                    save();
                    clearScheduleOverride();
                    evaluateSchedule();
                    settingsUI.refresh();
                  });
                  top.append(daysWrap, rmBtn);

                  const bottom = document.createElement('div');
                  bottom.className = 'sched-row';
                  const startIn = document.createElement('input');
                  startIn.type = 'time';
                  startIn.className = 's-input sched-time';
                  startIn.value = rule.start || '09:00';
                  startIn.setAttribute('aria-label', 'Start time');

                  const toSpan = document.createElement('span');
                  toSpan.className = 's-hint';
                  toSpan.textContent = 'to';

                  const endIn = document.createElement('input');
                  endIn.type = 'time';
                  endIn.className = 's-input sched-time';
                  endIn.value = rule.end || '18:00';
                  endIn.setAttribute('aria-label', 'End time');

                  const modeSel = document.createElement('select');
                  modeSel.className = 's-input sched-mode';
                  modeSel.setAttribute('aria-label', 'Mode');
                  for (const p of state.profiles) {
                    const opt = document.createElement('option');
                    opt.value = p.id;
                    opt.textContent = p.name;
                    modeSel.append(opt);
                  }
                  modeSel.value = validIds.has(rule.mode) ? rule.mode : state.profiles[0].id;

                  const commitEdit = () => {
                    const candidate = {
                      ...rule,
                      start: startIn.value,
                      end: endIn.value,
                      mode: modeSel.value,
                    };
                    if (!isValidScheduleRule(candidate, validIds)) {
                      setErr('Start and end times must be different.');
                      startIn.value = rule.start;
                      endIn.value = rule.end;
                      return;
                    }
                    setErr('');
                    state.settings.scheduleRules[idx] = candidate;
                    save();
                    clearScheduleOverride();
                    evaluateSchedule();
                    settingsUI.refresh();
                  };
                  startIn.addEventListener('change', commitEdit);
                  endIn.addEventListener('change', commitEdit);
                  modeSel.addEventListener('change', commitEdit);

                  bottom.append(startIn, toSpan, endIn, modeSel);
                  card.append(top, bottom);
                  list.append(card);
                });

                addBtn.disabled = rules.length >= MAX_SCHEDULE_RULES;
                addBtn.hidden = rules.length >= MAX_SCHEDULE_RULES;
              };

              addBtn.addEventListener('click', () => {
                setErr('');
                const cur = Array.isArray(state.settings.scheduleRules) ? state.settings.scheduleRules : [];
                if (cur.length >= MAX_SCHEDULE_RULES) return;
                const work = state.profiles.find((p) => p.id === 'work') || state.profiles[1] || state.profiles[0];
                const nextRule = {
                  id: 'sr_' + Math.random().toString(36).slice(2, 8),
                  days: [1, 2, 3, 4, 5],
                  start: '09:00',
                  end: '18:00',
                  mode: work.id,
                };
                state.settings.scheduleRules = [...cur, nextRule];
                save();
                clearScheduleOverride();
                evaluateSchedule();
                settingsUI.refresh();
              });

              el.append(list, errEl, addBtn);
              el._drawSched = draw;
              draw();
            },
            refresh(el) {
              el._drawSched?.();
            },
          },
          {
            type: 'custom',
            when: () => !!state.settings.scheduleOn,
            render(el) {
              const lab = document.createElement('div');
              lab.className = 's-label';
              const t = document.createElement('div');
              t.className = 's-title';
              t.textContent = 'Otherwise use';
              lab.append(t);
              const sel = document.createElement('select');
              sel.className = 's-input sched-default';
              sel.setAttribute('aria-label', 'Otherwise use mode');
              sel.addEventListener('change', () => {
                state.settings.scheduleDefault = sel.value;
                save();
                clearScheduleOverride();
                evaluateSchedule();
                settingsUI.refresh();
              });
              const fill = () => {
                sel.innerHTML = '';
                for (const p of state.profiles) {
                  const opt = document.createElement('option');
                  opt.value = p.id;
                  opt.textContent = p.name;
                  sel.append(opt);
                }
                const valid = state.profiles.some((p) => p.id === state.settings.scheduleDefault);
                sel.value = valid ? state.settings.scheduleDefault : state.profiles[0].id;
              };
              el.append(lab, sel);
              el._fillDefault = fill;
              fill();
            },
            refresh(el) {
              el._fillDefault?.();
            },
          },
          {
            type: 'custom',
            when: () => !!state.settings.scheduleOn,
            render(el) {
              const hint = document.createElement('div');
              hint.className = 's-hint';
              const update = () => {
                const res = scheduleInfo();
                const name = state.profiles.find((p) => p.id === res.mode)?.name || res.mode;
                hint.textContent = res.until ? `Active schedule: ${name} until ${res.until}` : `Active schedule: ${name} (default)`;
              };
              el.append(hint);
              el._updateHint = update;
              update();
            },
            refresh(el) {
              el._updateHint?.();
            },
          },
        ],
      },
    ],
  },
  {
    id: 'sync',
    title: 'Sync',
    icon: ICON.sync,
    summary: () => {
      if (!sync.supported()) return 'Chrome extension only';
      if (!state.settings.syncEnabled) return 'Off';
      return sync.status() === 'quota' ? 'Local fallback (quota full)' : 'On · apps, modes & settings';
    },
    items: [
      {
        type: 'toggle', label: 'Sync across browsers',
        hint: () => {
          if (!sync.supported()) return 'Works when loaded as a Chrome extension';
          if (sync.status() === 'quota') return 'Sync storage is full, so changes are saved locally only';
          return 'Syncs your apps, modes and settings via Chrome. Tokens, notes and wallpapers stay on this device';
        },
        get: () => !!state.settings.syncEnabled,
        set: (v) => {
          state.settings.syncEnabled = v;
          if (!v) {
            sync.disable();
            save();
            return;
          }
          if (!sync.supported()) {
            state.settings.syncEnabled = false;
            uiAlert({ title: 'Sync unavailable', message: 'Chrome sync is available when BetterTab runs as a Chrome extension.' });
            return;
          }
          save();
          sync.enable(state, {
            askMerge: () => uiConfirm({
              title: 'Synced setup found',
              message: 'Another browser already synced BetterTab apps, modes and settings. Load that setup here, or overwrite it with this browser?',
              confirmLabel: 'Load synced setup',
              cancelLabel: 'Keep this browser',
            }),
          }).then(async (res) => {
            if (res?.remote) await applySyncedState(res.remote);
            if (sdlg.open) settingsUI.refresh();
          });
        },
      },
      {
        type: 'buttons', label: 'Manual sync', advanced: true, when: () => !!state.settings.syncEnabled && sync.supported(),
        hint: 'Push your apps, modes and settings to Chrome sync now',
        buttons: [{
          label: 'Sync now',
          onClick: async (btn) => {
            btn.disabled = true;
            btn.textContent = 'Syncing…';
            const ok = await sync.pushNow(state);
            btn.disabled = false;
            btn.textContent = ok ? 'Synced' : 'Local only';
            if (sdlg.open) settingsUI.refresh();
            setTimeout(() => { if (btn.isConnected) btn.textContent = 'Sync now'; }, 1500);
          },
        }],
      },
    ],
  },
  {
    id: 'data',
    title: 'Backup',
    icon: ICON.data,
    advanced: true,
    summary: () => 'Save or restore your apps and settings',
    items: [
      {
        type: 'toggle', key: 'backupWallpapers', label: 'Include custom wallpapers',
        hint: 'Adds your uploaded and 3D wallpapers to exported backup files (makes the file larger)',
      },
      {
        type: 'toggle', key: 'backupLater', label: 'Include saved links',
        hint: 'Includes your Saved widget links in exported backup files',
      },
      {
        type: 'buttons', label: 'Backup file',
        hint: () => backupHint || (state.settings.backupWallpapers ? 'Apps, modes, settings and custom wallpapers' : 'Apps, modes and settings (not wallpapers)'),
        buttons: [
          { label: 'Export', onClick: exportBackup },
          { label: 'Import', file: true, accept: 'application/json', onFile: importBackup },
        ],
      },
      {
        type: 'buttons', label: 'Start over', hint: 'Apps, modes, widgets, notes, wallpapers and settings',
        buttons: [{ label: 'Reset everything', kind: 'danger-ghost', onClick: resetEverything }],
      },
    ],
  },
  {
    id: 'about',
    title: 'About',
    icon: ICON.about,
    summary: () => `BetterTab ${appVersion}${updateFound ? ` · ${updateFound.version} is out` : ''}`,
    items: [
      {
        type: 'toggle', key: 'updateCheck', label: 'Tell me about new versions',
        hint: 'Checks GitHub once a day and shows a small notice',
        onChange: (v) => { if (v) showUpdate(); else hideUpdate(); },
      },
      {
        type: 'buttons', label: 'Updates', hint: () => updateHint,
        buttons: [
          { label: 'Check now', onClick: async () => {
            updateHint = 'Checking…'; settingsUI.refresh();
            try {
              updateFound = await checkForUpdate({ force: true, ignoreDismissed: true });
              updateHint = updateFound ? `BetterTab ${updateFound.version} is out` : `You have the latest version (${appVersion})`;
              if (updateFound) showUpdate({ again: true });
            } catch { updateHint = 'Couldn’t reach GitHub. Try again later.'; }
            settingsUI.refresh();
          } },
          { label: 'Releases', onClick: () => window.open(`https://github.com/${REPO}/releases`, '_blank', 'noopener') },
        ],
      },
      {
        type: 'buttons', label: 'Install here', when: () => canUpdateInPlace() && REPO !== UPSTREAM_REPO,
        hint: () => (updateFolder ? `Updates install into your “${updateFolder}” folder. Update now installs the latest version from GitHub.` : 'Update now installs the latest version from GitHub. The first time, it asks for the folder BetterTab is installed in.'),
        buttons: [
          { label: 'Update now', kind: 'primary', onClick: async () => {
            try { updateFound = await checkForUpdate({ force: true, ignoreDismissed: true }); } catch { updateFound = null; }
            if (!updateFound) { updateHint = `You have the latest version (${appVersion})`; settingsUI.refresh(); return; }
            showUpdate({ again: true });
            await runUpdate(updateFound, $('#updNote'), null);
          } },
          { label: 'Forget folder', onClick: async () => { await forgetFolder(); updateFolder = ''; settingsUI.refresh(); } },
        ],
      },
    ],
  },
];

let settingsUI = { refresh() {} };

function setClockTop(v) {
  applyClockTop(v);
  const p = profile();
  const id = wallKey(p);
  p.wallClocks = { ...p.wallClocks, [id]: { ...p.wallClocks?.[id], top: v } };
  save();
}

/** Settings → Clock → Reset: everything in the section back to how it starts, for this mode.
    Position and fade go back to what the current wallpaper comes with. */
async function resetClock() {
  if (!(await uiConfirm({ title: 'Reset the clock?', message: 'Position, size, weight, fade, colour, 24-hour time, date and small clock go back to how they started.', confirmLabel: 'Reset' }))) return;
  const st = state.settings, p = profile();
  const id = wallKey(p);
  for (const k of ['clockScale', 'clockWeight', 'clockColor', 'clockCustom', 'clockMini', 'clock24']) st[k] = DEFAULT_SETTINGS[k];
  delete st.showDate;
  st.clockFade = BUILTINS[id]?.clockFade ?? currentWallRec?.clockFade ?? 0;
  if (p.wallClocks?.[id]) delete p.wallClocks[id].top;
  stashClock();
  setClock24(st.clock24); lastMinute = '';
  applyTypeStyle(); applyClockTop();
  save(); widgets.reset(); settingsUI.refresh();
}

let backupHint = '';
async function exportBackup(btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'Exporting…'; }
  backupHint = state.settings.backupWallpapers
    ? 'Exporting custom wallpapers — this may take a moment…'
    : 'Preparing backup…';
  if (sdlg.open) settingsUI.refresh();
  try {
    const all = await store.getAll();
    for (const k of Object.keys(all)) if (/^(pinterest|gitlab|jira|gacc|upd):/.test(k) || k === POP_KEY) delete all[k]; // sign-in and caches stay on this computer
    if (state.settings.backupLater === false) delete all[LATER_KEY];
    // The Events widget's calendar link is a secret address (anyone with it can read the calendar):
    // it stays on this computer too. After a restore, the widget asks to connect again.
    for (const p of all.state?.profiles || []) {
      for (const w of p.widgets || []) if (w.type === 'agenda' && w.data?.url) { w.data = { ...w.data }; delete w.data.url; }
    }
    const wallpapers = state.settings.backupWallpapers
      ? await exportWallpapers((i, total) => {
        backupHint = `Exporting wallpaper ${i} of ${total} — this may take a moment…`;
        if (sdlg.open) settingsUI.refresh();
      })
      : [];
    const payload = { betterTab: 1, ...all, ...(wallpapers.length ? { wallpapers } : {}) };
    const json = JSON.stringify(payload, null, 1);
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'bettertab-backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (err) {
    note('backup export failed', err);
    uiAlert({
      title: 'Couldn’t export backup',
      message: 'The backup couldn’t be created (it may be too large). Try turning off “Include custom wallpapers” and exporting again.',
    });
  } finally {
    backupHint = '';
    if (btn) { btn.disabled = false; btn.textContent = 'Export'; }
    if (sdlg.open) settingsUI.refresh();
  }
}
async function resetEverything() {
  if (!(await uiConfirm({
    title: 'Reset everything?',
    message: 'BetterTab goes back to brand new. Apps, modes, widgets, notes, wallpapers and settings are removed. This can’t be undone.',
    confirmLabel: 'Reset everything',
    danger: true,
  }))) return;
  clearTimeout(saveTimer);
  selfWrite = true;
  await store.clear();
  await clearWallpapers().catch(() => {});
  await removeEngine().catch(() => {});
  location.reload();
}
async function importBackup(file) {
  try {
    const parsed = parseBackupJson(await file.text(), { includeLater: state?.settings?.backupLater !== false });
    if (!parsed.ok) throw new Error(parsed.error);
    const { data, wallpapers } = parsed;
    if (wallpapers?.length) await importWallpapers(wallpapers);
    await store.set(data);
    location.reload();
  } catch (err) {
    note('backup import failed', err);
    uiAlert({ title: 'Can’t import this file', message: 'That file isn’t a backup from this new tab page. Choose a file made with Export.' });
  }
}

function initSettings() {
  settingsUI = buildSettings($('#settingsBody'), SETTINGS, {
    settings: () => state.settings,
    save,
    openSections: () => [],
    setOpenSections: () => {},
  });
  syncAdvanced();
}
function syncAdvanced() {
  $('#showAdvanced').checked = !!state.settings.showAdvanced;
  sdlg.classList.toggle('show-adv', !!state.settings.showAdvanced);
  // With separate setups, show which mode's settings are being edited.
  const chip = $('#spMode');
  chip.hidden = !state.settings.splitModes || !modesOn();
  chip.textContent = `${profile().name} mode`;
}
$('#showAdvanced').addEventListener('change', () => {
  state.settings.showAdvanced = $('#showAdvanced').checked;
  save(); syncAdvanced();
});

/* open / close: slides in from the right, slides back out; outside click closes */
function openSettings(sectionId = null) {
  if (!sdlg.open) {
    setDrawer(false);
    settingsUI.refresh();
    sdlg.show();
    requestAnimationFrame(() => requestAnimationFrame(() => sdlg.classList.add('in')));
  }
  if (sectionId) {
    const sec = sdlg.querySelector(`.s-section[data-id="${CSS.escape(sectionId)}"]`);
    if (sec) {
      if (sec.classList.contains('adv') && !state.settings.showAdvanced) {
        state.settings.showAdvanced = true;
        save();
        syncAdvanced();
      }
      if (!sec.classList.contains('open')) sec.querySelector('.s-head')?.click();
      sec.scrollIntoView({ block: 'nearest' });
    }
  }
}
function closeSettings() {
  if (!sdlg.open || !sdlg.classList.contains('in')) return;
  sdlg.classList.remove('in');
  const done = () => { if (!sdlg.classList.contains('in')) sdlg.close(); };
  sdlg.addEventListener('transitionend', done, { once: true });
  setTimeout(done, 480);
}
$('#settingsBtn').addEventListener('click', () => (sdlg.open && sdlg.classList.contains('in') ? closeSettings() : openSettings()));
$('#settingsClose').addEventListener('click', closeSettings);
document.addEventListener('pointerdown', (e) => {
  if (!sdlg.open) return;
  const t = e.target;
  if (sdlg.contains(t) || t.closest('#settingsBtn') || t.closest('dialog[open]:not(#settingsDialog)') || t.closest('#menu')) return;
  if (!$('#engineOverlay').hidden) return;
  closeSettings();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sdlg.open && !document.querySelector('dialog[open]:not(#settingsDialog)')) closeSettings(); });

function renderModeList() {
  const box = $('#modeList');
  if (!box) return;
  box.innerHTML = '';
  for (const p of state.profiles.filter((x) => !modeMeta(x.id))) {
    const row = document.createElement('div');
    row.className = 'mode-row';
    const input = document.createElement('input');
    input.type = 'text'; input.className = 's-input'; input.maxLength = 16; input.value = p.name;
    input.setAttribute('aria-label', 'Mode name');
    input.addEventListener('change', () => { p.name = input.value.trim() || 'Mode'; save(); renderProfiles(); settingsUI.refresh(); });
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'btn sm danger-ghost'; del.textContent = 'Delete';
    del.addEventListener('click', async () => {
      if (!(await uiConfirm({ title: `Delete “${p.name}”?`, message: `${p.apps.length ? `Its ${p.apps.length} app${p.apps.length === 1 ? '' : 's'} and widgets are` : 'Its widgets are'} deleted too. Your other modes aren’t affected.`, confirmLabel: 'Delete mode', danger: true }))) return;
      if (state.activeProfile === p.id) await switchMode('chill');
      state.profiles = state.profiles.filter((x) => x !== p);
      delete state.modeSettings?.[p.id];
      await store.remove(p.apps.map((a) => 'icon:' + a.id));
      save(); renderProfiles(); settingsUI.refresh();
    });
    row.append(input, del);
    box.append(row);
  }
  const add = document.createElement('button');
  add.type = 'button'; add.className = 'btn sm ghost';
  const full = state.profiles.length >= MAX_MODES;
  add.textContent = full ? 'You have 5 modes' : 'Add a mode';
  add.disabled = full;
  add.addEventListener('click', () => {
    const id = 'm_' + uid();
    const n = state.profiles.length + 1;
    state.profiles.push({ id, name: `Mode ${n}`, apps: [], wallpaper: 'builtin', widgets: [] });
    if (state.settings.splitModes) state.modeSettings[id] = { ...state.settings };
    save(); renderProfiles(); settingsUI.refresh();
    box.querySelector('.mode-row:last-of-type input')?.select();
  });
  box.append(add);
}

/* ============================ wallpaper ============================ */

let currentWallRec = null;    // the saved record of the wallpaper on screen (null = built-in)

// The mode's own position, else the one saved with its wallpaper.
function currentClockTop() {
  const p = profile();
  const id = wallKey(p);
  const own = p.wallClocks?.[id]?.top;
  if (own != null) return own;
  if (!BUILTINS[id] && currentWallRec) return currentWallRec.clockTop ?? DEFAULT_CLOCK_TOP;
  const b = BUILTINS[id];
  if (b?.clockTop != null) return b.clockTop;
  if (id === 'builtin' && state.settings.builtinClockTop != null) return state.settings.builtinClockTop;
  return DEFAULT_CLOCK_TOP;
}
// A wallpaper you haven't adjusted yet uses the fade it was saved with.
function tuneUnsavedWallClock() {
  const p = profile();
  const id = wallKey(p);
  if (p.wallClocks?.[id] || !currentWallRec || currentWallRec.clockFade == null) return;
  state.settings.clockFade = currentWallRec.clockFade;
  applyClockColor();
}
// The clock's spot is a % of the wallpaper's height, not the window's. The wallpaper fills the
// window and is cropped to fit, so on a wider or taller screen (a 16:10 laptop vs a 16:9 monitor)
// the hills land at a different height in the window. Measuring from the picture keeps the clock
// in the same place in the scene on every screen, and its size follows the picture too.
function activeWallMedia() {
  if (currentWallRec?.kind === 'video' && !wallVid.hidden && wallVid.videoWidth) {
    return { el: wallVid, w: wallVid.videoWidth, h: wallVid.videoHeight };
  }
  return { el: wallBg, w: wallBg.naturalWidth, h: wallBg.naturalHeight };
}

function applyClockTop(v = currentClockTop()) {
  applyClockTopTo(v, activeWallMedia());
}
addEventListener('resize', () => applyClockTop());
const wallBg = $('#wallBg'), wallFg = $('#wallFg'), wallVid = $('#wallVid');
let shownWall = null;
let wallUrls = [];

const loadImg = (el, src) => new Promise((resolve) => {
  el.onload = () => resolve(); el.onerror = () => resolve();
  el.src = src;
});

const loadVid = (el, src) => new Promise((resolve) => {
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(t);
    if (!reducedMotion() && !document.hidden) el.play().catch(() => {});
    else el.pause();
    resolve();
  };
  const t = setTimeout(finish, 4000);
  el.onloadeddata = finish;
  el.onerror = finish;
  el.src = src;
  el.load();
});

document.addEventListener('visibilitychange', () => {
  if (!wallVid || wallVid.hidden) return;
  if (document.hidden || reducedMotion()) wallVid.pause();
  else wallVid.play().catch(() => {});
});
matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => {
  if (!wallVid || wallVid.hidden) return;
  if (reducedMotion()) wallVid.pause();
  else if (!document.hidden) wallVid.play().catch(() => {});
});

// Text that sits right on the wallpaper (date, clock, "Keep watching") turns dark when the
// picture behind it is light, so it stays readable on a white or pale wallpaper.
function readWallBrightness() {
  try {
    const W = 96, H = Math.max(24, Math.round(96 * innerHeight / innerWidth));
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    // Same crop as the page: cover, centred at 50% 42%.
    const { el: srcEl, w: iw, h: ih } = activeWallMedia();
    if (!iw || !ih) return;
    const k = Math.max(W / iw, H / ih), dw = iw * k, dh = ih * k;
    g.drawImage(srcEl, (W - dw) * 0.5, (H - dh) * 0.42, dw, dh);
    if (!wallFg.classList.contains('none') && wallFg.naturalWidth) g.drawImage(wallFg, (W - dw) * 0.5, (H - dh) * 0.42, dw, dh);
    const band = (y0, y1, x0 = 0.2, x1 = 0.8) => {
      const d = g.getImageData(Math.round(W * x0), Math.round(H * y0), Math.max(1, Math.round(W * (x1 - x0))), Math.max(1, Math.round(H * (y1 - y0)))).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
      return sum / (d.length / 4);
    };
    document.body.classList.toggle('wall-light-top', band(0.05, 0.55) > 0.68);   // date and clock
    document.body.classList.toggle('wall-light-bottom', band(0.62, 0.86) > 0.68); // Keep watching label
    applyClockColor();
  } catch { /* a picture we can't read: keep the usual white text */ }
}
// Five colours taken from the wallpaper, for the clock's colour choices.
// Picked by how much of the picture they cover (more vivid counts more), kept apart from each
// other, and lifted to a readable brightness.
let wallPalette = [];
function readWallPalette() {
  wallPalette = pictureColors(activeWallMedia().el);
  applyClockColor();
  if (sdlg.open) settingsUI.refresh();
}

/** The colour actually showing: 'white', 'dark', or a colour choice ('w0'–'w4', 'custom').
    Default follows the wallpaper (dark on a light one). The small clock is only ever white or dark. */
function clockTone() {
  return clockToneFor(state.settings, document.body.classList.contains('wall-light-top'));
}
function applyClockColor() {
  applyClockColorToDom(state.settings, wallPalette);
}

function renderClockColors(el) {
  const st = state.settings;
  const opts = [
    ...BASE_SWATCHES,
    ...wallPalette.map((c, i) => ({ id: 'w' + i, label: `From the wallpaper (${c})`, bg: swatchBg(c) })),
  ];
  const mini = !!st.clockMini;
  el.innerHTML = `<div class="s-label"><div class="s-title">Colour</div><div class="s-hint">${mini ? 'White or dark in the top bar' : 'Five picked from your wallpaper, or choose your own'}</div></div><div class="cc-row" role="radiogroup" aria-label="Clock colour"></div>`;
  const row = el.querySelector('.cc-row');
  // The swatch that's showing is the one ticked, so a clock that turned dark on a light wallpaper shows Dark.
  const mark = () => { const t = clockTone(); row.querySelectorAll('.cc-swatch').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.id === t))); };
  const pick = (id) => {
    // White or Dark matching what the wallpaper picks anyway stays automatic, so it keeps following the wallpaper.
    const auto = document.body.classList.contains('wall-light-top') ? 'dark' : 'white';
    st.clockColor = (id === 'white' || id === 'dark') && id === auto ? 'default' : id;
    applyClockColor(); save(); mark();
  };
  for (const o of opts) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'cc-swatch'; b.dataset.id = o.id; b.title = o.label;
    b.setAttribute('role', 'radio'); b.setAttribute('aria-label', o.label);
    b.style.background = o.bg;
    b.addEventListener('click', () => pick(o.id));
    // the small clock in the top bar is only white or dark
    if (mini && o.id !== 'white' && o.id !== 'dark') { b.disabled = true; b.classList.add('off'); }
    row.append(b);
  }
  // 6th: your own colour
  const lab = document.createElement('label');
  lab.className = 'cc-swatch cc-custom'; lab.dataset.id = 'custom'; lab.title = 'Pick your own colour';
  lab.setAttribute('role', 'radio');
  lab.style.setProperty('--cc', st.clockCustom || '#ffb36b');
  const inp = Object.assign(document.createElement('input'), { type: 'color', value: st.clockCustom || '#ffb36b' });
  inp.setAttribute('aria-label', 'Pick your own colour');
  inp.addEventListener('input', () => { st.clockCustom = inp.value; lab.style.setProperty('--cc', inp.value); pick('custom'); });
  inp.addEventListener('click', () => { if (st.clockColor !== 'custom') pick('custom'); });
  lab.append(inp);
  if (mini) { inp.disabled = true; lab.classList.add('off'); }
  row.append(lab);
  mark();
}

addEventListener('resize', () => { clearTimeout(readWallBrightness.t); readWallBrightness.t = setTimeout(readWallBrightness, 300); });

// Opening a new tab: the clock starts held (hidden, class="time clock-hold" in newtab.html) and
// rises only once it's in its real place: the wallpaper has loaded (its size sets the clock's spot
// and size, its brightness the colour) and the fonts are in. Showing it before then made it jump.
let clockShown = false;
function showClockFirst() {
  if (clockShown) return;
  clockShown = true;
  const time = $('.time');
  const fonts = document.fonts?.ready || Promise.resolve();
  Promise.race([fonts, wait(600)]).then(() => {
    applyClockTop();
    requestAnimationFrame(() => {
      time.classList.remove('clock-hold');
      time.style.animation = 'none'; // start the rise from the top now that it's visible
      void time.offsetWidth;
      time.style.animation = '';
    });
  });
}

// Same entrance as a new tab: the clock rises into its place for this picture.
function replayClockEntrance() {
  const time = $('.time');
  if (!time) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduce) {
    time.classList.add('clock-hold');
    void time.offsetWidth;
  }
  loadClock();
  tuneUnsavedWallClock();
  lastMinute = '';
  readWallBrightness();
  readWallPalette();
  applyTypeStyle();
  applyClockTop();
  if (sdlg.open) settingsUI.refresh();
  if (reduce) return;
  time.classList.remove('clock-hold');
  time.style.animation = 'none';
  void time.offsetWidth;
  time.style.animation = '';
}

// onShow runs as soon as the new picture starts showing; the promise settles once the blend is done.
// rise: wallpaper choice only. The clock keeps its old look until the crossfade, then rises in.
async function applyWallpaper(onShow, { rise = false } = {}) {
  let id = profile().wallpaper || 'builtin';
  let pick = BUILTINS[id] || BUILTINS.builtin, urls = [];
  let rec = null;
  if (!BUILTINS[id]) {
    try {
      const w = await getWallpaper(id);
      if (w?.bg && (w.kind !== 'video' || state.settings.videoWallOn)) {
        rec = w;
        const bg = URL.createObjectURL(w.bg);
        const fg = w.fg ? URL.createObjectURL(w.fg) : null;
        urls = [bg, fg].filter(Boolean);
        pick = { bg, fg };
      } else { id = 'builtin'; pick = BUILTINS.builtin; }
    } catch { id = 'builtin'; pick = BUILTINS.builtin; }
  }
  currentWallRec = rec;
  if (!rise) tuneUnsavedWallClock();
  if (id === shownWall) { urls.forEach(URL.revokeObjectURL); applyClockTop(); onShow?.(); return; }
  const first = shownWall === null;
  shownWall = id;
  const isVid = rec?.kind === 'video';
  // A copy of the old picture stays on top while the new one loads underneath, then fades away.
  const ghosts = first ? [] : [wallBg, wallFg].filter((el) => !el.classList.contains('none') && el.classList.contains('ready')).map((el) => {
    const g = el.cloneNode();
    g.removeAttribute('id');
    el.after(g);
    return g;
  });
  await Promise.all(ghosts.map((g) => g.decode().catch(() => {})));
  wallFg.classList.remove('ready');
  const fgSrc = isVid ? null : (pick.fg || (pick.mask ? pick.bg : null));
  wallFg.style.webkitMaskImage = wallFg.style.maskImage = !isVid && pick.mask ? `url("${pick.mask}")` : '';
  if (isVid) {
    wallVid.hidden = false;
    wallBg.classList.remove('ready');
    await loadVid(wallVid, pick.bg);
  } else {
    wallVid.classList.remove('ready');
    wallVid.pause();
    wallVid.removeAttribute('src');
    wallVid.load();
    wallVid.hidden = true;
    await Promise.all([
      loadImg(wallBg, pick.bg),
      fgSrc ? loadImg(wallFg, fgSrc) : Promise.resolve(),
    ]);
  }
  wallFg.classList.toggle('none', !fgSrc);
  if (!rise) {
    readWallBrightness();
    readWallPalette();
    applyClockTop();
    if (sdlg.open) settingsUI.refresh();
    onShow?.();
    showClockFirst(); // first load only: the clock appears now, in its place
  }
  requestAnimationFrame(() => {
    if (rise) {
      replayClockEntrance();
      save();
      onShow?.();
    }
    if (isVid) wallVid.classList.add('ready');
    else { wallBg.classList.add('ready'); wallFg.classList.add('ready'); }
    ghosts.forEach((g) => g.classList.remove('ready'));
  });
  await wait(first ? 0 : 1100);
  ghosts.forEach((g) => g.remove());
  wallUrls.forEach(URL.revokeObjectURL);
  wallUrls = urls;
}

async function wallpaperPool() {
  let mine = [];
  try { mine = await listWallpapers(); } catch { /* storage unavailable */ }
  const custom = mine
    .filter((w) => w.kind !== 'video' || state.settings.videoWallOn)
    .map((w) => w.id);
  return ['dusk', 'glen', 'mist', 'builtin', ...custom];
}

async function rotateDailyWallpaper({ force = false } = {}) {
  if (!state?.settings?.wallDaily && !force) return false;
  const p = profile();
  const today = todayKey();
  if (!force && p.wallDailyDay === today) return false;
  const pool = await wallpaperPool();
  if (!pool.length) return false;
  const cur = p.wallpaper || 'builtin';
  const idx = pool.indexOf(cur);
  const next = pool[(idx + 1) % pool.length];
  p.wallDailyDay = today;
  if (next && next !== cur) {
    stashClock();
    p.wallpaper = next;
    loadClock();
    applyTypeStyle();
    save();
    if (booted) await applyWallpaper(null, { rise: true });
  } else {
    save();
  }
  if (sdlg.open) settingsUI.refresh();
  return true;
}

// Keep the clock you set on this picture. The next picture fades in, and its clock rises
// the way it does when a new tab opens. Nothing else on the page moves.
function useWallpaper(id) {
  const p = profile();
  if ((p.wallpaper || 'builtin') === id) return;
  stashClock();
  p.wallpaper = id;
  applyWallpaper(null, { rise: true });
}

/* wallpaper settings */
let thumbUrls = [];
async function renderWallGrid() {
  const grid = $('#wallGrid');
  thumbUrls.forEach(URL.revokeObjectURL); thumbUrls = [];
  let mine = [];
  try { mine = await listWallpapers(); } catch { /* storage unavailable */ }
  const items = [...['dusk', 'glen', 'mist', 'builtin'].map((id) => ({ id, name: BUILTINS[id].name, thumb: BUILTINS[id].thumb })),
    ...mine.filter((w) => w.kind !== 'video' || state.settings.videoWallOn).map((w) => { const u = URL.createObjectURL(w.thumb); thumbUrls.push(u); return { id: w.id, name: w.name, thumb: u, mine: true, clockFade: w.clockFade }; })];
  grid.innerHTML = '';
  for (const it of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wall-item';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String((profile().wallpaper || 'builtin') === it.id));
    b.title = it.name;
    const im = document.createElement('img'); im.src = it.thumb; im.alt = '';
    const nm = document.createElement('span'); nm.className = 'wi-name'; nm.textContent = it.name;
    b.append(im, nm);
    if (it.mine) {
      const x = document.createElement('span');
      x.className = 'wi-x'; x.title = 'Delete';
      x.innerHTML = '<svg viewBox="0 0 24 24" width="11" height="11"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>';
      x.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!(await uiConfirm({ title: `Delete “${it.name}”?`, message: 'Modes using it switch back to Mountains.', confirmLabel: 'Delete wallpaper', danger: true }))) return;
        await deleteWallpaper(it.id);
        for (const p of state.profiles) if (p.wallpaper === it.id) {
          if (p.wallClocks) delete p.wallClocks[it.id];
          p.wallpaper = 'builtin';
        }
        loadClock();
        applyTypeStyle();
        save(); applyWallpaper();
        renderWallGrid();
      });
      b.append(x);
    }
    b.addEventListener('click', () => {
      useWallpaper(it.id);
      grid.querySelectorAll('.wall-item').forEach((el) => el.setAttribute('aria-checked', String((profile().wallpaper || 'builtin') === it.id && el === b)));
    });
    grid.append(b);
  }
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'wall-item wall-add';
  add.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 5v14M5 12h14"/></svg><span>Add your own</span>';
  add.title = state.settings.videoWallOn ? 'Use a photo or video from your computer' : 'Use a photo from your computer';
  add.addEventListener('click', () => {
    wallFile.accept = state.settings.videoWallOn ? 'image/*,video/mp4,video/webm' : 'image/*';
    wallFile.click();
  });
  grid.append(add);
}

// One file picker for "Add your own" that outlives grid redraws.
const wallFile = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', hidden: true });
document.body.append(wallFile);
wallFile.addEventListener('change', async () => {
  const f = wallFile.files?.[0];
  wallFile.value = '';
  if (!f) return;
  const label = $('.wall-add span');
  if (label) label.textContent = 'Adding…';
  try {
    const isVid = state.settings.videoWallOn && (f.type.startsWith('video/') || /\.(mp4|webm)$/i.test(f.name));
    const rec = isVid ? await videoWallpaper(f) : await photoWallpaper(f);
    await putWallpaper(rec);
    useWallpaper(rec.id);
  } catch (err) {
    note('add wallpaper failed', err);
    uiAlert({
      title: 'Can’t use this file',
      message: state.settings.videoWallOn
        ? 'Choose a JPG, PNG or WebP photo, or an MP4/WebM video under 100 MB.'
        : 'Choose a JPG, PNG or WebP photo.',
    });
  }
  renderWallGrid();
});

let engineBusy = false;
async function renderEngineRow() {
  const box = $('#engineActions'), sub = $('#engineSub');
  if (engineBusy) return;
  const installed = await engineInstalled();
  $('#engineState').textContent = installed ? 'Installed' : 'Not installed';
  box.innerHTML = '';
  const mk = (label, cls, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + cls; b.textContent = label; b.addEventListener('click', fn); box.append(b); return b; };
  if (installed) {
    sub.textContent = `Turns your photo into a wallpaper with the clock behind the scene. Uses about ${MODEL_SIZE_MB} MB. Removing it keeps the wallpapers you’ve made.`;
    mk('Open', 'primary sm', openEngine);
    mk('Remove', 'ghost sm engine-remove', async () => {
      if (!(await uiConfirm({ title: 'Remove the 3D Wallpaper Engine?', message: `Frees about ${MODEL_SIZE_MB} MB. Wallpapers you’ve made stay, and you can download it again any time.`, confirmLabel: 'Remove', danger: true }))) return;
      await removeEngine();
      renderEngineRow();
    });
  } else {
    sub.textContent = `Turn your own photos into wallpapers with the clock behind the scene. Optional ${MODEL_SIZE_MB} MB download.`;
    mk('Download', 'primary sm', async (e) => {
      engineBusy = true;
      const btn = e.currentTarget, bar = $('#engineProg');
      btn.disabled = true; bar.hidden = false;
      try {
        await downloadEngine((p) => {
          bar.firstElementChild.style.width = `${(p * 100).toFixed(1)}%`;
          btn.textContent = `${Math.round(p * 100)}%`;
        });
      } catch (err) {
        sub.textContent = `Download failed (${err.message}). Check your connection and try again.`;
        engineBusy = false; bar.hidden = true;
        btn.disabled = false; btn.textContent = 'Retry';
        return;
      }
      engineBusy = false; bar.hidden = true;
      renderEngineRow();
    });
  }
}

/* ============================ engine overlay ============================ */

const engineOverlay = $('#engineOverlay');
const engineFrame = $('#engineFrame');
function openEngine() {
  closeSettings();
  setDrawer(false);
  engineFrame.src = 'engine.html?overlay=1';
  engineOverlay.hidden = false;
  engineFrame.addEventListener('load', () => engineFrame.focus(), { once: true });
}
function closeEngine() {
  if (engineOverlay.hidden) return;
  engineOverlay.hidden = true;
  engineFrame.src = 'about:blank'; // frees the model's memory
}
window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== engineFrame.contentWindow) return;
  if (e.data?.type === 'bettertab-engine-close') closeEngine();
  if (e.data?.type === 'bettertab-engine-saved') { applyWallpaper(); setTimeout(closeEngine, 700); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !engineOverlay.hidden) closeEngine(); });
engineOverlay.addEventListener('click', (e) => { if (e.target === engineOverlay) closeEngine(); });

/* ============================ weather ============================ */

const WX_KEY = 'wx:cache';
const WX_TTL = 15 * 60 * 1000;
const wxEl = $('#weather');
let wxBusy = false;

async function weatherCoords() {
  const loc = state.settings.weatherLoc;
  if (!loc) return null;                  // no location chosen yet: nothing to show, nothing asked
  if (!loc.auto) return { lat: loc.lat, lon: loc.lon, name: loc.name };
  try {
    const pos = await currentPosition();
    await store.set({ 'wx:coords': pos });
    return { ...pos, name: '' };
  } catch {
    const saved = (await store.get('wx:coords'))['wx:coords'];
    return saved ? { ...saved, name: '' } : null;
  }
}

function paintWeather(w) {
  if (!w || !state.settings.weatherOn) { wxEl.hidden = true; return; }
  $('#wxIcon').innerHTML = iconSvg(w.code, w.isDay);
  $('#wxTemp').textContent = `${Math.round(w.temp)}°${w.unit === 'fahrenheit' ? 'F' : 'C'}`;
  wxEl.title = [describe(w.code), w.name].filter(Boolean).join(' · ');
  wxEl.hidden = false;
  fitTopbar();
}

async function refreshWeather(force = false) {
  if (!state.settings.weatherOn) { wxEl.hidden = true; fitTopbar(); return; }
  const unit = state.settings.weatherUnit;
  const loc = state.settings.weatherLoc;
  const locKey = !loc ? 'none' : loc.auto ? 'auto' : `${loc.lat},${loc.lon}`;
  const cached = (await store.get(WX_KEY))[WX_KEY];
  const fits = cached && cached.unit === unit && cached.locKey === locKey;
  if (fits) paintWeather(cached);          // show the last reading straight away
  if (!force && fits && Date.now() - cached.at < WX_TTL) return;
  if (wxBusy) return;
  wxBusy = true;
  try {
    const c = await weatherCoords();
    if (!c) { if (!fits) wxEl.hidden = true; return; }
    const now = await fetchCurrent(c.lat, c.lon, unit);
    const w = { ...now, unit, locKey, name: c.name, at: Date.now() };
    await store.set({ [WX_KEY]: w });
    paintWeather(w);
  } catch {
    if (!fits) wxEl.hidden = true;        // offline: keep whatever we had
  } finally {
    wxBusy = false;
  }
}
setInterval(() => refreshWeather(), WX_TTL);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshWeather(); });

/* weather location row (rendered inside Settings) */
function renderLocationRow(el) {
  el.innerHTML = `<div class="loc-line">
      <div class="s-label"><div class="s-title">Location</div><div class="s-hint" id="locLabel"></div></div>
      <button type="button" class="btn sm ghost" id="useMyLoc">Use my location</button>
    </div>
    <div class="city-search">
      <input type="text" class="s-input" id="citySearch" placeholder="Search a city" spellcheck="false">
      <button type="button" class="btn sm ghost" id="citySearchBtn">Search</button>
    </div>
    <div class="city-results" id="cityResults"></div>`;
  el.querySelector('#useMyLoc').addEventListener('click', async () => {
    const btn = el.querySelector('#useMyLoc');
    btn.disabled = true; btn.textContent = 'Finding you…';
    try {
      const pos = await currentPosition();   // the browser asks for permission here
      await store.set({ 'wx:coords': pos });
      state.settings.weatherLoc = { auto: true };
      save(); refreshWeather(true);
    } catch {
      $('#locLabel').textContent = 'Couldn’t get your location. Allow it for this page, or search a city.';
      btn.disabled = false; btn.textContent = 'Use my location';
      return;
    }
    settingsUI.refresh();
  });
  el.querySelector('#citySearchBtn').addEventListener('click', runCitySearch);
  el.querySelector('#citySearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runCitySearch(); } });
}
const locName = () => { const l = state.settings.weatherLoc; return !l ? '' : l.auto ? 'My location' : l.name; };
function refreshLocationRow() {
  const loc = state.settings.weatherLoc, btn = $('#useMyLoc');
  $('#locLabel').textContent = !loc ? 'Not set: use your location or search a city'
    : loc.auto ? 'Your current location' : `${loc.name}${loc.detail ? ', ' + loc.detail : ''}`;
  // Always there; shows when it's the one in use.
  const on = !!loc?.auto;
  btn.disabled = on;
  btn.textContent = on ? 'Using my location' : 'Use my location';
  btn.setAttribute('aria-pressed', String(on));
}
async function runCitySearch() {
  const q = $('#citySearch').value.trim();
  const box = $('#cityResults');
  if (q.length < 2) { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="msg">Searching…</div>';
  try {
    const list = await searchCities(q);
    box.innerHTML = list.length ? '' : '<div class="msg">No places found</div>';
    for (const c of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = c.name;
      const d = document.createElement('span');
      d.textContent = c.detail;
      b.append(d);
      b.addEventListener('click', () => {
        state.settings.weatherLoc = { name: c.name, detail: c.detail, lat: c.lat, lon: c.lon };
        box.innerHTML = '';
        $('#citySearch').value = '';
        save(); settingsUI.refresh(); refreshWeather(true);
      });
      box.append(b);
    }
  } catch {
    box.innerHTML = '<div class="msg">Couldn’t search right now. Check your connection.</div>';
  }
}

/* ============================ keep watching ============================ */

const WATCH_MAX_AGE = 1000 * 60 * 60 * 24 * 21; // hide after 3 weeks
const MAX_CARDS = 3;
const continueEl = $('#continue');
const continueRow = $('#continueRow');

// Keep watching scrolls sideways when its cards don't fit the bar's width:
// faded edges and arrows show where more cards are; trackpad swipes (sideways or up/down) scroll it.
function updateContinueEdges() {
  const max = continueRow.scrollWidth - continueRow.clientWidth;
  continueEl.classList.toggle('overflow-l', continueRow.scrollLeft > 4);
  continueEl.classList.toggle('overflow-r', continueRow.scrollLeft < max - 4);
  // Fade the cards that cross a scrollable edge (see .watch-card.at-edge in styles.css).
  const row = continueRow.getBoundingClientRect();
  const fl = continueRow.scrollLeft > 4, fr = continueRow.scrollLeft < max - 4;
  for (const card of continueRow.children) {
    const r = card.getBoundingClientRect();
    const a = fl ? row.left - r.left : -9999, b = fr ? row.right - r.left : 9999;
    const edge = a > -72 || b < r.width + 72;
    card.classList.toggle('at-edge', edge);
    if (edge) { card.style.setProperty('--fa', a + 'px'); card.style.setProperty('--fb', b + 'px'); }
  }
}
continueRow.addEventListener('scroll', updateContinueEdges, { passive: true });
let continueRaf = 0;
new ResizeObserver(() => {
  cancelAnimationFrame(continueRaf);
  continueRaf = requestAnimationFrame(updateContinueEdges);
}).observe(continueRow);
new MutationObserver(() => requestAnimationFrame(updateContinueEdges)).observe(continueRow, { childList: true });
continueRow.addEventListener('wheel', (e) => {
  if (continueRow.scrollWidth <= continueRow.clientWidth || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
  e.preventDefault();
  continueRow.scrollBy({ left: e.deltaY, behavior: 'auto' });
}, { passive: false });
continueEl.querySelectorAll('.cw-arrow').forEach((b) => b.addEventListener('click', () => {
  const step = Math.max(continueRow.clientWidth * 0.8, 200);
  continueRow.scrollBy({ left: b.classList.contains('left') ? -step : step });
}));

function timeLeft(sec) {
  const m = Math.max(1, Math.round(sec / 60));
  if (m < 60) return `${m}m left`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h}h ${r}m left` : `${h}h left`;
}

function episodeLabel(rec) {
  if (typeof rec.episode === 'string') return rec.episode;          // older saves ("S3 E2")
  if (rec.season && rec.episode) return `S${rec.season} E${rec.episode}`;
  if (rec.episode) return `E${rec.episode}`;
  return '';                                                       // a movie or video
}

function serviceIcon(svc) {
  for (const p of state.profiles) {
    for (const a of p.apps) {
      if (svc.match.test(a.url)) {
        if (a.icon?.kind === 'remote') return a.icon.url;
        if (iconCache.has(a.id)) return iconCache.get(a.id);
      }
    }
  }
  return null;
}

async function renderContinue() {
  const shown = watchShown(); // per mode
  const on = !shown ? [] : WATCH_SERVICES.filter((svc) => state.settings[svc.setting] !== false);
  const got = on.length ? await store.get(on.map((svc) => watchKey(svc.id))) : {};
  const items = on
    .map((svc) => ({ svc, rec: got[watchKey(svc.id)] }))
    .filter(({ rec }) => {
      if (!rec?.url || !rec.duration) return false;
      const pct = rec.position / rec.duration;
      return pct > 0.01 && pct < 0.95
        && Date.now() - rec.updatedAt < WATCH_MAX_AGE
        && !(rec.dismissedAt && rec.dismissedAt >= rec.updatedAt);
    })
    .sort((a, b) => b.rec.updatedAt - a.rec.updatedAt)
    .slice(0, MAX_CARDS);

  const quiet = dockStack.classList.contains('mode-out');
  await flip(() => [searchEl, continueEl, ...continueRow.children],
    () => {
      continueEl.hidden = !items.length;
      continueRow.replaceChildren(...items.map((it) => watchCard(it.svc, it.rec)));
    },
    { key: (el) => el.dataset.key || el.id || el, enter: !quiet && booted });
  continueRow.scrollLeft = 0;
  requestAnimationFrame(updateContinueEdges);
  setTimeout(updateContinueEdges, 450); // after the cards' entrance animation
}

function dockTopWithoutWatch() {
  if (continueEl.hidden) return dockStack.getBoundingClientRect().top;
  continueEl.hidden = true;
  const top = dockStack.getBoundingClientRect().top;
  continueEl.hidden = false;
  return top;
}

// Would the widgets still fit with Keep watching showing? Measured by showing a stand-in card for
// a moment (and putting things back) in the same frame, so nothing flashes on screen.
function roomForWatch() {
  let top;
  if (!continueEl.hidden) top = dockStack.getBoundingClientRect().top;
  else {
    const kids = [...continueRow.children];
    continueEl.hidden = false;
    continueRow.replaceChildren(watchCard(WATCH_SERVICES[0], { url: '#', title: ' ', position: 1, duration: 2, updatedAt: Date.now() }));
    top = dockStack.getBoundingClientRect().top;
    continueRow.replaceChildren(...kids);
    continueEl.hidden = true;
  }
  return widgets.fitsAbove(top - 14); // same 14px gap as getBounds
}

function watchCard(svc, rec) {
  const pct = rec.position / rec.duration;
  const card = document.createElement('a');
  card.className = 'watch-card';
  card.dataset.key = svc.id;
  card.href = rec.url;
  card.title = `Continue ${rec.title}${episodeLabel(rec) ? ' — ' + episodeLabel(rec) : ''}${rec.episodeTitle ? ': ' + rec.episodeTitle : ''}`;

  const thumb = document.createElement('div');
  thumb.className = 'wc-thumb';
  const play = '<svg class="wc-play" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
  if (rec.poster) {
    const img = document.createElement('img');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.src = rec.poster;
    img.onerror = () => { thumb.innerHTML = play; };
    thumb.append(img);
  } else {
    thumb.innerHTML = play;
  }

  const body = document.createElement('div');
  body.className = 'wc-body';
  const service = document.createElement('div');
  service.className = 'wc-service';
  const badge = document.createElement('span');
  badge.className = 'wc-badge';
  badge.style.background = svc.color;
  const icon = serviceIcon(svc);
  if (icon) { const i = document.createElement('img'); i.alt = ''; i.src = icon; badge.append(i); }
  else badge.innerHTML = '<svg viewBox="0 0 24 24" width="10" height="10" aria-hidden="true"><path fill="#fff" d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
  service.append(badge, document.createTextNode(svc.name));

  const title = document.createElement('div');
  title.className = 'wc-title';
  title.textContent = rec.title;
  const ep = document.createElement('div');
  ep.className = 'wc-ep';
  ep.textContent = [episodeLabel(rec) || rec.sub, timeLeft(rec.duration - rec.position)].filter(Boolean).join(' · ');
  const bar = document.createElement('div');
  bar.className = 'wc-bar';
  bar.innerHTML = `<span style="width:${(pct * 100).toFixed(1)}%"></span>`;
  body.append(service, title, ep, bar);

  const x = document.createElement('button');
  x.className = 'wc-x';
  x.type = 'button';
  x.setAttribute('aria-label', 'Dismiss');
  x.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>';
  x.addEventListener('click', async (e) => {
    e.preventDefault(); e.stopPropagation();
    card.style.pointerEvents = 'none';
    await exit(card);
    await store.set({ [watchKey(svc.id)]: { ...rec, dismissedAt: Date.now() } });
    renderContinue();
  });

  card.append(thumb, body, x);
  return card;
}

/* ============================ search ============================ */

const searchEl = $('#search');
let tabEngine = null;
const searchUI = createSearch({
  root: searchEl,
  // Apps from every mode, the current mode's first, without duplicates.
  getApps: () => {
    const seen = new Set();
    const order = [profile(), ...state.profiles.filter((p) => p !== profile())];
    return order.flatMap((p) => p.apps).filter((a) => (seen.has(a.url) ? false : seen.add(a.url)));
  },
  iconFor: (a) => iconSrc(a),
  // With "Remember last service" off, a pick in the bar lasts for this tab only.
  getEngine: () => tabEngine || state?.settings?.searchEngine || 'google',
  setEngine: (id) => { if (state.settings.searchRemember === false) tabEngine = id; else { tabEngine = null; state.settings.searchEngine = id; save(); } },
  getOptions: () => ({
    apps: state?.settings?.searchApps !== false,
    newTab: !!state?.settings?.searchNewTab,
    anywhere: state?.settings?.searchAnywhere !== false,
    hints: state?.settings?.searchHints !== false,
  }),
});
function applySearchOn() {
  const hide = !searchShown(); // per mode
  if (searchEl.hidden === hide) return;
  flip(() => [searchEl, continueEl], () => { searchEl.hidden = hide; }, { enter: booted });
}

/* ============================ widgets ============================ */

const widgetLayer = $('#widgetLayer');
// Edge stacks stop just above the bar and the Keep watching cards.
let lastDockTop = null;
function updateWidgetBounds() {
  const top = Math.round(dockStack.getBoundingClientRect().top);
  if (top === lastDockTop) return;
  lastDockTop = top;
  widgetLayer.style.setProperty('--w-bottom', Math.max(120, innerHeight - top + 14) + 'px');
  if (state) widgets.render(); // the grid ends just above the bar
}
let boundsRaf = 0;
const scheduleWidgetBounds = () => {
  cancelAnimationFrame(boundsRaf);
  boundsRaf = requestAnimationFrame(updateWidgetBounds);
};
addEventListener('resize', () => { lastDockTop = null; scheduleWidgetBounds(); });
new ResizeObserver(scheduleWidgetBounds).observe(dockStack);
// Opening a tab: the widgets are placed once, with everything around them ready, then fade in.
let widgetsShown = false;
function showWidgetsFirst() {
  if (widgetsShown) return;
  widgetsShown = true;
  updateWidgetBounds(); // measures the bar and Keep watching, then lays the widgets out
  requestAnimationFrame(() => {
    widgetLayer.classList.add('w-enter');
    widgetLayer.classList.remove('w-hold');
    setTimeout(() => widgetLayer.classList.remove('w-enter'), 600);
  });
}
const widgets = createWidgetLayer({
  layer: widgetLayer,
  getList: () => (profile().widgets = profile().widgets || []),
  save,
  getSettings: () => state.settings,
  apps: { all: () => profile().apps, onBar: barApps, icon: iconSrc, changed: () => renderDock() },
  // The other modes, for a widget's right-click "Move to …".
  modes: {
    others: () => (modesOn() ? state.profiles.filter((p) => p.id !== state.activeProfile).map((p) => ({ id: p.id, name: p.name })) : []),
    listOf: (id) => { const p = state.profiles.find((x) => x.id === id); return p ? (p.widgets = p.widgets || []) : null; },
  },
  // Imaginary rounded rectangle: under the mode switcher, above the Keep watching cards and bar.
  // Left and right edges line up with the mode switcher and the night button.
  // { noWatch: true } measures as if Keep watching were off (hidden for a moment in the same
  // frame, so nothing flashes): the widget limit never counts its space.
  getBounds: ({ noWatch = false } = {}) => {
    const topEl = $('#profiles').hidden ? $('#nightBtn') : $('#profiles');
    const right = $('#nightBtn').getBoundingClientRect().right || innerWidth - 16;
    const left = $('#profiles').hidden ? innerWidth - right : $('#profiles').getBoundingClientRect().left;
    return {
      left,
      right,
      top: topEl.getBoundingClientRect().bottom + 14,
      bottom: (noWatch ? dockTopWithoutWatch() : dockStack.getBoundingClientRect().top) - 14,
    };
  },
});

/* ============================ boot ============================ */

// Look again when you come back to the tab (e.g. after opening Gmail).
document.addEventListener('visibilitychange', () => { if (!document.hidden && state) { addGoogleFolder(); evaluateSchedule(); } });
// The first time Gmail accounts are found on this browser, a "Gmail accounts" widget is added
// for them (once; remove it and it stays gone, and it's always in + → Widgets).
async function addGoogleFolder() {
  if (state.gaccAdded) return;
  const list = await loadGoogleAccounts().catch(() => []);
  if (!list.length) return; // not signed in to Gmail yet: try again later
  state.gaccAdded = true;
  save();
  if (!state.profiles.some((p) => (p.widgets || []).some((w) => w.type === 'gaccounts'))) {
    if (state.settings.widgetsShown === false) { state.settings.widgetsShown = true; applyWidgetsShown(); }
    widgets.add('gaccounts');
  }
}

/* ---------- "A new version is out" (js/updates.js) ---------- */
let appVersion = '', updateFound = null, updateHint = 'Checks for a new version once a day', updateFolder = '';
folderName().then((n) => { updateFolder = n; }).catch(() => {});
currentVersion().then((v) => { appVersion = v; });
function hideUpdate() {
  const el = $('#updNote');
  if (!el) return;
  el.classList.remove('in');
  setTimeout(() => el.remove(), 300);
}
const X_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>';
const NOTE_SUB = (inPlace) => (inPlace
  ? 'Installs in a few seconds. Your settings, notes and wallpapers stay.'
  : 'Download it, unzip it over your BetterTab folder, then press ↻ on the extensions page.');

/** The update card: BetterTab's icon, the version change, a progress bar while it installs. */
async function showUpdate({ again = false } = {}) {
  if (state.settings.updateCheck === false) return;
  const rel = again ? updateFound : await checkForUpdate().catch(() => null);
  if (!rel) return;
  updateFound = rel;
  $('#updNote')?.remove();
  const el = document.createElement('div');
  el.id = 'updNote';
  el.className = 'upd-note';
  el.setAttribute('role', 'status');
  const inPlace = canUpdateInPlace();
  el.innerHTML = `
    <div class="upd-top">
      <img class="upd-logo" src="assets/icon48.png" alt="">
      <div class="upd-titles"><span class="upd-kicker">Update available</span><b class="upd-title"></b><span class="upd-ver"></span></div>
      <button type="button" class="upd-x" aria-label="Dismiss until the next version" title="Dismiss until the next version">${X_ICON}</button>
    </div>
    <p class="upd-sub"></p>
    <div class="upd-bar" hidden><span></span></div>
    <div class="upd-btns">${inPlace ? '<button type="button" class="upd-btn primary wide" data-k="go">Update now</button>' : ''}<a class="upd-btn" target="_blank" rel="noopener" data-k="notes">What’s new</a><a class="upd-btn${inPlace ? '' : ' primary'}" target="_blank" rel="noopener" data-k="dl">Download</a></div>`;
  el.querySelector('.upd-title').textContent = `BetterTab ${rel.version}`;
  el.querySelector('.upd-ver').textContent = appVersion ? `You have ${appVersion}` : '';
  el.querySelector('.upd-sub').textContent = NOTE_SUB(inPlace);
  el.querySelector('[data-k="notes"]').href = rel.notes;
  el.querySelector('[data-k="dl"]').href = rel.download;
  el.querySelector('[data-k="go"]')?.addEventListener('click', (e) => runUpdate(rel, el, e.currentTarget));
  el.querySelector('.upd-x').addEventListener('click', () => { dismissUpdate(rel.version); hideUpdate(); });
  document.body.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
}

// Before the folder picker opens (first time only): say exactly which folder to choose.
const askForFolder = () => uiConfirm({
  title: 'Choose your BetterTab folder',
  message: 'Next, pick the folder BetterTab is installed in: the one you chose with “Load unpacked”, with manifest.json inside. Then allow BetterTab to edit it.\n\nNot sure where it is? Open chrome://extensions, click Details on BetterTab and look at “Loaded from”.',
  confirmLabel: 'Choose folder',
});

// "Update now" (js/updater.js): writes the new release into the BetterTab folder, then reloads.
async function runUpdate(rel, note, btn) {
  const sub = note?.querySelector('.upd-sub'), bar = note?.querySelector('.upd-bar');
  const say = (t, bad = false) => { if (sub) { sub.textContent = t; sub.classList.toggle('upd-err', bad); } else if (bad) uiAlert({ title: 'Couldn’t update', message: t }); };
  const progress = (f) => {
    if (!bar) return;
    bar.hidden = f == null;
    if (f != null) bar.firstElementChild.style.width = `${Math.round(f * 100)}%`;
  };
  if (btn) { btn.disabled = true; btn.textContent = 'Updating…'; }
  note?.classList.add('busy');
  try {
    await installUpdate(rel, (t, f) => { say(t); progress(f); }, { beforePick: askForFolder });
    note?.classList.add('done');
  } catch (e) {
    note?.classList.remove('busy');
    progress(null);
    if (btn) { btn.disabled = false; btn.textContent = 'Update now'; }
    if (e?.name === 'AbortError') { say(NOTE_SUB(true)); return; } // closed the folder picker
    say(`${e?.message || 'The update didn’t finish.'} You can also use Download.`, true);
  }
}
// After an update: a short confirmation on the next new tab.
async function sayUpdated() {
  const v = (await store.get(JUST_UPDATED))[JUST_UPDATED];
  if (!v) return;
  store.remove(JUST_UPDATED);
  if (v !== appVersion && v !== (await currentVersion())) return; // didn't take (e.g. not reloaded from that folder)
  const el = document.createElement('div');
  el.className = 'upd-note upd-done';
  el.setAttribute('role', 'status');
  el.innerHTML = `<div class="upd-top"><img class="upd-logo" src="assets/icon48.png" alt=""><div class="upd-titles"><span class="upd-kicker upd-ok">Updated</span><b class="upd-title"></b><span class="upd-ver">Your settings, notes and wallpapers are all here.</span></div></div>`;
  el.querySelector('.upd-title').textContent = `BetterTab ${v}`;
  document.body.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 400); }, 5000);
}

const tabsPanel = createTabsPanel({
  button: $('#tabsBtn'),
  container: $('#tabsPopover'),
});

const bookmarks = createBookmarks({
  strip: $('#bmStrip'),
  newTab: () => !!state?.settings?.appsNewTab,
  showOther: () => state?.settings?.bookmarksOther !== false,
  onPermissionRevoked: () => {
    if (state?.settings?.bookmarksStrip) {
      state.settings.bookmarksStrip = false;
      save();
      if (sdlg.open) settingsUI.refresh();
    }
    fitTopbar();
  },
});

const sync = createSync({
  onRemoteChange: (remote) => {
    if (!state?.settings?.syncEnabled) return;
    applySyncedState(remote);
  },
});

createCommandPalette({
  isEnabled: () => !!state?.settings?.commandPaletteOn,
  getCommands: () => {
    const cmds = [];
    if (modesOn()) {
      for (const p of state.profiles) {
        cmds.push({
          group: 'Mode',
          label: `Switch to ${p.name}`,
          keywords: 'profile mode',
          run: () => switchMode(p.id),
        });
      }
    }
    cmds.push(
      { group: 'Action', label: state.settings.night ? 'Turn off Night mode' : 'Turn on Night mode', keywords: 'dark theme', run: () => $('#nightBtn').click() },
      { group: 'Action', label: state.settings.widgetsShown === false ? 'Show widgets' : 'Hide widgets', keywords: 'widgets toggle', run: () => $('#widgetsBtn').click() },
      { group: 'Action', label: 'Add an app', keywords: 'dock shortcut', run: () => openAddSheet('apps') },
      { group: 'Action', label: 'Open Notes', keywords: 'notes', run: () => openNotes() },
      { group: 'Settings', label: 'Open Settings', keywords: 'preferences', run: () => openSettings() },
    );
    for (const sec of SETTINGS) {
      cmds.push({
        group: 'Settings',
        label: sec.title,
        keywords: `settings ${sec.id}`,
        run: () => openSettings(sec.id),
      });
    }
    for (const [type, t] of Object.entries(WIDGET_TYPES)) {
      if (t.extraPack && !state.settings.extraWidgetsOn) continue;
      cmds.push({
        group: 'Add widget',
        label: t.name,
        keywords: `widget ${t.description || ''}`,
        run: () => {
          if (state.settings.widgetsShown === false) { state.settings.widgetsShown = true; applyWidgetsShown(); }
          widgets.add(type);
        },
      });
    }
    return cmds;
  },
});

function hasOptionalPermission(perm) {
  if (typeof chrome === 'undefined' || !chrome.permissions?.contains) return Promise.resolve(false);
  try {
    return Promise.resolve(chrome.permissions.contains({ permissions: [perm] }))
      .catch((e) => { note(`permissions.contains(${perm}) failed`, e); return false; });
  } catch (e) {
    note(`permissions.contains(${perm}) failed`, e);
    return Promise.resolve(false);
  }
}

// Must run synchronously inside a user-gesture handler.
function requestOptionalPermission(perm) {
  if (typeof chrome === 'undefined' || !chrome.permissions?.request) {
    note('chrome.permissions.request unavailable');
    return Promise.resolve(false);
  }
  try {
    return Promise.resolve(chrome.permissions.request({ permissions: [perm] }))
      .catch((e) => { note(`permissions.request(${perm}) failed`, e); return false; });
  } catch (e) {
    note(`permissions.request(${perm}) failed`, e);
    return Promise.resolve(false);
  }
}

function originPatternFor(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return `${u.protocol}//${u.hostname}/*`;
  } catch {
    return '';
  }
}

// Must run synchronously inside a user-gesture handler when an app is added.
function requestHostPermission(rawUrl) {
  const origin = originPatternFor(rawUrl);
  if (!origin || typeof chrome === 'undefined' || !chrome.permissions?.request) return Promise.resolve(false);
  try {
    return Promise.resolve(chrome.permissions.request({ origins: [origin] }))
      .catch((e) => { note(`permissions.request(${origin}) failed`, e); return false; });
  } catch (e) {
    note(`permissions.request(${origin}) failed`, e);
    return Promise.resolve(false);
  }
}

if (typeof chrome !== 'undefined' && chrome.permissions?.onRemoved) {
  chrome.permissions.onRemoved.addListener((removed) => {
    const perms = removed?.permissions || [];
    if (state?.settings?.dockAutoFill) {
      const needed = state.settings.dockAutoFillSource === 'bookmarks' ? 'bookmarks' : 'topSites';
      if (perms.includes(needed)) {
        state.settings.dockAutoFill = false;
        save();
        if (sdlg.open) settingsUI.refresh();
      }
    }
    if (state?.settings?.tabsPanel && (perms.includes('sessions') || perms.includes('tabs'))) {
      state.settings.tabsPanel = false;
      save();
      tabsPanel.sync(false).then(() => fitTopbar());
      if (sdlg.open) settingsUI.refresh();
    }
    if (state?.settings?.saveMenu && perms.includes('contextMenus')) {
      state.settings.saveMenu = false;
      save();
      chrome.runtime?.sendMessage?.({ type: 'later:menu', on: false }).catch?.(() => {});
      if (sdlg.open) settingsUI.refresh();
    }
  });
}

function collectBookmarkLinks(nodes, out = []) {
  for (const n of nodes || []) {
    if (n.url) out.push({ title: n.title || '', url: n.url });
    else if (n.children) collectBookmarkLinks(n.children, out);
  }
  return out;
}

async function readBookmarkCandidates() {
  if (typeof chrome === 'undefined' || !chrome.bookmarks?.getTree) return [];
  try {
    const tree = await chrome.bookmarks.getTree();
    const roots = tree[0]?.children || [];
    const bar = roots.find((r) => r.id === '1') || roots[0];
    const rest = roots.filter((r) => r !== bar);
    return [...collectBookmarkLinks(bar?.children || []), ...collectBookmarkLinks(rest)];
  } catch (e) {
    note('bookmarks.getTree for dock failed', e);
    return [];
  }
}

async function addCandidatesToDock(candidates, maxTotal) {
  const p = profile();
  const seenHosts = new Set(p.apps.map((a) => hostOf(a.url)));
  const seenUrls = new Set(p.apps.map((a) => a.url));
  let added = 0;
  for (const c of candidates) {
    if (p.apps.length >= maxTotal) break;
    let url;
    try { url = normalizeUrl(c.url); } catch { continue; }
    const host = hostOf(url);
    if (!host || seenUrls.has(url) || seenHosts.has(host)) continue;
    seenUrls.add(url);
    seenHosts.add(host);
    const name = (String(c.title || '').trim() || prettyName(url)).slice(0, 28);
    p.apps.push({ id: uid(), name, url, icon: null });
    added++;
  }
  if (added) {
    save();
    await renderDock();
  }
  return added;
}

async function autoFillDock() {
  if (!state?.settings?.dockAutoFill) return 0;
  const src = state.settings.dockAutoFillSource === 'bookmarks' ? 'bookmarks' : 'topSites';
  if (!(await hasOptionalPermission(src))) return 0;
  const target = Math.max(1, Number(state.settings.barCount) || 10);
  if (profile().apps.length >= target) return 0;
  let candidates = [];
  if (src === 'topSites') {
    if (typeof chrome === 'undefined' || !chrome.topSites?.get) return 0;
    try { candidates = await chrome.topSites.get(); } catch (e) { note('topSites.get failed', e); return 0; }
  } else {
    candidates = await readBookmarkCandidates();
  }
  return addCandidatesToDock(candidates, target);
}

async function confirmImportCandidates(candidates, sourceLabel) {
  const p = profile();
  const seenUrls = new Set(p.apps.map((a) => a.url));
  const unique = [];
  for (const c of candidates) {
    let url;
    try { url = normalizeUrl(c.url); } catch { continue; }
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    unique.push({ title: (String(c.title || '').trim() || prettyName(url)).slice(0, 28), url });
    if (unique.length >= 24) break;
  }
  if (!unique.length) {
    await uiAlert({ title: 'Nothing new to import', message: `All valid links from ${sourceLabel} are already in your ${p.name} dock.` });
    return;
  }
  const ok = await uiConfirm({
    title: 'Import bookmarks to dock?',
    message: `Add ${unique.length} bookmark${unique.length === 1 ? '' : 's'} from ${sourceLabel} to your ${p.name} dock?`,
    confirmLabel: 'Import',
  });
  if (!ok) return;
  for (const it of unique) p.apps.push({ id: uid(), name: it.title, url: it.url, icon: null });
  save();
  await renderDock();
}

async function importChromeBookmarksToDock() {
  const list = await readBookmarkCandidates();
  await confirmImportCandidates(list, 'Chrome bookmarks');
}

async function importBookmarksHtmlToDock(file) {
  try {
    const html = await file.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const links = [...doc.querySelectorAll('a[href]')].map((a) => ({
      title: a.textContent || '',
      url: a.getAttribute('href') || '',
    }));
    await confirmImportCandidates(links, 'bookmarks HTML');
  } catch (err) {
    note('import bookmarks html failed', err);
    await uiAlert({ title: 'Can’t read bookmarks file', message: 'Choose a standard bookmarks HTML export file.' });
  }
}

function applyStateToUI() {
  applyTypeStyle();
  renderContinue();
  refreshWeather();
  applyWallpaper();
  syncAdvanced();
  if (sdlg.open) settingsUI.refresh();
  document.body.dataset.mode = state.activeProfile;
  iconCache.clear();
  applyNight();
  applyWidgetsShown();
  applySearchOn();
  searchUI.refresh();
  bookmarks.sync(!!state.settings.bookmarksStrip).then(() => fitTopbar());
  renderProfiles();
  if (!document.activeElement?.closest?.('.widget')) widgets.reset();
  if (!document.querySelector('dialog[open]')) renderDock();
  loadIcons(state.profiles.flatMap((p) => p.apps)); // folders in other spots catch up too
  syncFocusRules(state);
}

async function applySyncedState(remote) {
  state = normalize(mergeSyncPayload(state, remote));
  selfWrite = true;
  try {
    await store.set({ state });
  } finally {
    setTimeout(() => (selfWrite = false), 50);
  }
  applyStateToUI();
}

const FOOTER_TIP_KEY = 'tip:footerDismissed';
async function showFooterTip() {
  const got = await store.get(FOOTER_TIP_KEY);
  if (got[FOOTER_TIP_KEY]) return;
  const el = document.createElement('div');
  el.className = 'footer-tip';
  el.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.textContent = "Hide Chrome's footer: right-click the bar at the bottom → Hide footer on New Tab page";
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'upd-x';
  btn.setAttribute('aria-label', 'Dismiss tip');
  btn.title = 'Dismiss';
  btn.innerHTML = X_ICON;
  btn.addEventListener('click', () => {
    store.set({ [FOOTER_TIP_KEY]: true });
    el.classList.remove('in');
    setTimeout(() => el.remove(), 300);
  });
  el.append(text, btn);
  document.body.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
}

async function boot() {
  store.remove('watch:youtube'); // Keep watching no longer supports YouTube
  store.remove('gacc:seen');     // the old Gmail-page account list (accounts now come from Gmail's feed)
  const got = await store.get('state');
  const firstNotes = !got.state?.notesAdded; // Notes was just added to the bar: keep that
  state = normalize(got.state?.profiles ? got.state : freshState());
  if (state.settings.syncEnabled) {
    const remote = await sync.init(state);
    if (remote) {
      state = normalize(mergeSyncPayload(state, remote));
      await store.set({ state });
    }
  }
  if (state !== got.state || firstNotes) await store.set({ state });
  // Load every mode's icons before widgets draw, so app folders show real icons, not letters.
  await loadIcons(state.profiles.flatMap((p) => p.apps));
  document.body.dataset.mode = state.activeProfile;
  if (state.settings.wallDaily) await rotateDailyWallpaper();
  applyTypeStyle();
  initSettings();
  applyWallpaper();
  applyNight();
  applyWidgetsShown();
  applySearchOn(); searchUI.refresh();
  if (state.settings.bookmarksStrip) {
    const bmOk = await bookmarks.sync(true);
    if (!bmOk) { state.settings.bookmarksStrip = false; await store.set({ state }); }
  } else {
    await bookmarks.sync(false);
  }
  if (state.settings.tabsPanel) {
    const tpOk = (await hasTabsPermission()) && (await tabsPanel.sync(true));
    if (!tpOk) { state.settings.tabsPanel = false; await store.set({ state }); }
  } else {
    await tabsPanel.sync(false);
  }
  if (state.settings.saveMenu && !(await hasContextMenuPermission())) {
    state.settings.saveMenu = false;
    await store.set({ state });
  }
  if (state.settings.dockAutoFill) {
    const perm = state.settings.dockAutoFillSource === 'bookmarks' ? 'bookmarks' : 'topSites';
    if (await hasOptionalPermission(perm)) await autoFillDock();
    else { state.settings.dockAutoFill = false; await store.set({ state }); }
  }
  await cleanupExpiredFocus();
  if (state.settings.focusMode) {
    await syncFocusRules(state);
  }
  tick();
  renderProfiles();
  await evaluateSchedule();
  await renderDock();
  // The widgets' area ends above the bar and Keep watching: lay them out once those are drawn.
  await renderContinue().catch(() => {});
  showWidgetsFirst();
  refreshWeather();
  addGoogleFolder();
  setTimeout(showClockFirst, 1500); // a wallpaper that never loads still gets its clock
  setTimeout(showWidgetsFirst, 1500); // and widgets show even if something above got stuck
  setTimeout(() => showUpdate(), 1500); // after the page has settled
  setTimeout(() => sayUpdated(), 900);
  setTimeout(() => showFooterTip(), 1800);

  document.body.dataset.booted = '1';
  setTimeout(() => { booted = true; }, 600);
  // Notes opens from its tile, search or a folder via #notes.
  const notesFromHash = () => {
    if (location.hash === '#focus') {
      history.replaceState(null, '', location.pathname + location.search);
      if (isPomodoroFocusing(state)) {
        uiAlert({ title: 'Focus mode is on', message: 'Stay focused — distracting sites are paused while your Pomodoro timer runs.' });
      }
      return;
    }
    if (location.hash !== '#notes') return;
    history.replaceState(null, '', location.pathname + location.search);
    openNotes();
  };
  addEventListener('hashchange', notesFromHash);
  notesFromHash();
  // Keep several open tabs in sync, and pick up Prime Video progress live.
  store.onChange(async (changes) => {
    if (changes[FOOTER_TIP_KEY]?.newValue) $('.footer-tip')?.remove();
    if (Object.keys(changes).some((k) => k.startsWith('watch:') && k !== 'watch:netflix-art')) renderContinue();
    if (!changes.state || selfWrite) return;
    const fresh = (await store.get('state')).state;
    if (!fresh) return;
    state = normalize(fresh);
    applyStateToUI();
  });
}
boot();
