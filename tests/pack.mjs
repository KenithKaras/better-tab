import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'dist');
const OUT_ZIP = join(OUT_DIR, 'BetterTab.zip');

const INCLUDE_FILES = ['manifest.json', 'styles.css'];
const INCLUDE_DIRS = ['js', 'assets', 'vendor'];

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function collectFiles() {
  const files = [];
  for (const name of readdirSync(ROOT)) {
    const full = join(ROOT, name);
    if (statSync(full).isFile() && (INCLUDE_FILES.includes(name) || name.endsWith('.html'))) {
      files.push(full);
    }
  }
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.DS_Store') continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) files.push(full);
    }
  };
  for (const d of INCLUDE_DIRS) walk(join(ROOT, d));
  return files.sort();
}

function buildZip(filePaths) {
  const enc = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const full of filePaths) {
    const rel = relative(ROOT, full).replace(/\\/g, '/');
    const nameBytes = enc.encode(rel);
    const raw = readFileSync(full);
    const deflated = deflateRawSync(raw);
    const useDeflate = deflated.length < raw.length;
    const payload = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(payload.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBytes.length, 26);
    localParts.push(lh, Buffer.from(nameBytes), payload);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(payload.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBytes.length, 28);
    ch.writeUInt32LE(offset, 42);
    centralParts.push(ch, Buffer.from(nameBytes));

    offset += lh.length + nameBytes.length + payload.length;
  }

  const centralSize = centralParts.reduce((n, b) => n + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(filePaths.length, 8);
  eocd.writeUInt16LE(filePaths.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

mkdirSync(OUT_DIR, { recursive: true });
const files = collectFiles();
const zipBuf = buildZip(files);
await new Promise((resolveDone, rejectDone) => {
  const ws = createWriteStream(OUT_ZIP);
  ws.on('finish', resolveDone);
  ws.on('error', rejectDone);
  ws.end(zipBuf);
});
console.log(`Packed ${files.length} files into ${relative(ROOT, OUT_ZIP)} (${zipBuf.length} bytes)`);
