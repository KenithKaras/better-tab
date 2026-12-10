import { runSuite } from './assert.mjs';
import {
  normalizeLaterUrl,
  capLaterItems,
  sanitizeLaterItems,
  MAX_LATER_ITEMS,
  MAX_LATER_URL_LEN,
  MAX_LATER_TITLE_LEN,
} from '../../js/later-core.js';

await runSuite('later-core', [
  ['allows http/https only and strips fragment + trailing slash', (assert) => {
    assert.equal(normalizeLaterUrl('https://example.com/path/#frag'), 'https://example.com/path');
    assert.equal(normalizeLaterUrl('https://example.com/#top'), 'https://example.com');
    assert.equal(normalizeLaterUrl('http://localhost:3000/a/'), 'http://localhost:3000/a');
    assert.equal(normalizeLaterUrl('javascript:alert(1)'), '');
    assert.equal(normalizeLaterUrl('chrome://settings'), '');
    assert.equal(normalizeLaterUrl('data:text/html,hi'), '');
    assert.equal(normalizeLaterUrl('file:///etc/passwd'), '');
  }],
  ['enforces URL length cap (2048) and title length cap (300)', (assert) => {
    const longUrl = 'https://example.com/' + 'a'.repeat(MAX_LATER_URL_LEN);
    assert.equal(normalizeLaterUrl(longUrl), '');
    const items = sanitizeLaterItems([
      { id: '1', url: 'https://example.com/ok', title: 'X'.repeat(500), savedAt: 1000, read: false },
    ]);
    assert.equal(items.length, 1);
    assert.equal(items[0].title.length, MAX_LATER_TITLE_LEN);
  }],
  ['dedupes by normalized URL keeping first (top) entry', (assert) => {
    const items = sanitizeLaterItems([
      { id: 'new', url: 'https://example.com/post/', title: 'Newest', savedAt: 2000, read: false },
      { id: 'old', url: 'https://example.com/post#comments', title: 'Old', savedAt: 1000, read: true },
    ]);
    assert.equal(items.length, 1);
    assert.equal(items[0].id, 'new');
  }],
  ['caps at 200 dropping oldest read items first, then oldest unread', (assert) => {
    const list = [];
    for (let i = 0; i < 203; i++) {
      list.push({ id: `u${i}`, url: `https://example.com/${i}`, title: `T${i}`, savedAt: 10000 - i, read: i === 201 });
    }
    const capped = capLaterItems(list);
    assert.equal(capped.length, MAX_LATER_ITEMS);
    // The read item (u201) should have been dropped before unread items.
    assert.equal(capped.some((x) => x.id === 'u201'), false);
    assert.equal(capped[0].id, 'u0');
  }],
  ['import rejects javascript:, chrome:, and data: URLs', (assert) => {
    const items = sanitizeLaterItems([
      { url: 'javascript:alert(1)', title: 'bad1' },
      { url: 'chrome://extensions', title: 'bad2' },
      { url: 'data:text/plain,bad3', title: 'bad3' },
      { url: 'https://valid.example/article', title: 'Good' },
    ]);
    assert.equal(items.length, 1);
    assert.equal(items[0].url, 'https://valid.example/article');
  }],
]);
