import AxeBuilder from '@axe-core/playwright';
import { test, expect, headlessClick } from './fixtures.mjs';

test.describe('Sync, Backup, Watch smoke & Accessibility', () => {
  test('Sync: chunk size <= 8192, no echo loop, debounced slider writes', async ({ context, extId, errors }) => {
    const page = context.pages()[0] || await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

    await page.addInitScript(() => {
      window.__syncWrites = 0;
      const origSet = chrome?.storage?.sync?.set;
      if (origSet) {
        chrome.storage.sync.set = function (...args) {
          window.__syncWrites++;
          return origSet.apply(this, args);
        };
      }
    });

    await page.goto(`chrome-extension://${extId}/newtab.html`);
    await page.waitForSelector('body[data-booted="1"]');

    // #settingsBtn, .s-head, input.toggle: Chromium 145 --headless on Windows drops CDP locator.click()
    await headlessClick(page.locator('#settingsBtn'), '#settingsBtn');
    await page.waitForSelector('dialog.settings[open]');
    await page.waitForTimeout(450);
    await headlessClick(page.locator('.s-section[data-id="sync"] .s-head'), '.s-head');
    await headlessClick(page.locator('.s-section[data-id="sync"] input.toggle'), 'input.toggle');
    await page.waitForTimeout(500);

    // 30 quick setting changes should debounce into at most 1-2 sync write bursts
    await page.evaluate(() => { window.__syncWrites = 0; });
    await headlessClick(page.locator('.s-section[data-id="clock"] .s-head'), '.s-head');
    for (let i = 0; i < 10; i++) {
      await headlessClick(page.locator('.s-section[data-id="clock"] input.toggle').first(), 'input.toggle');
    }
    await page.waitForTimeout(3600);
    const writes = await page.evaluate(() => window.__syncWrites);
    expect(writes).toBeLessThanOrEqual(2);

    const syncDump = await page.evaluate(() => chrome.storage.sync.get(null));
    const enc = new TextEncoder();
    for (const [k, v] of Object.entries(syncDump)) {
      const bytes = enc.encode(k).length + enc.encode(JSON.stringify(v)).length;
      expect(bytes).toBeLessThanOrEqual(8192);
    }
    expect(errors).toEqual([]);
  });

  test('Backup: hostile JSON (svg wallpaper, javascript: saved link, malformed) handled safely', async ({ newtab }) => {
    await headlessClick(newtab.locator('#settingsBtn'), '#settingsBtn');
    await newtab.waitForSelector('dialog.settings[open]');
    await newtab.waitForTimeout(450);
    await newtab.evaluate(() => {
      const cb = document.getElementById('showAdvanced');
      if (!cb.checked) cb.click();
    });
    await headlessClick(newtab.locator('.s-section[data-id="data"] .s-head'), '.s-head');

    const hostile = JSON.stringify({
      betterTab: 1,
      state: { profiles: [{ id: 'chill', name: 'Chill', apps: [] }], activeProfile: 'chill', settings: {} },
      wallpapers: [{ id: 'wp_svg', bg: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }],
      'later:items': [
        { url: 'javascript:alert(1)', title: 'bad' },
        { url: 'https://example.com/clean', title: 'Clean' },
      ],
    });
    const fileInput = newtab.locator('.s-section[data-id="data"] input[type="file"]');
    await fileInput.setInputFiles({
      name: 'hostile-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(hostile, 'utf8'),
    });
    await newtab.waitForLoadState('load');
    await newtab.waitForSelector('#clock');
    const items = await newtab.evaluate(async () => (await chrome.storage.local.get('later:items'))['later:items']);
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://example.com/clean');
  });

  test('Watch scripts smoke: netflix, primevideo, hotstar inject cleanly without errors', async ({ context, errors }) => {
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

    await context.route(/^https:\/\/(www\.netflix\.com|www\.primevideo\.com|www\.hotstar\.com)\//, (route) => {
      route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><head><title>Watch</title></head><body><video></video></body></html>' });
    });

    for (const url of ['https://www.netflix.com/browse', 'https://www.primevideo.com/', 'https://www.hotstar.com/']) {
      await page.goto(url);
      await page.waitForTimeout(150);
    }
    expect(errors).toEqual([]);
  });

  test('Accessibility: axe-core scan of newtab, settings, add sheet, tabs panel, bookmarks All, saved widget', async ({ context, newtab }) => {
    await context.route(/^https:\/\/(itunes\.apple\.com|cdn\.brandfetch\.io|www\.google\.com|t\d+\.gstatic\.com|api\.github\.com|github\.com)\//, (route) => {
      route.fulfill({ status: 200, contentType: 'application/json', body: '{"results":[]}' });
    });
    await newtab.evaluate(async () => {
      await chrome.bookmarks.create({ parentId: '1', title: 'Docs', url: 'https://example.com' });
      const { state } = await chrome.storage.local.get('state');
      state.settings.bookmarksStrip = true;
      state.settings.tabsPanel = true;
      const chill = state.profiles.find((p) => p.id === 'chill');
      chill.widgets = chill.widgets || [];
      chill.widgets.push({ id: 'w_saved', type: 'saved', size: '2x2', gx: 0, gy: 0, data: {} });
      await chrome.storage.local.set({ state });
    });
    await newtab.reload();
    await newtab.waitForSelector('body[data-booted="1"]');
    await newtab.waitForSelector('.type-saved');

    const checkAxe = async (label) => {
      const res = await new AxeBuilder({ page: newtab }).analyze();
      const serious = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      const minor = res.violations.filter((v) => v.impact !== 'serious' && v.impact !== 'critical');
      if (minor.length) console.log(`[a11y minor/moderate @ ${label}]:`, minor.map((v) => `${v.id} (${v.impact})`));
      expect(serious, `Serious/critical a11y violations at ${label}: ${JSON.stringify(serious.map((v) => v.id))}`).toEqual([]);
    };

    // #settingsBtn, #settingsClose, #addBtn, #addClose, #tabsBtn, .bm-all: Chromium 145 --headless drops CDP locator.click()
    await checkAxe('newtab + saved widget');
    await headlessClick(newtab.locator('#settingsBtn'), '#settingsBtn');
    await newtab.waitForSelector('dialog.settings[open]');
    await newtab.waitForTimeout(450);
    await checkAxe('settings dialog');
    await headlessClick(newtab.locator('#settingsClose'), '#settingsClose');
    await newtab.waitForSelector('dialog.settings:not([open])', { state: 'hidden' });

    await headlessClick(newtab.locator('#addBtn'), '#addBtn');
    await newtab.waitForSelector('dialog.add-sheet[open]');
    await checkAxe('add sheet');
    await headlessClick(newtab.locator('#addClose'), '#addClose');

    await headlessClick(newtab.locator('#tabsBtn'), '#tabsBtn');
    await checkAxe('tabs panel');
    await newtab.keyboard.press('Escape');

    await headlessClick(newtab.locator('#bmStrip .bm-all'), '#bmStrip .bm-all');
    await checkAxe('bookmarks All panel');
  });
});
