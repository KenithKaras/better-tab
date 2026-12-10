import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TESTS_DIR = dirname(fileURLToPath(import.meta.url));
const UNIT_DIR = join(TESTS_DIR, 'unit');

const scripts = [
  join(TESTS_DIR, 'static.test.mjs'),
  ...readdirSync(UNIT_DIR)
    .filter((f) => f.endsWith('.test.mjs'))
    .sort()
    .map((f) => join(UNIT_DIR, f)),
];

for (const script of scripts) {
  execFileSync(process.execPath, [script], { stdio: 'inherit' });
}
