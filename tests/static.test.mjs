import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const JS_DIR = join(ROOT, 'js');

const jsFiles = readdirSync(JS_DIR).filter((f) => f.endsWith('.js')).sort();
assert.ok(jsFiles.length > 0, 'Expected js/*.js files');

// 1. node --check on every js/*.js
for (const f of jsFiles) {
  execFileSync(process.execPath, ['--check', join(JS_DIR, f)], { stdio: 'pipe' });
}

// 2. JSON.parse on manifest.json and BetterTab-Theme/manifest.json
const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8'));
const themeManifest = JSON.parse(readFileSync(join(ROOT, 'BetterTab-Theme', 'manifest.json'), 'utf8'));
assert.equal(manifest.manifest_version, 3);
assert.equal(themeManifest.manifest_version, 3);

// 3. Manifest sanity: disallowed optional_permissions
const DISALLOWED_OPTIONAL = new Set([
  'declarativeNetRequest',
  'declarativeNetRequestWithHostAccess',
  'alarms',
  'background',
  'storage',
  'unlimitedStorage',
  'activeTab',
  'identity',
  'favicon',
  'geolocation',
]);
for (const perm of manifest.optional_permissions || []) {
  assert.ok(!DISALLOWED_OPTIONAL.has(perm), `Disallowed optional permission in manifest.json: ${perm}`);
}

// 4. Every file referenced in manifest.json exists on disk
const refs = [];
if (manifest.background?.service_worker) refs.push(manifest.background.service_worker);
for (const cs of manifest.content_scripts || []) {
  for (const f of cs.js || []) refs.push(f);
  for (const f of cs.css || []) refs.push(f);
}
for (const war of manifest.web_accessible_resources || []) {
  for (const f of war.resources || []) refs.push(f);
}
for (const f of Object.values(manifest.chrome_url_overrides || {})) refs.push(f);
for (const f of Object.values(manifest.icons || {})) refs.push(f);
for (const rel of refs) {
  assert.ok(existsSync(join(ROOT, rel)), `Manifest references missing file: ${rel}`);
}

// 5. Version matches CHANGELOG.md top entry
const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
const topMatch = /^##\s+([^\s]+)/m.exec(changelog);
assert.ok(topMatch, 'CHANGELOG.md must have a top ## <version> heading');
assert.equal(manifest.version, topMatch[1], `manifest.version (${manifest.version}) !== CHANGELOG.md top (${topMatch[1]})`);

// 6. Banned patterns across js/*.js
const BANNED_ALL = [
  { re: /\bconsole\.(warn|error)\s*\(/, label: 'console.warn/error' },
  { re: /\beval\s*\(/, label: 'eval(' },
  { re: /\bnew\s+Function\s*\(/, label: 'new Function(' },
  { re: /\bdocument\.write\s*\(/, label: 'document.write(' },
];
for (const f of jsFiles) {
  const lines = readFileSync(join(JS_DIR, f), 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    for (const { re, label } of BANNED_ALL) {
      assert.ok(!re.test(line), `Banned ${label} in js/${f}:${idx + 1}`);
    }
    if (f.startsWith('watch-')) {
      assert.ok(!/\bsetInterval\s*\(/.test(line), `Banned setInterval in js/${f}:${idx + 1}`);
      assert.ok(
        !/(store\.js|ui-dialog\.js|\buiAlert\b|\buiConfirm\b|<dialog\b|\.showModal\s*\()/.test(line),
        `Content script js/${f}:${idx + 1} must not reference store.js or DOM dialog helpers`,
      );
    }
    if (/^(bookmarks|tabs-panel|later.*|sync)\.js$/.test(f)) {
      if (line.includes('// safe-html')) return;
      const hasDynamicInnerHtml = /\.innerHTML\s*=/.test(line) && (line.includes('${') || /\+\s*[a-zA-Z_$]/.test(line));
      assert.ok(!hasDynamicInnerHtml, `Unsafe dynamic innerHTML in js/${f}:${idx + 1}`);
    }
  });
}

console.log(`static.test.mjs: checked ${jsFiles.length} js files + manifests — all checks passed`);
