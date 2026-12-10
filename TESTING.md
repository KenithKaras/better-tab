# Testing Guide

## Automated (`npm test`)

Run `npm test` (runs `npm run test:unit` followed by `npm run test:e2e`), or run `npm run pack` to build `dist/BetterTab.zip`.

### Static & Unit (`npm run test:unit`)
- **`tests/static.test.mjs`**: `node --check` on all `js/*.js` files; `JSON.parse` on `manifest.json` and `BetterTab-Theme/manifest.json`; disallowed `optional_permissions` check; manifest file-reference existence check; `manifest.version` vs `CHANGELOG.md`; banned patterns (`console.warn`, `console.error`, `eval(`, `new Function(`, `document.write`, `setInterval` in `js/watch-*.js`, dynamic `innerHTML` in `bookmarks.js`, `tabs-panel.js`, `later*.js`, `sync.js`); content-script isolation from `store.js`/`ui-dialog.js`.
- **`tests/unit/schedule.test.mjs` (`S10`)**: `resolveScheduledMode` weekday window, midnight crossing (`segmentId` continuity), first-match-wins, default fallback, deleted mode skipped, manual-override segment boundaries.
- **`tests/unit/sync.test.mjs`**: `chunkString` `<= 8192` bytes with multi-byte characters, token/device-local exclusions, stale chunk cleanup & round trip, `updatedAt` stale-remote rejection, echo guard.
- **`tests/unit/later-core.test.mjs`**: `http`/`https` allowlist, fragment/trailing-slash dedupe, 200-item cap (drops oldest read first), URL (`2048`) and title (`300`) length caps, `javascript:`/`chrome:`/`data:` rejection.
- **`tests/unit/backup.test.mjs`**: `parseBackupJson` malformed-JSON safety, `later:items` sanitization, `dataUrlToBlob` PNG/JPEG/WebP-only allowlist (rejects SVG), 8 MB per-item cap, 10-wallpaper import cap.
- **`tests/unit/url-safety.test.mjs`**: `classifyUrl` (`http`/`https`/`ftp`/`file` web, `chrome://` tab routing, `javascript:`/`data:` ignored).
- **`tests/unit/updates.test.mjs`**: `compareVersions` semver/v-tag ordering and `installUpdate` refusal while `REPO === UPSTREAM_REPO`.

### End-to-End (`npm run test:e2e`)
Every E2E test attaches `console` (error/warning) and `pageerror` listeners and asserts zero unexpected errors/warnings at teardown:
- **`R1` (`core-layout.spec.mjs`)**: Boot, double reload, Chill/Work mode switch and persistence.
- **`Layout/overlap` (`core-layout.spec.mjs`)**: No overlap between `#profiles`, `.bm-strip`, `#tabsBtn`, `#widgetsBtn`, `#nightBtn`, and `#date`; `#date` `top >= 0`; `#dock` within `94vw` across `900, 1000, 1100, 1280, 1400, 1600` × `500, 800` (screenshots saved to `test-results/`).
- **`Select contrast` (`core-layout.spec.mjs`)**: Computed contrast ratio `>= 4.5` for every `<select>` and `<option>` in Settings.
- **`Reduced motion` (`core-layout.spec.mjs`)**: `prefers-reduced-motion: reduce` leaves zero running CSS animations on `.bm-strip` and `#tabsPopover`.
- **`Schedule S1–S9` (`schedule.spec.mjs`)**: Using `page.clock` — off by default, weekday rule auto-switch, end-of-window return, manual override retention until next boundary, validation error on equal start/end, midnight crossing, deleted mode skipped, single-mode hides schedule.
- **`Bookmarks` (`bookmarks-tabs.spec.mjs`)**: `textContent` XSS safety (`<img src=x onerror=alert(1)>`), `javascript:` ignored, folder popover, **All** search, live rename update, `<900px` hide, `has-bm` class.
- **`Tabs panel T1–T11` (`bookmarks-tabs.spec.mjs`)**: Off by default, **Recently closed**, **Open now** window grouping (excluding newtab), pinned glyph, search filter, `×` close row, `Escape` close, zero tab/session listeners attached when closed.
- **`Save for later L1–L13` (`later-focus.spec.mjs`)**: Service worker `later:save` handler, `chrome://` ignored, dedupe, 200-item cap, **Saved** widget live update, mark read (`✓`) / **Read** group, manual paste rejects `javascript:`, `later:items` excluded from `chrome.storage.sync`.
- **`Focus mode` (`later-focus.spec.mjs`)**: Redirect to `focus-blocked.html`, hostile `?site=` `textContent` safety, **End focus** clears dynamic rules, expired `focusEndsAt` alarm cleanup in service worker.
- **`Sync` (`sync-backup-watch-a11y.spec.mjs`)**: Chunk size `<= 8192` bytes, no echo loop, debounced writes across 10 rapid changes.
- **`Backup` (`sync-backup-watch-a11y.spec.mjs`)**: Hostile backup JSON (`svg` wallpaper, `javascript:` saved link) rejected/sanitized safely.
- **`Watch scripts smoke` (`sync-backup-watch-a11y.spec.mjs`)**: Netflix, Prime Video, and Hotstar fixture pages inject without console errors.
- **`Accessibility` (`sync-backup-watch-a11y.spec.mjs`)**: `@axe-core/playwright` scan of newtab + **Saved** widget, Settings dialog, Add sheet, Tabs panel, and Bookmarks **All** panel (fails on serious/critical violations).

---

## Manual only (cannot be automated in headless Chromium)

1. **Real Chrome permission prompts (Allow / Deny):**
   - In **Settings → Bookmarks / App bar / Tabs & saved**, toggle each optional feature ON → click **Deny/Block** (verify toggle reverts) → toggle ON again → click **Allow** (verify feature activates) → revoke in `chrome://extensions → Details` (verify feature turns OFF).
   - In **+ → Add a link** or **Settings → Focus mode**, add a site and verify the single-origin `optional_host_permissions` prompt.
2. **Native right-click context menu:**
   - Enable **Settings → Tabs & saved → Right-click menu: Save to BetterTab**, right-click a webpage and a link, click **Save to BetterTab**, and confirm it appears in **Saved** (and survives a full Chrome restart with no duplicate menu items).
3. **Real Chrome New Tab footer hide:**
   - Right-click Chrome's bottom footer bar on a new tab → click **Hide footer on New Tab page**.
4. **Real Netflix / Prime Video / JioHotstar playback:**
   - Play a video on Netflix, Prime Video, or JioHotstar for ~5 seconds, then open a new tab and confirm the **Keep watching** card updates.
5. **Real cross-device Chrome Sync:**
   - Enable **Settings → Sync → Sync across browsers** on two Chrome instances signed into the same Google account and confirm settings/apps/modes sync across devices.
6. **Companion Chrome theme (`BetterTab-Theme/`):**
   - Load `BetterTab-Theme/` via `chrome://extensions → Load unpacked` and visually confirm the toolbar/tab strip matches the dark teal wallpaper.
7. **Web Store packaging:**
   - Run `npm run pack` and verify `dist/BetterTab.zip` loads cleanly via `chrome://extensions` with no `node_modules/`, `tests/`, or `BetterTab-Theme/` included.
