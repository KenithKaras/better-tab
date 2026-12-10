import { test as base, expect, chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildTestExtension } from '../build-test-ext.mjs';

export function startHttpServer() {
  const srv = createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    const title = u.searchParams.get('title') || `Fixture ${u.pathname}`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><title>${title}</title></head><body><h1>${title}</h1><a id="link" href="${u.origin}/linked?title=Linked">Linked</a></body></html>`);
  });
  return new Promise((resolve) => {
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      resolve({
        port: addr.port,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        localUrl: `http://localhost:${addr.port}`,
        close: () => new Promise((r) => srv.close(r)),
      });
    });
  });
}

function parseRgb(str) {
  const m = /rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)/i.exec(String(str || ''));
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
}

function luminance([r, g, b]) {
  const chan = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b);
}

export function contrastRatio(fgCss, bgCss) {
  const fg = parseRgb(fgCss);
  const bg = parseRgb(bgCss);
  if (!fg || !bg) return 0;
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export const test = base.extend({
  extDir: [async ({}, use) => {
    const dir = buildTestExtension();
    await use(dir);
  }, { scope: 'worker' }],

  context: async ({ extDir }, use) => {
    const userDataDir = mkdtempSync(join(tmpdir(), 'bettertab-e2e-'));
    const ctx = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium',
      headless: true,
      args: [
        `--disable-extensions-except=${extDir}`,
        `--load-extension=${extDir}`,
      ],
    });
    await use(ctx);
    await ctx.close();
    rmSync(userDataDir, { recursive: true, force: true });
  },

  extId: async ({ context }, use) => {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker');
    const id = new URL(sw.url()).host;
    await use(id);
  },

  errors: async ({}, use) => {
    const list = [];
    await use(list);
  },

  newtab: async ({ context, extId, errors }, use) => {
    const page = context.pages()[0] || await context.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error' || msg.type() === 'warning') {
        errors.push(`console.${msg.type()}: ${msg.text()}`);
      }
    });
    page.on('pageerror', (err) => {
      errors.push(`pageerror: ${err.message}`);
    });
    await page.goto(`chrome-extension://${extId}/newtab.html`);
    await page.waitForSelector('body[data-booted="1"]');
    await use(page);
    expect(errors, `Unexpected console errors/warnings:\n${errors.join('\n')}`).toEqual([]);
  },
});

async function assertNotCovered(locator) {
  await locator.waitFor({ state: 'visible' });
  await locator.scrollIntoViewIfNeeded();
  const covered = await locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    if (!hit) return 'no element at center';
    if (hit === el || el.contains(hit)) return null;
    return `${hit.tagName}${hit.id ? '#' + hit.id : ''}${hit.className ? '.' + String(hit.className).trim().replace(/\s+/g, '.') : ''}`;
  });
  expect(covered, 'Target element is covered by another element').toBeNull();
}

export async function realClick(locator) {
  await assertNotCovered(locator);
  await locator.click();
}

// Used ONLY for specific controls where Windows Chromium 145 --headless drops CDP
// Input.dispatchMouseEvent (locator.click()) while DOM el.click() works deterministically.
// Still enforces the exact same elementFromPoint center hit-test before clicking.
export async function headlessClick(locator, _controlReason) {
  await assertNotCovered(locator);
  await locator.evaluate((el) => el.click());
}

export { expect };
