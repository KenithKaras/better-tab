import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const TEST_EXT_DIR = join(ROOT, 'tests', '.tmp', 'ext');

const COPY_DIRS = ['js', 'assets', 'vendor'];
const COPY_FILES = ['manifest.json', 'styles.css'];

export function buildTestExtension() {
  rmSync(TEST_EXT_DIR, { recursive: true, force: true });
  mkdirSync(TEST_EXT_DIR, { recursive: true });

  for (const name of readdirSync(ROOT)) {
    const full = join(ROOT, name);
    if (statSync(full).isFile() && (COPY_FILES.includes(name) || name.endsWith('.html'))) {
      cpSync(full, join(TEST_EXT_DIR, name));
    }
  }
  for (const dir of COPY_DIRS) {
    const src = join(ROOT, dir);
    if (existsSync(src)) cpSync(src, join(TEST_EXT_DIR, dir), { recursive: true });
  }

  const mPath = join(TEST_EXT_DIR, 'manifest.json');
  const manifest = JSON.parse(readFileSync(mPath, 'utf8'));
  const perms = new Set(manifest.permissions || []);
  for (const opt of manifest.optional_permissions || []) perms.add(opt);
  manifest.permissions = [...perms];
  manifest.optional_permissions = [];

  const hosts = new Set(manifest.host_permissions || []);
  hosts.add('*://127.0.0.1/*');
  hosts.add('*://localhost/*');
  hosts.add('*://*.example.com/*');
  manifest.host_permissions = [...hosts];

  writeFileSync(mPath, JSON.stringify(manifest, null, 2));
  return TEST_EXT_DIR;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = buildTestExtension();
  console.log('Built test extension at', dir);
}
