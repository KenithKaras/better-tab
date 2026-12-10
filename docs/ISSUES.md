# Known Limitations and Issues

This document lists known browser limitations, unverified manual flows, and edge cases observed during testing.

## Chrome / Extension Platform Limits
- **Chrome's own top bar, tab strip, and New Tab footer cannot be removed by an extension.** BetterTab provides an in-page **Bookmarks strip** (**Settings → Bookmarks**) so you can hide Chrome's bookmarks bar (`Ctrl+Shift+B`), and shows a one-time tip to right-click Chrome's bottom footer → **Hide footer on New Tab page**.
- **Address bar focus on new tab:** Chrome focuses the omnibox when opening a new tab, so keyboard shortcuts (`/` to search, `Ctrl+K` / `⌘+K`) only work after clicking inside the page.

## Behaviors Not Automated (Manual-Test Only)
The following flows cannot be exercised end-to-end in headless Playwright Chromium and require manual verification in desktop Chrome (see [TESTING.md](../TESTING.md)):
- **Interactive `chrome.permissions.request` Allow/Deny prompts** and revoking optional permissions in `chrome://extensions → Details`.
- **Native OS right-click context menu rendering** for **Save to BetterTab** (background `later:save` handler and menu registration/cleanup are tested via the service worker, not the OS menu UI).
- **Real Netflix / Prime Video / JioHotstar playback** (**Keep watching** is only smoke-tested against local HTML fixtures).
- **Real cross-device Chrome Sync** (automated tests verify chunking, exclusions, and debounce against Chromium's local `chrome.storage.sync` emulation).
- **Companion theme (`BetterTab-Theme/`)** visual matching and `dist/BetterTab.zip` manual **Load unpacked** check.

## Observed Behavior & Caveats
- **Icon scanning for unpermitted sites:** Because BetterTab no longer requests `<all_urls>` by default, sites without host permission skip direct HTML/manifest scraping (avoiding CORS console errors) and fall back to Google/Chrome favicons or a generated letter tile unless host access is granted when adding the app.
- **Headless Chromium CDP click quirk:** Under Windows Chromium 145 `--headless`, CDP `Input.dispatchMouseEvent` (`locator.click()`) intermittently drops clicks on several extension-page controls; E2E tests verify `document.elementFromPoint` hit-testing before invoking DOM `el.click()` on those controls.
- **Accessibility minor/moderate findings:** `@axe-core/playwright` passes with zero `serious` or `critical` violations across all tested views, with minor/moderate landmark/heading notices (`aria-allowed-role`, `landmark-one-main`, `page-has-heading-one`, `region`) left as-is to preserve the minimal new-tab DOM structure.
