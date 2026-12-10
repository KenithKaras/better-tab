import { mkdirSync } from 'node:fs';
import { test, expect, contrastRatio, realClick, headlessClick, startHttpServer } from './fixtures.mjs';

test.describe('Core boot, modes, layout, select contrast & reduced motion', () => {
  test('R1, R3: boot, reload twice, mode switching persists, night mode toggles', async ({ newtab }) => {
    await expect(newtab.locator('#clock')).toBeVisible();
    await expect(newtab.locator('#dock')).toBeVisible();
    await expect(newtab.locator('#search')).toBeVisible();

    await newtab.reload();
    await newtab.waitForSelector('body[data-booted="1"]');
    await newtab.reload();
    await newtab.waitForSelector('body[data-booted="1"]');

    // R3: Night mode toggle
    // #nightBtn, #profiles button: Chromium 145 --headless on Windows drops CDP locator.click() on topbar/pill buttons
    await headlessClick(newtab.locator('#nightBtn'), '#nightBtn');
    await expect(newtab.locator('body')).toHaveClass(/night/);
    await headlessClick(newtab.locator('#nightBtn'), '#nightBtn');
    await expect(newtab.locator('body')).not.toHaveClass(/night/);

    const workBtn = newtab.locator('#profiles button[data-mode="work"]');
    await headlessClick(workBtn, '#profiles button');
    await expect(newtab.locator('body')).toHaveAttribute('data-mode', 'work');
    await newtab.waitForTimeout(300);

    await newtab.reload();
    await newtab.waitForSelector('body[data-booted="1"]');
    await expect(newtab.locator('body')).toHaveAttribute('data-mode', 'work');
  });

  test('Layout/overlap across viewports 900..1600 x 500/800', async ({ newtab }) => {
    mkdirSync('test-results', { recursive: true });
    // Create sample bookmarks & enable bookmarksStrip + tabsPanel in storage so both show in topbar.
    await newtab.evaluate(async () => {
      for (const title of ['Docs', 'Mail', 'News']) {
        await chrome.bookmarks.create({ parentId: '1', title, url: `https://example.com/${title}` });
      }
      const { state } = await chrome.storage.local.get('state');
      state.settings.bookmarksStrip = true;
      state.settings.tabsPanel = true;
      await chrome.storage.local.set({ state });
    });
    await newtab.reload();
    await newtab.waitForSelector('#bmStrip:not([hidden])');
    await newtab.waitForSelector('#tabsBtn:not([hidden])');

    const widths = [900, 1000, 1100, 1280, 1400, 1600];
    const heights = [500, 800];
    for (const w of widths) {
      for (const h of heights) {
        await newtab.setViewportSize({ width: w, height: h });
        await newtab.waitForTimeout(120);
        const check = await newtab.evaluate(() => {
          const vis = (sel) => {
            const el = document.querySelector(sel);
            if (!el || el.hidden) return null;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return null;
            const st = getComputedStyle(el);
            if (st.display === 'none' || st.visibility === 'hidden') return null;
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width };
          };
          const boxes = [
            ['profiles', vis('#profiles')],
            ['bmStrip', vis('#bmStrip')],
            ['tabsBtn', vis('#tabsBtn')],
            ['widgetsBtn', vis('#widgetsBtn')],
            ['nightBtn', vis('#nightBtn')],
            ['date', vis('#date')],
          ].filter(([, b]) => b);

          const overlaps = [];
          for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
              const [n1, a] = boxes[i];
              const [n2, b] = boxes[j];
              const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
              const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
              if (ox > 1 && oy > 1) overlaps.push(`${n1} vs ${n2}`);
            }
          }
          const dateBox = vis('#date');
          const dockBox = vis('#dock');
          return {
            overlaps,
            dateTop: dateBox ? dateBox.top : 0,
            dockWidth: dockBox ? dockBox.width : 0,
            maxDock: window.innerWidth * 0.94 + 2,
          };
        });
        expect(check.overlaps, `Overlaps at ${w}x${h}`).toEqual([]);
        expect(check.dateTop, `Date clipped at ${w}x${h}`).toBeGreaterThanOrEqual(0);
        expect(check.dockWidth, `Dock > 94vw at ${w}x${h}`).toBeLessThanOrEqual(check.maxDock);
        await newtab.screenshot({ path: `test-results/layout-${w}x${h}.png` });
      }
    }
  });

  test('Select contrast >= 4.5 for all selects and options in settings', async ({ newtab }) => {
    // #settingsBtn: Chromium 145 --headless on Windows drops CDP locator.click() on topbar buttons
    await headlessClick(newtab.locator('#settingsBtn'), '#settingsBtn');
    await newtab.waitForSelector('dialog.settings[open]');
    await newtab.waitForTimeout(450);

    // Open Search & Modes -> Schedule so all selects exist and are visible.
    // .s-head, .s-group-head, input.toggle, .sched-custom button: Chromium 145 --headless drops CDP locator.click()
    const searchSec = newtab.locator('.s-section[data-id="search"]');
    if (!(await searchSec.evaluate((el) => el.classList.contains('open')))) {
      await headlessClick(searchSec.locator('.s-head'), '.s-head');
    }
    const modesSec = newtab.locator('.s-section[data-id="modes"]');
    if (!(await modesSec.evaluate((el) => el.classList.contains('open')))) {
      await headlessClick(modesSec.locator('.s-head'), '.s-head');
    }
    await newtab.waitForSelector('.s-section[data-id="modes"].open');
    await headlessClick(modesSec.locator('.s-group-head'), '.s-group-head');
    const schedToggle = newtab.locator('.s-section[data-id="modes"] .s-group input.toggle');
    if (!(await schedToggle.isChecked())) {
      await headlessClick(schedToggle, 'input.toggle');
    }
    await headlessClick(newtab.locator('.s-section[data-id="modes"] .sched-custom button:has-text("+ Add rule")'), '.sched-custom button');

    const pairs = await newtab.evaluate(() => {
      const out = [];
      for (const sel of document.querySelectorAll('dialog.settings select')) {
        const sStyle = getComputedStyle(sel);
        out.push({ tag: 'select', fg: sStyle.color, bg: sStyle.backgroundColor });
        for (const opt of sel.querySelectorAll('option')) {
          const oStyle = getComputedStyle(opt);
          out.push({ tag: `option(${opt.textContent})`, fg: oStyle.color, bg: oStyle.backgroundColor });
        }
      }
      return out;
    });
    expect(pairs.length).toBeGreaterThan(0);
    for (const p of pairs) {
      const ratio = contrastRatio(p.fg, p.bg);
      expect(ratio, `${p.tag} contrast ${ratio.toFixed(2)} (${p.fg} on ${p.bg})`).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('Reduced motion disables animations on panels and strip', async ({ newtab }) => {
    await newtab.emulateMedia({ reducedMotion: 'reduce' });
    await newtab.evaluate(async () => {
      const { state } = await chrome.storage.local.get('state');
      state.settings.bookmarksStrip = true;
      state.settings.tabsPanel = true;
      await chrome.storage.local.set({ state });
    });
    await newtab.reload();
    await newtab.waitForSelector('#tabsBtn:not([hidden])');
    await newtab.locator('#tabsBtn').click();
    const running = await newtab.evaluate(() => {
      const els = [document.querySelector('#bmStrip'), document.querySelector('#tabsPopover')].filter(Boolean);
      return els.flatMap((el) => el.getAnimations().filter((a) => a.playState === 'running')).length;
    });
    expect(running).toBe(0);
  });

  test('Icon resolution: permitted site, unpermitted site, and made-up domain all render icons with no console errors', async ({ context, newtab }) => {
    const srv = await startHttpServer();
    try {
      await context.route(/^https:\/\/(itunes\.apple\.com|cdn\.brandfetch\.io|www\.google\.com|t\d+\.gstatic\.com)\//, (route) => {
        route.fulfill({ status: 200, contentType: 'application/json', body: '{"results":[]}' });
      });

      const addApp = async (name, url) => {
        const tipBtn = newtab.locator('.footer-tip.in button');
        if (await tipBtn.isVisible().catch(() => false)) {
          await headlessClick(tipBtn, '.footer-tip button');
        }
        // #addBtn: Chromium 145 --headless on Windows drops CDP locator.click() on dock/topbar icon buttons
        await headlessClick(newtab.locator('#addBtn'), '#addBtn');
        await newtab.waitForSelector('dialog.add-sheet[open]');
        await newtab.locator('#asUrl').fill(url);
        await newtab.locator('#asName').fill(name);
        await expect(newtab.locator('#asAddBtn')).toBeEnabled();
        // #asAddBtn, #addClose: Chromium 145 --headless on Windows drops CDP locator.click()
        await headlessClick(newtab.locator('#asAddBtn'), '#asAddBtn');
        await expect(newtab.locator('#asAddNote')).toContainText('added');
        await headlessClick(newtab.locator('#addClose'), '#addClose');
        await newtab.waitForSelector('dialog.add-sheet:not([open])', { state: 'hidden' });
      };

      const apps = [
        ['LocalOK', `${srv.baseUrl}/app`],
        ['NoPerm', 'https://example.org/'],
        ['FakeSite', 'https://nonexistent-bettertab-test-999.invalid/'],
      ];
      for (const [name, url] of apps) await addApp(name, url);

      for (const [name, url] of apps) {
        const tile = newtab.locator(`.tile[href="${url}"]`).first();
        await expect(tile).toBeVisible();
        const img = tile.locator('img');
        await expect(img).toBeVisible();
        const info = await img.evaluate((el) => ({
          complete: el.complete,
          w: el.naturalWidth,
          srcPrefix: el.src.slice(0, 32),
        }));
        console.log(`[icon-resolution] ${name}:`, info);
        expect(info.w, `${name} icon image should have non-zero width`).toBeGreaterThan(0);
      }
    } finally {
      await srv.close();
    }
  });
});
