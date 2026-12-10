// @ts-check
// Modes, default settings, and per-mode settings splitting.

export const DEFAULT_SETTINGS = {
  brandfetchId: '',
  clock24: false,
  clockMini: false,    // small clock in the top bar instead of the big one
  night: false,
  barStyle: 'bar',     // 'bar' | 'drawer'
  barCount: 10,        // icons visible in the app bar
  barScale: 100,       // % size of the app bar and its icons
  showAdvanced: false,
  widgetsShown: true,      // top-right button shows / hides widgets
  searchOn: true,          // search bar above the bar / Keep watching
  searchEngine: 'google',  // last service used in the search bar
  watchOn: true,           // Keep watching row; off gives widgets more room
  watchInWork: false,      // Keep watching also in Work mode
  continueWatching: true, // Keep watching: Prime Video
  watchNetflix: true,      // Keep watching: Netflix
  watchHotstar: true,      // Keep watching: JioHotstar
  modesOn: true,           // false = one mode: no Chill/Work switcher
  splitModes: false,       // "Separate setups": Chill and Work keep their own settings
  updateCheck: false,      // once a day, ask GitHub whether a newer BetterTab is out (off on fork by default)
  weatherOn: false,        // off until you turn it on (it needs a location)
  weatherUnit: 'celsius',  // 'celsius' | 'fahrenheit'
  weatherLoc: null,        // null = not set yet, { auto: true } = my location, else a city { name, lat, lon }
  clockScale: 100,     // % of the default clock size
  clockWeight: 400,    // 200–700 (variable font)
  clockColor: 'default', // 'default' (white, or dark on a light wallpaper) | 'white' | 'dark' | 'w0'–'w4' | 'custom'
  clockCustom: '#ffb36b',  // the colour picker's choice
  wallBlur: 0,             // 0–20: how much the wallpaper is blurred
  clockFade: 0,            // 0–100: how much the clock fades out toward its bottom
  bookmarksStrip: false,   // slim bookmarks strip at top center (optional bookmarks permission)
  bookmarksOther: true,    // show "Other bookmarks" in the All bookmarks panel
  syncEnabled: false,      // sync apps, modes and settings across Chrome browsers
  backupWallpapers: false, // include custom wallpapers in Backup export
  wallDaily: false,        // rotate wallpaper once a day
  videoWallOn: false,      // allow MP4 / WebM video wallpapers
  dockAutoFill: false,     // fill empty dock slots from top sites or bookmarks
  dockAutoFillSource: 'topSites', // 'topSites' | 'bookmarks'
  focusMode: false,        // block distracting sites while Pomodoro focus timer runs
  focusSites: [],          // distracting hostnames (per-site host access requested on add)
  extraWidgetsOn: false,   // show Countdown, Habit tracker, RSS, Stocks/Crypto, Now playing in + -> Widgets
  commandPaletteOn: false, // Ctrl+K command palette
  scheduleOn: false,       // automatically switch modes by time of day
  scheduleRules: [],       // up to 4 { id, days: number[], start: 'HH:MM', end: 'HH:MM', mode }
  scheduleDefault: 'chill', // fallback mode when no schedule rule matches
  tabsPanel: false,        // recently closed + open tabs popover (optional sessions + tabs)
  saveMenu: false,         // right-click "Save to BetterTab" context menu (optional contextMenus)
  backupLater: true,       // include Saved links in Backup export
};

export const CLOCK_KEYS = ['clock24', 'clockMini', 'clockScale', 'clockWeight', 'clockColor', 'clockCustom', 'clockFade'];

// Settings that always stay the same in both modes, even with separate setups.
export const SHARED_KEYS = [
  'searchEngine', 'searchApps', 'searchNewTab', 'searchRemember', 'searchAnywhere', 'searchHints',
  'modesOn', 'splitModes', 'showAdvanced', 'brandfetchId', 'weatherLoc', 'builtinClockTop',
  'updateCheck', 'bookmarksOther', 'syncEnabled', 'backupWallpapers', 'videoWallOn',
  'dockAutoFillSource', 'focusSites', 'extraWidgetsOn', 'commandPaletteOn',
  'scheduleOn', 'scheduleRules', 'scheduleDefault',
];

export const MODES = [
  {
    id: 'chill', name: 'Chill',
    icon: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5c-.6.8-.6 1.7 0 2.5M12 3.5c-.6.8-.6 1.7 0 2.5"/></svg>',
    defaults: [
      ['YouTube', 'https://www.youtube.com/'],
      ['Netflix', 'https://www.netflix.com/'],
      ['Prime Video', 'https://www.primevideo.com/'],
      ['Spotify', 'https://open.spotify.com/'],
    ],
  },
  {
    id: 'work', name: 'Work',
    icon: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12.5h18"/></g></svg>',
    defaults: [
      ['Gmail', 'https://mail.google.com/'],
      ['Calendar', 'https://calendar.google.com/'],
      ['GitHub', 'https://github.com/'],
      ['Notion', 'https://www.notion.so/'],
    ],
  },
];

export const MAX_MODES = 5;
export const EXTRA_MODE_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/></svg>';

/** @param {string} id */
export const modeMeta = (id) => MODES.find((m) => m.id === id);

/** @param {any} st */
export const activeOf = (st) => st.profiles.find((p) => p.id === st.activeProfile);

/**
 * Older versions had "Person 1 / Person 2" profiles: turn them into Chill / Work.
 * @param {any} st
 */
export function migrate(st) {
  if (st.v >= 2 && MODES.every((m) => st.profiles.some((p) => p.id === m.id))) return st;
  const old = st.profiles || [];
  const chillApps = old[0]?.apps || [];
  const workApps = old.slice(1).flatMap((p) => p.apps || []);
  const activeIdx = Math.max(0, old.findIndex((p) => p.id === st.activeProfile));
  return {
    ...st,
    v: 2,
    activeProfile: activeIdx === 0 ? 'chill' : 'work',
    profiles: [
      { id: 'chill', name: 'Chill', apps: chillApps },
      { id: 'work', name: 'Work', apps: workApps },
    ],
  };
}

/**
 * Park the current mode's settings and load the next mode's (keeping shared ones).
 * @param {any} st
 * @param {string} from
 * @param {string} to
 */
export function swapSettings(st, from, to) {
  st.modeSettings[from] = { ...st.settings };
  const next = st.modeSettings[to] ? { ...DEFAULT_SETTINGS, ...st.modeSettings[to] } : { ...st.settings };
  for (const k of SHARED_KEYS) next[k] = st.settings[k];
  st.settings = next;
  st.settingsMode = to;
}
