import { runSuite } from './assert.mjs';
import { classifyUrl } from '../../js/url-safety.js';

await runSuite('url-safety', [
  ['allows http, https, ftp, and file', (assert) => {
    assert.equal(classifyUrl('https://example.com')?.kind, 'web');
    assert.equal(classifyUrl('http://localhost:8080/test')?.kind, 'web');
    assert.equal(classifyUrl('ftp://files.example.com/a.zip')?.kind, 'web');
    assert.equal(classifyUrl('file:///C:/docs/index.html')?.kind, 'web');
  }],
  ['routes chrome:// to chrome handler', (assert) => {
    assert.deepEqual(classifyUrl('chrome://bookmarks/'), { kind: 'chrome', href: 'chrome://bookmarks/' });
  }],
  ['ignores javascript: and data: URLs', (assert) => {
    assert.equal(classifyUrl('javascript:alert(1)'), null);
    assert.equal(classifyUrl('data:text/html,<script>alert(1)</script>'), null);
    assert.equal(classifyUrl('not a url'), null);
  }],
]);
