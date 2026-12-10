import { test, expect, headlessClick } from './fixtures.mjs';

test.describe('Schedule S1-S9', () => {
  test('S1-S4, S6: default off, weekday rule, end, manual override, validation', async ({ context, newtab }) => {
    await context.route(/^https:\/\//, (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: '' }));
    // Fixed Wednesday 2026-12-09 08:59:30 local time
    await newtab.clock.install({ time: new Date(2026, 11, 9, 8, 59, 30) });

    // #settingsBtn, .s-head, .s-group-head, .switch, .sched-custom button, #settingsClose, #profiles button:
    // Chromium 145 --headless on Windows drops CDP locator.click() on these controls
    await headlessClick(newtab.locator('#settingsBtn'), '#settingsBtn');
    await newtab.waitForSelector('dialog.settings[open]');
    await headlessClick(newtab.locator('.s-section[data-id="modes"] .s-head'), '.s-head');
    await newtab.waitForSelector('.s-section[data-id="modes"].open');
    await headlessClick(newtab.locator('.s-section[data-id="modes"] .s-group-head'), '.s-group-head');

    const schedToggle = newtab.locator('.s-section[data-id="modes"] .s-group input.toggle');
    await expect(schedToggle).not.toBeChecked(); // S1: off by default

    await headlessClick(schedToggle, 'input.toggle');
    await headlessClick(newtab.locator('.sched-custom button:has-text("+ Add rule")'), '.sched-custom button');

    // S6: validation rejects equal start/end
    const endIn = newtab.locator('.sched-rule input[type="time"]').last();
    await endIn.fill('09:00');
    await expect(newtab.locator('.sched-err')).toBeVisible();
    await endIn.fill('18:00');
    await expect(newtab.locator('.sched-err')).toBeHidden();

    // Close settings, fast-forward past 09:00 -> Work (S2)
    await headlessClick(newtab.locator('#settingsClose'), '#settingsClose');
    await newtab.clock.fastForward('01:00');
    await newtab.clock.runFor(600);
    await expect(newtab.locator('body')).toHaveAttribute('data-mode', 'work');
    await expect(newtab.locator('body')).not.toHaveClass(/clock-out/);

    // S4: manual override to Chill sticks past 10:00
    await headlessClick(newtab.locator('#profiles button[data-mode="chill"]'), '#profiles button');
    await newtab.clock.runFor(600);
    await expect(newtab.locator('body')).toHaveAttribute('data-mode', 'chill');
    await expect(newtab.locator('body')).not.toHaveClass(/clock-out/);
    await newtab.clock.fastForward('02:00');
    await newtab.clock.runFor(600);
    await expect(newtab.locator('body')).toHaveAttribute('data-mode', 'chill');

    // S3: fast-forward past 18:00 -> segment changes to default (Chill)
    await newtab.clock.setFixedTime(new Date(2026, 11, 9, 18, 1, 0));
    await newtab.clock.fastForward('01:00');
    await newtab.clock.runFor(600);
    await expect(newtab.locator('body')).toHaveAttribute('data-mode', 'chill');
  });

  test('S5, S7, S8, S9: midnight crossing, deleted mode skipped, one mode hides schedule, reload & visibilitychange no loop', async ({ context, newtab }) => {
    await context.route(/^https:\/\//, (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: '' }));
    // Thursday 2026-12-10 01:00, rule on Wednesday (3) 23:00-02:00 -> Work
    await newtab.clock.install({ time: new Date(2026, 11, 10, 1, 0, 0) });

    await newtab.evaluate(async () => {
      const { state } = await chrome.storage.local.get('state');
      state.settings.scheduleOn = true;
      state.settings.scheduleDefault = 'chill';
      state.settings.scheduleRules = [
        { id: 'gone', days: [4], start: '00:00', end: '05:00', mode: 'deleted-id' }, // S7
        { id: 'mid', days: [3], start: '23:00', end: '02:00', mode: 'work' },         // S5
      ];
      await chrome.storage.local.set({ state });
    });
    await newtab.reload();
    await newtab.waitForSelector('body[data-booted="1"]');
    await expect(newtab.locator('body')).toHaveAttribute('data-mode', 'work');

    // S9: visibilitychange triggers no flicker loop (count data-mode mutations)
    const switches = await newtab.evaluate(async () => {
      let count = 0;
      const obs = new MutationObserver(() => count++);
      obs.observe(document.body, { attributes: true, attributeFilter: ['data-mode'] });
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => setTimeout(r, 100));
      obs.disconnect();
      return count;
    });
    expect(switches).toBe(0);

    // S8: turning Mode switcher OFF hides Schedule group
    await headlessClick(newtab.locator('#settingsBtn'), '#settingsBtn');
    await newtab.waitForSelector('dialog.settings[open]');
    await headlessClick(newtab.locator('.s-section[data-id="modes"] .s-head'), '.s-head');
    await newtab.waitForSelector('.s-section[data-id="modes"].open');
    await headlessClick(newtab.locator('.s-section[data-id="modes"] input.toggle').first(), 'input.toggle');
    await expect(newtab.locator('.s-section[data-id="modes"] .s-group')).toBeHidden();
  });
});
