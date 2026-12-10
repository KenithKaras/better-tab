import { test, expect, startHttpServer, headlessClick, contrastRatio } from './fixtures.mjs';

test.describe('Bookmarks strip & Tabs panel', () => {
  test('Bookmarks: textContent XSS safety, javascript: ignored, popovers, All search, live update, <900px hide', async ({ newtab }) => {
    await newtab.evaluate(async () => {
      const folder = await chrome.bookmarks.create({ parentId: '1', title: 'Dev' });
      await chrome.bookmarks.create({ parentId: folder.id, title: 'MDN', url: 'https://developer.mozilla.org/' });
      await chrome.bookmarks.create({ parentId: '1', title: '<img src=x onerror=alert(1)>', url: 'https://example.com/safe' });
      await chrome.bookmarks.create({ parentId: '1', title: 'Bookmarklet', url: 'javascript:alert(1)' });
      const { state } = await chrome.storage.local.get('state');
      state.settings.bookmarksStrip = true;
      await chrome.storage.local.set({ state });
    });
    await newtab.reload();
    await newtab.waitForSelector('body[data-booted="1"]');
    await newtab.waitForSelector('#bmStrip:not([hidden])');
    await expect(newtab.locator('body')).toHaveClass(/has-bm/);

    // Hostile title rendered as textContent, no <img> injected, javascript: bookmarklet skipped.
    const xssPill = newtab.locator('#bmStrip .bm-pill', { hasText: '<img src=x onerror=alert(1)>' });
    await expect(xssPill).toBeVisible();
    expect(await xssPill.locator('img[src="x"]').count()).toBe(0);
    await expect(newtab.locator('#bmStrip .bm-pill', { hasText: 'Bookmarklet' })).toHaveCount(0);

    // Folder popover (#bmStrip .bm-pill, .bm-all: Chromium 145 --headless drops CDP locator.click())
    await headlessClick(newtab.locator('#bmStrip .bm-pill', { hasText: 'Dev' }), '#bmStrip .bm-pill');
    await expect(newtab.locator('.bm-popover .bm-row', { hasText: 'MDN' })).toBeVisible();
    await newtab.keyboard.press('Escape');

    // All panel search
    await headlessClick(newtab.locator('#bmStrip .bm-all'), '#bmStrip .bm-all');
    await newtab.locator('.bm-popover .bm-search').fill('MDN');
    await expect(newtab.locator('.bm-popover .bm-row', { hasText: 'MDN' })).toBeVisible();
    await newtab.keyboard.press('Escape');

    // Live update on rename
    await newtab.evaluate(async () => {
      const [hit] = await chrome.bookmarks.search({ title: '<img src=x onerror=alert(1)>' });
      if (hit) await chrome.bookmarks.update(hit.id, { title: 'Renamed Safe' });
    });
    await expect(newtab.locator('#bmStrip .bm-pill', { hasText: 'Renamed Safe' })).toBeVisible();

    // Hidden below 900px
    await newtab.setViewportSize({ width: 850, height: 700 });
    await expect(newtab.locator('#bmStrip')).toBeHidden();
  });

  test('Tabs panel T1-T11: recently closed, open now, pinned, search, keyboard, live listeners only when open', async ({ context, newtab }) => {
    const srv = await startHttpServer();
    try {
      await expect(newtab.locator('#tabsBtn')).toBeHidden(); // T1: off by default

      await newtab.evaluate(async () => {
        const { state } = await chrome.storage.local.get('state');
        state.settings.tabsPanel = true;
        await chrome.storage.local.set({ state });
      });
      await newtab.reload();
      await newtab.waitForSelector('body[data-booted="1"]');
      await newtab.waitForSelector('#tabsBtn:not([hidden])');

      // Open 5 fixture pages, pin one, close one so sessions has a recently closed entry.
      const pages = [];
      for (let i = 1; i <= 5; i++) {
        const p = await context.newPage();
        await p.goto(`${srv.baseUrl}/p${i}?title=Page+${i}`);
        pages.push(p);
      }
      await newtab.evaluate(async () => {
        const tabs = await chrome.tabs.query({});
        const p1 = tabs.find((t) => (t.title || '').includes('Page 1'));
        if (p1) await chrome.tabs.update(p1.id, { pinned: true });
      });
      await pages[4].close();
      await newtab.waitForTimeout(200);

      // T9: zero tab/session listeners attached while panel is closed.
      const listenersClosed = await newtab.evaluate(() => ({
        created: chrome.tabs.onCreated.hasListeners(),
        removed: chrome.tabs.onRemoved.hasListeners(),
        sessions: chrome.sessions.onChanged.hasListeners(),
      }));
      expect(listenersClosed.created).toBe(false);
      expect(listenersClosed.removed).toBe(false);
      expect(listenersClosed.sessions).toBe(false);

      // Open panel -> Recently closed
      await newtab.bringToFront();
      // #tabsBtn, .tp-seg, .tp-close: Chromium 145 --headless drops CDP locator.click()
      await headlessClick(newtab.locator('#tabsBtn'), '#tabsBtn');
      await expect(newtab.locator('#tabsPopover')).toBeVisible();
      await expect(newtab.locator('#tabsPopover .tp-item', { hasText: 'Page 5' })).toBeVisible();

      // Switch to Open now -> Page 1..4 listed, New Tab NOT listed, pinned glyph present
      await headlessClick(newtab.locator('#tabsPopover .tp-seg', { hasText: 'Open now' }), '#tabsPopover .tp-seg');
      await expect(newtab.locator('#tabsPopover .tp-item', { hasText: 'Page 1' })).toBeVisible();
      await expect(newtab.locator('#tabsPopover .tp-item', { hasText: 'New Tab' })).toHaveCount(0);
      await expect(newtab.locator('#tabsPopover .tp-glyph[title="Pinned"]')).toHaveCount(1);

      // Search filters live
      await newtab.locator('#tabsPopover .bm-search').fill('page 2');
      await expect(newtab.locator('#tabsPopover .tp-item', { hasText: 'Page 2' })).toBeVisible();
      await expect(newtab.locator('#tabsPopover .tp-item', { hasText: 'Page 3' })).toHaveCount(0);
      await newtab.locator('#tabsPopover .bm-search').evaluate((el) => {
        el.value = '';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });

      // T11: Night mode + light wallpaper keeps #tabsPopover readable
      await newtab.evaluate(() => {
        document.body.classList.add('night', 'wall-light-top');
      });
      const tpColors = await newtab.locator('#tabsPopover').evaluate((el) => {
        const cs = getComputedStyle(el);
        return { fg: cs.color, bg: cs.backgroundColor };
      });
      expect(contrastRatio(tpColors.fg, tpColors.bg)).toBeGreaterThanOrEqual(4.5);

      // Close row via x
      await headlessClick(newtab.locator('#tabsPopover .tp-row-wrap', { hasText: 'Page 4' }).locator('.tp-close'), '.tp-close');
      await expect(newtab.locator('#tabsPopover .tp-item', { hasText: 'Page 4' })).toHaveCount(0);

      // Keyboard Escape closes
      await newtab.locator('#tabsPopover .bm-search').evaluate((el) => {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      await expect(newtab.locator('#tabsPopover')).toBeHidden();
    } finally {
      await srv.close();
    }
  });
});
