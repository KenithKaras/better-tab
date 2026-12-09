// js/unzip.js reads zips that arrive over the network. A zip can declare offsets or sizes
// that point past its own bytes, list thousands of entries, or inflate far beyond what it says.
import test from 'node:test';
import assert from 'node:assert/strict';

const { unzip } = await import('../js/unzip.js');
const enc = new TextEncoder();

/** A minimal zip: stored (0) or deflate (8) entries, compressed and declared sizes set apart. */
function buildZip(entries, { count } = {}) {
  const chunks = [], central = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const data = e.data;
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, e.method ?? 0, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, e.uncomp ?? data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    chunks.push(local, data);
    const cd = new Uint8Array(46 + name.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, e.method ?? 0, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, e.uncomp ?? data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, e.localOffset ?? offset, true);
    cd.set(name, 46);
    central.push(cd);
    offset += local.length + data.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, count ?? entries.length, true);
  ev.setUint16(10, count ?? entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  const all = [...chunks, ...central, end];
  const total = all.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of all) { out.set(c, at); at += c.length; }
  return out;
}

async function deflate(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

const text = (files, name) => new TextDecoder().decode(files.get(name));

test('a normal zip still unpacks', async () => {
  const files = await unzip(buildZip([
    { name: 'BetterTab/', data: new Uint8Array(0) },
    { name: 'BetterTab/manifest.json', data: enc.encode('{"name":"BetterTab"}') },
    { name: 'BetterTab/js/app.js', data: enc.encode('console.log(1);') },
  ]).buffer);
  assert.deepEqual([...files.keys()], ['BetterTab/manifest.json', 'BetterTab/js/app.js']);
  assert.equal(text(files, 'BetterTab/manifest.json'), '{"name":"BetterTab"}');
});

test('a deflated file still unpacks', async () => {
  const body = enc.encode('hello hello hello hello hello hello');
  const zipped = buildZip([{ name: 'a.txt', method: 8, data: await deflate(body), uncomp: body.length }]);
  const files = await unzip(zipped.buffer);
  assert.equal(text(files, 'a.txt'), 'hello hello hello hello hello hello');
});

test('a truncated zip is refused', async () => {
  const zipped = buildZip([{ name: 'a.txt', data: enc.encode('hello') }]);
  const half = zipped.slice(0, Math.floor(zipped.length / 2));
  await assert.rejects(unzip(half.buffer), /zip/i);
});

test('a zip claiming too many files is refused', async () => {
  const zipped = buildZip([{ name: 'a.txt', data: enc.encode('hello') }], { count: 5000 });
  await assert.rejects(unzip(zipped.buffer), /too many/i);
});

test('a zip whose declared total is oversized is refused', async () => {
  const zipped = buildZip([{ name: 'huge.bin', data: enc.encode('hi'), uncomp: 300 * 1024 * 1024 }]);
  await assert.rejects(unzip(zipped.buffer), /too large/i);
});

test('a file that inflates past its declared size is refused', async () => {
  const zeros = new Uint8Array(2 * 1024 * 1024);
  const zipped = buildZip([{ name: 'bomb.bin', method: 8, data: await deflate(zeros), uncomp: 1024 }]);
  await assert.rejects(unzip(zipped.buffer), /too large/i);
});

test('a stored entry whose two sizes disagree is refused', async () => {
  const zipped = buildZip([{ name: 'big.bin', data: new Uint8Array(4096), uncomp: 1 }]);
  await assert.rejects(unzip(zipped.buffer), /damaged/i);
});

test('an entry pointing outside the zip is refused', async () => {
  const zipped = buildZip([{ name: 'a.txt', data: enc.encode('hello'), localOffset: 999999 }]);
  await assert.rejects(unzip(zipped.buffer), /damaged/i);
});

test('a table of contents pointing outside the zip is refused', async () => {
  const zipped = buildZip([{ name: 'a.txt', data: enc.encode('hello') }]);
  const view = new DataView(zipped.buffer);
  view.setUint32(zipped.length - 22 + 16, 999999, true);
  await assert.rejects(unzip(zipped.buffer), /damaged/i);
});
