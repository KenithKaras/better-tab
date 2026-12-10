import { test, expect, headlessClick } from './fixtures.mjs';

test.describe('Extra features coverage (Command palette, Wallpapers, Dock auto-fill, Extra widgets, Calendar icon)', () => {
  test('Command palette: off by default, Ctrl+K opens, typing filters, Esc closes', async ({ newtab }) => {
    // Off by default
    await newtab.keyboard.press('Control+k');
    await expect(newtab.locator('dialog.cmd-dlg[open]')).toHaveCount(0);

    // Enable commandPaletteOn
    await newtab.evaluate(async () => {
      const { state } = await chrome.storage.local.get('state');
      state.settings.commandPaletteOn = true;
      await chrome.storage.local.set({ state });
    });
    await newtab.reload();
    await newtab.waitForSelector('body[data-booted="1"]');

    await newtab.keyboard.press('Control+k');
    await expect(newtab.locator('dialog.cmd-dlg[open]')).toBeVisible();
    const totalRows = await newtab.locator('dialog.cmd-dlg .cmd-row').count();
    expect(totalRows).toBeGreaterThan(2);

    await newtab.locator('dialog.cmd-dlg .cmd-input').fill('work');
    const filteredRows = await newtab.locator('dialog.cmd-dlg .cmd-row').count();
    expect(filteredRows).toBeGreaterThan(0);
    expect(filteredRows).toBeLessThan(totalRows);

    await newtab.keyboard.press('Escape');
    await expect(newtab.locator('dialog.cmd-dlg[open]')).toHaveCount(0);
  });

  test('Daily wallpaper rotation runs at most once per day; video wallpaper off by default & pauses when hidden', async ({ newtab }) => {
    const defaults = await newtab.evaluate(async () => {
      const { state } = await chrome.storage.local.get('state');
      return { wallDaily: state.settings.wallDaily, videoWallOn: state.settings.videoWallOn };
    });
    expect(defaults.wallDaily).toBe(false);
    expect(defaults.videoWallOn).toBe(false);
    await expect(newtab.locator('#wallVid')).toBeHidden();

    // Seed wallDaily = true with yesterday's date -> should rotate once today, not twice on second reload
    await newtab.evaluate(async () => {
      const { state } = await chrome.storage.local.get('state');
      state.settings.wallDaily = true;
      const p = state.profiles.find((x) => x.id === state.activeProfile);
      p.wallpaper = 'builtin';
      p.wallDailyDay = '2000-01-01';
      await chrome.storage.local.set({ state });
    });
    await newtab.reload();
    await newtab.waitForSelector('body[data-booted="1"]');

    const afterFirst = await newtab.evaluate(async () => {
      const { state } = await chrome.storage.local.get('state');
      const p = state.profiles.find((x) => x.id === state.activeProfile);
      return { wp: p.wallpaper, day: p.wallDailyDay };
    });
    expect(afterFirst.wp).not.toBe('builtin');
    expect(afterFirst.day).not.toBe('2000-01-01');

    // Second reload same day must not rotate again
    await newtab.reload();
    await newtab.waitForSelector('body[data-booted="1"]');
    const afterSecond = await newtab.evaluate(async () => {
      const { state } = await chrome.storage.local.get('state');
      const p = state.profiles.find((x) => x.id === state.activeProfile);
      return { wp: p.wallpaper, day: p.wallDailyDay };
    });
    expect(afterSecond.wp).toBe(afterFirst.wp);

    // Video wallpaper pauses on document.hidden visibilitychange
    const pausedWhenHidden = await newtab.evaluate(() => {
      const v = document.getElementById('wallVid');
      v.hidden = false;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      return v.paused;
    });
    expect(pausedWhenHidden).toBe(true);
  });

  test('Dock auto-fill, Extra widgets (5 types), fresh Work defaults, and live Calendar icon', async ({ context, newtab }) => {
    await context.route(/^https:\/\//, (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: '' }));
    // 1. Fresh Work mode has default To-do and Pomodoro widgets
    await headlessClick(newtab.locator('#profiles button[data-mode="work"]'), '#profiles button');
    await expect(newtab.locator('.widget.type-todo')).toBeVisible();
    await expect(newtab.locator('.widget.type-pomodoro')).toBeVisible();

    // 2. Live Calendar icon on Google Calendar app
    const calImg = newtab.locator('.tile img[data-cal-icon="1"]').first();
    await expect(calImg).toBeVisible();
    const calSrc = await calImg.getAttribute('src');
    expect(calSrc).toMatch(/^data:image\/png;base64,/);

    // 3. Extra widgets off by default, then enabled -> 5 extra widget cards appear
    await headlessClick(newtab.locator('#addBtn'), '#addBtn');
    await newtab.waitForSelector('dialog.add-sheet[open]');
    await headlessClick(newtab.locator('#addTabs button[data-tab="widgets"]'), '#addTabs widgets');
    await expect(newtab.locator('#widgetCards .widget-card', { hasText: 'Countdown' })).toHaveCount(0);
    await headlessClick(newtab.locator('#addClose'), '#addClose');

    // 4. Enable extraWidgetsOn + dockAutoFill from seeded bookmarks
    await newtab.evaluate(async () => {
      await chrome.bookmarks.create({ parentId: '1', title: 'AutoOne', url: 'https://auto-one.example.org/' });
      await chrome.bookmarks.create({ parentId: '1', title: 'AutoTwo', url: 'https://auto-two.example.org/' });
      const { state } = await chrome.storage.local.get('state');
      state.settings.extraWidgetsOn = true;
      state.settings.dockAutoFill = true;
      state.settings.dockAutoFillSource = 'bookmarks';
      const p = state.profiles.find((x) => x.id === state.activeProfile);
      p.apps = p.apps.slice(0, 1);
      await chrome.storage.local.set({ state });
    });
    await newtab.reload();
    await newtab.waitForSelector('body[data-booted="1"]');

    await expect(newtab.locator('.tile[href="https://auto-one.example.org/"]')).toBeVisible();
    await expect(newtab.locator('.tile[href="https://auto-two.example.org/"]')).toBeVisible();

    await headlessClick(newtab.locator('#addBtn'), '#addBtn');
    await newtab.waitForSelector('dialog.add-sheet[open]');
    await headlessClick(newtab.locator('#addTabs button[data-tab="widgets"]'), '#addTabs widgets');
    for (const label of ['Countdown', 'Habit tracker', 'RSS', 'Stocks & Crypto', 'Now playing']) {
      await expect(newtab.locator('#widgetCards .widget-card', { hasText: label })).toBeVisible();
    }
    await headlessClick(newtab.locator('#widgetCards .widget-card', { hasText: 'Countdown' }), 'Countdown card');
    await expect(newtab.locator('.widget.type-countdown')).toBeVisible();
  });
});
