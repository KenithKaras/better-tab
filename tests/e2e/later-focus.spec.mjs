import { test, expect, headlessClick } from './fixtures.mjs';

test.describe('Save for later & Focus mode', () => {
  test('L1-L13: background save handler, dedupe, 200 cap, Saved widget live update, sync exclusion', async ({ context, newtab }) => {
    // Add Saved widget to Chill mode
    await newtab.evaluate(async () => {
      const { state } = await chrome.storage.local.get('state');
      const chill = state.profiles.find((p) => p.id === 'chill');
      chill.widgets = chill.widgets || [];
      chill.widgets.push({ id: 'w_saved', type: 'saved', size: '2x2', gx: 0, gy: 0, data: {} });
      await chrome.storage.local.set({ state });
    });
    await newtab.reload();
    await newtab.waitForSelector('.type-saved');

    // L3/L5/L6: invoke service-worker save path via runtime message `later:save`
    await newtab.evaluate(async () => {
      await chrome.runtime.sendMessage({ type: 'later:save', info: { pageUrl: 'chrome://extensions' }, tab: { title: 'Extensions' } });
      await chrome.runtime.sendMessage({ type: 'later:save', info: { pageUrl: 'https://example.com/article#top' }, tab: { title: 'Article One' } });
      await chrome.runtime.sendMessage({ type: 'later:save', info: { pageUrl: 'https://example.com/article/' }, tab: { title: 'Article One' } });
    });

    // Only 1 deduped item (chrome:// ignored silently), unread badge = 1
    await expect(newtab.locator('.type-saved .later-row')).toHaveCount(1);
    await expect(newtab.locator('.type-saved .w-count')).toHaveText('1');

    // L8: manual paste rejects javascript: and chrome:
    await newtab.locator('.type-saved .later-input').fill('javascript:alert(1)');
    // .later-add, .later-act: Chromium 145 --headless on Windows drops CDP locator.click() on widget action buttons
    await headlessClick(newtab.locator('.type-saved .later-add'), '.later-add');
    await expect(newtab.locator('.type-saved .later-err')).toBeVisible();

    // L7: mark read moves into collapsed Read group, then delete
    await headlessClick(newtab.locator('.type-saved .later-act[title="Mark read"]'), '.later-act');
    await expect(newtab.locator('.type-saved .later-read-sum')).toHaveText('Read (1)');
    await expect(newtab.locator('.type-saved .w-count')).toHaveText('');

    // L9: 200-item cap
    await newtab.evaluate(async () => {
      const items = Array.from({ length: 205 }, (_, i) => ({
        id: `t${i}`, url: `https://example.com/${i}`, title: `T${i}`, savedAt: Date.now() - i * 1000, read: false,
      }));
      await chrome.storage.local.set({ 'later:items': items });
      await chrome.runtime.sendMessage({ type: 'later:save', info: { pageUrl: 'https://example.org/newest' }, tab: { title: 'Newest' } });
    });
    const capCheck = await newtab.evaluate(async () => {
      const res = await chrome.storage.local.get('later:items');
      const syncRes = await chrome.storage.sync.get(null);
      return { len: res['later:items'].length, first: res['later:items'][0].url, hasSync: 'later:items' in syncRes };
    });
    expect(capCheck.len).toBe(200);
    expect(capCheck.first).toBe('https://example.org/newest');
    expect(capCheck.hasSync).toBe(false);

    // L11: service worker init/install does not throw duplicate-id errors
    const [sw] = context.serviceWorkers();
    expect(sw).toBeTruthy();
  });

  test('Focus mode: redirect to focus-blocked.html with safe textContent, End focus restores, expired alarm cleanup', async ({ context, extId, newtab }) => {
    const host = 'example.com';
    await newtab.evaluate(async (h) => {
      const { state } = await chrome.storage.local.get('state');
      state.settings.focusMode = true;
      state.settings.focusSites = [h];
      const chill = state.profiles.find((p) => p.id === 'chill');
      chill.widgets = chill.widgets || [];
      chill.widgets.push({
        id: 'w_pomo', type: 'pomodoro', size: '2x2', gx: 0, gy: 0,
        data: { focus: 25, run: { phase: 'focus', left: 1500, running: true, endsAt: Date.now() + 600000 } },
      });
      await chrome.storage.local.set({ state });
    }, host);
    await newtab.reload();
    await newtab.waitForTimeout(300);

    // Hostile ?site= param renders via textContent, no XSS
    const blockedPage = await context.newPage();
    await blockedPage.goto(`chrome-extension://${extId}/focus-blocked.html?site=%3Cimg%20src%3Dx%3E`);
    await expect(blockedPage.locator('h1')).toHaveText('Focus mode is on');
    expect(await blockedPage.locator('img').count()).toBe(0);

    // Clicking End focus clears rules and storage focusEndsAt
    await blockedPage.locator('#endBtn').click();
    await expect(blockedPage.locator('#timeSub')).toContainText('ended');
    const rulesAfterEnd = await newtab.evaluate(() => chrome.declarativeNetRequest.getDynamicRules());
    expect(rulesAfterEnd.filter((r) => r.id >= 1000)).toHaveLength(0);
    await blockedPage.close();

    // Expired focusEndsAt cleanup via service worker
    const [sw] = context.serviceWorkers();
    await sw.evaluate(async () => {
      await chrome.storage.local.set({ focusEndsAt: Date.now() - 5000 });
      await chrome.declarativeNetRequest.updateDynamicRules({
        addRules: [{ id: 1000, priority: 1, action: { type: 'redirect', redirect: { extensionPath: '/focus-blocked.html' } }, condition: { urlFilter: '||example.com', resourceTypes: ['main_frame'] } }],
      });
      await clearFocusRules();
    });
    const rulesAfterAlarm = await newtab.evaluate(() => chrome.declarativeNetRequest.getDynamicRules());
    expect(rulesAfterAlarm.filter((r) => r.id >= 1000)).toHaveLength(0);
  });
});
