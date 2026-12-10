# Changelog

All notable changes to BetterTab are documented in this file in [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format.

## 1.2.0

### Added
- **Mode auto-switch (Schedule):** `js/schedule.js` and **Settings → Modes → Schedule** to switch modes automatically by day/time (including midnight-crossing rules) while respecting manual overrides until the next rule boundary.
- **Tabs panel:** `#tabsBtn` and `js/tabs-panel.js` behind **Settings → Tabs & saved** (optional `sessions` and `tabs` permissions) for searching and restoring recently closed tabs/windows and switching/closing open tabs.
- **Save for later:** **Saved** widget (`js/later.js`, `js/later-core.js`, `js/widgets-extra.js`), optional **Save to BetterTab** right-click menu (`js/background.js`, optional `contextMenus` + `activeTab`), live storage updates, and Backup export/import (`Include saved links`).
- **Focus mode:** `js/focus.js`, `js/background.js`, and `focus-blocked.html` using `declarativeNetRequestWithHostAccess`, `alarms`, and per-site optional host permissions tied to Pomodoro sessions.
- **Sync, Backup & Wallpapers:** Optional `chrome.storage.sync` chunking (`js/sync.js`), custom wallpapers in Backup export/import (`js/wallstore.js`), daily wallpaper rotation, and optional muted video wallpapers.
- **Productivity & UI:** Live midnight-refreshing calendar icon, default To-do + Pomodoro widgets on fresh Work mode, dock auto-fill from `topSites`/`bookmarks`, command palette (`Ctrl+K` / `⌘+K`, `js/cmd-palette.js`), and Countdown/Habits/RSS/Markets/Now-playing widgets.
- **Dev testing (not shipped in extension):** `tests/` static checks, pure unit tests, and Playwright E2E + `@axe-core/playwright` suite (`npm test`, `npm run pack`).

### Changed
- **Search bar:** Updated placeholder to `"Search or press /"`, added focus glow, and clarified the `"click the page, then press /"` hint in UI and README.
- **Focus mode permissions:** Migrated from disallowed optional `declarativeNetRequest` to required `declarativeNetRequestWithHostAccess` + `alarms` with per-site `optional_host_permissions`.

### Fixed
- **Unreadable `<select>` dropdowns:** Styled `select`, `select option`, and `select optgroup` with explicit dark background (`#14262b`), `var(--text)`, and `color-scheme: dark` on dialogs/popovers in `styles.css`.
- **`ResizeObserver` loop errors:** Coalesced `ResizeObserver` callbacks with `requestAnimationFrame` in `js/app.js`, `js/bookmarks.js`, `js/engine.js`, `js/widgets.js`, and `js/widgets-more.js` (and guarded `shapeRing()` against `NaN` in `js/widgets-more.js`).
- **ARIA violations:** Added `role="radiogroup"`/`role="radio"` on `#popSets` and `aria-selected` on `#addTabs` (`newtab.html`, `js/app.js`, `styles.css`).
- **`javascript:`/`chrome:` URLs in forms:** `normalizeUrl()` in `js/icons.js` and `later-form` validation in `js/widgets-extra.js` / `js/later-core.js` reject non-HTTP(S) schemes instead of prepending `https://`.
- **CORS console errors in icon scanning:** `js/icons.js` checks `chrome.permissions.contains` (`hasOriginAccess`) before direct scraping and passes `redirect: 'manual'` in `scanPage()`.
- **`e.target.matches` crash:** Guarded non-Element event targets in `js/app.js` with `e.target?.matches?.(...)`.
- **Watch script timers:** Replaced remaining `setInterval` usage in `js/watch-core.js` and `js/watch-prime.js` with `MutationObserver` and chained `setTimeout`.

### Security
- **Host permissions narrowed:** Replaced broad `<all_urls>` with explicit `host_permissions` (including `https://*.gstatic.com/*`) plus per-origin `optional_host_permissions` requested on app add or Focus site add.
- **Updater SHA-256 verification:** Release updater verifies SHA-256 checksums before writing files (`js/updates.js`).
- **XSS-safe rendering:** All bookmark, tab, saved-link, and Focus block-page user/page strings render via `textContent` and DOM APIs; SVG wallpapers are rejected on backup import.

## 1.1.0

### Added
- **Bookmarks strip:** `js/bookmarks.js` and **Settings → Bookmarks** (optional `bookmarks` permission) with folder popovers, searchable **All** panel, `chrome://` tab routing, and live bookmark updates.
- **Companion theme:** Separate `BetterTab-Theme/` unpacked MV3 theme matching the dark teal mountain wallpaper, plus a one-time dismissible tip for hiding Chrome's bottom New Tab footer.

### Fixed
- **Missing `identity` permission:** Added `"identity"` to `manifest.json` so Pinterest OAuth (`chrome.identity.launchWebAuthFlow`) works.
- **Date clipped on short windows:** Clamped `.time` top offset to `max(var(--clock-top, 14vh), 44px)` (`74px` when `.has-bm` is active).
- **Dock hiding apps on wide screens:** Raised default `barCount` from `8` to `10` while keeping `max-width: 94vw`.
- **Top-right button accessibility:** Verified `aria-label` and visible focus rings on `#widgetsBtn` and `#nightBtn`.
- **Storage quota errors swallowed:** Stopped suppressing quota errors in `js/quiet-errors.js` and surfaced a one-time `uiAlert`.
- **Watch script polling:** Replaced continuous `setInterval` polling in `js/watch-netflix.js`, `js/watch-hotstar.js`, and `js/watch-prime.js` with `MutationObserver` / visibility-gated checks.
