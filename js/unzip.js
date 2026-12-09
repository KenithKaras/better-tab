// A small zip reader for the in-browser updater (js/updater.js). Reads the zip's table of
// contents and unpacks each file with the browser's own DecompressionStream. Handles "stored"
// and "deflate" entries, which is what GitHub's and git's zips use. No Zip64 (files under 4 GB).
//
// The zip arrives over the network, so it is treated as untrusted: every offset is checked
// against the buffer, and the entry count and the total size are capped. A release is 67 files
// and 20 MB, the largest 14.8 MB (the 3D wallpaper's wasm), so the limits leave wide headroom.

const MAX_ENTRIES = 2000;
const MAX_TOTAL = 200 * 1024 * 1024;

const u16 = (v, o) => v.getUint16(o, true);
const u32 = (v, o) => v.getUint32(o, true);

/** Inflate no more than limit bytes: the declared size can be smaller than what a file expands to.
    Only the bytes actually produced are kept, never a buffer sized by the declared size. */
async function inflate(bytes, limit) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.length;
    if (got > limit) {
      await reader.cancel().catch(() => {});
      throw new Error('Zip file is too large');
    }
    parts.push(value);
  }
  const out = new Uint8Array(got);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** ArrayBuffer of a .zip → Map of path → Uint8Array (folders left out). */
export async function unzip(buffer) {
  const v = new DataView(buffer), bytes = new Uint8Array(buffer);
  if (bytes.length < 22) throw new Error('Not a zip file');
  // End of central directory: the last record, signature 0x06054b50.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (u32(v, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a zip file');
  const count = u16(v, eocd + 10);
  if (count > MAX_ENTRIES) throw new Error('Zip has too many files');
  let p = u32(v, eocd + 16);
  const names = new TextDecoder();
  const files = new Map();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > bytes.length) throw new Error('Damaged zip file');
    if (u32(v, p) !== 0x02014b50) throw new Error('Damaged zip file');
    const method = u16(v, p + 10), packed = u32(v, p + 20), size = u32(v, p + 24);
    const nameLen = u16(v, p + 28), extraLen = u16(v, p + 30), commentLen = u16(v, p + 32);
    const local = u32(v, p + 42);
    if (p + 46 + nameLen + extraLen + commentLen > bytes.length) throw new Error('Damaged zip file');
    const name = names.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue; // a folder
    total += size;
    if (total > MAX_TOTAL) throw new Error('Zip file is too large');
    if (local + 30 > bytes.length) throw new Error('Damaged zip file');
    if (u32(v, local) !== 0x04034b50) throw new Error('Damaged zip file');
    const start = local + 30 + u16(v, local + 26) + u16(v, local + 28);
    if (start + packed > bytes.length) throw new Error('Damaged zip file');
    const data = bytes.subarray(start, start + packed);
    if (method === 0) {
      if (packed !== size) throw new Error('Damaged zip file'); // stored data has no other size
      files.set(name, data.slice());
    } else if (method === 8) files.set(name, await inflate(data, size));
    else throw new Error(`Unsupported zip compression (${method})`);
  }
  return files;
}
