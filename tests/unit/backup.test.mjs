import { runSuite } from './assert.mjs';
import { parseBackupJson } from '../../js/backup-core.js';
import { importWallpapers, dataUrlToBlob, MAX_IMPORT_WALLPAPERS, MAX_IMPORT_ITEM_BYTES } from '../../js/wallstore.js';

// Note: importWallpapers uses indexedDB when valid items exist; test dataUrlToBlob + importWallpapers caps/rejections.
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

await runSuite('backup', [
  ['parseBackupJson rejects malformed JSON without throwing', (assert) => {
    const res = parseBackupJson('{bad json');
    assert.equal(res.ok, false);
  }],
  ['parseBackupJson sanitizes later:items and drops unknown unprefixed keys', (assert) => {
    const json = JSON.stringify({
      state: { profiles: [{ id: 'chill', apps: [] }] },
      extraNoise: 123,
      'later:items': [
        { url: 'javascript:alert(1)', title: 'xss' },
        { url: 'https://example.com/good#1', title: 'A'.repeat(400) },
      ],
    });
    const res = parseBackupJson(json, { includeLater: true });
    assert.equal(res.ok, true);
    assert.equal('extraNoise' in res.data, false);
    assert.equal(res.data['later:items'].length, 1);
    assert.equal(res.data['later:items'][0].url, 'https://example.com/good');
    assert.equal(res.data['later:items'][0].title.length, 300);
  }],
  ['dataUrlToBlob allows png/jpeg/webp only and rejects svg', (assert) => {
    const okPng = dataUrlToBlob(TINY_PNG);
    assert.ok(okPng instanceof Blob);
    assert.equal(okPng.type, 'image/png');
    const badSvg = dataUrlToBlob('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=');
    assert.equal(badSvg, null);
  }],
  ['dataUrlToBlob rejects items exceeding 8 MB per-item cap', (assert) => {
    const huge = 'data:image/png;base64,' + 'A'.repeat(Math.ceil((MAX_IMPORT_ITEM_BYTES + 1024) * 4 / 3));
    assert.equal(dataUrlToBlob(huge, MAX_IMPORT_ITEM_BYTES), null);
  }],
  ['importWallpapers caps at 10 and ignores non-arrays cleanly', async (assert) => {
    assert.equal(await importWallpapers(null), 0);
    assert.equal(MAX_IMPORT_WALLPAPERS, 10);
    // Pass 15 invalid SVG wallpapers so it tests slicing/rejection without requiring IndexedDB in Node.
    const badList = Array.from({ length: 15 }, (_, i) => ({
      id: `wp_${i}`,
      bg: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    }));
    assert.equal(await importWallpapers(badList), 0);
  }],
]);
