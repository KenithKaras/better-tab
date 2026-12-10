import { describe, it, expect, vi, afterEach } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { compareVersions, parseSha256 } from '../js/updates.js';
import { stripTop } from '../js/updater.js';
import { unzip } from '../js/unzip.js';
import { clockFillFor, rgbToHsl, swatchBg, pictureColors } from '../js/palette.js';

/** Build a minimal uncompressed/deflated ZIP ArrayBuffer for testing unzip(). */
function buildZip(entries) {
  const enc = new TextEncoder();
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const { name, data, method = 0 } of entries) {
    const nameBytes = enc.encode(name);
    const raw = typeof data === 'string' ? enc.encode(data) : new Uint8Array(data);
    const payload = method === 8 ? new Uint8Array(deflateRawSync(raw)) : raw;

    const local = new ArrayBuffer(30 + nameBytes.length);
    const lv = new DataView(local);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, method, true);
    lv.setUint32(18, payload.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    new Uint8Array(local, 30).set(nameBytes);

    localChunks.push(new Uint8Array(local), payload);

    const central = new ArrayBuffer(46 + nameBytes.length);
    const cv = new DataView(central);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, method, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    new Uint8Array(central, 46).set(nameBytes);

    centralChunks.push(new Uint8Array(central));
    offset += 30 + nameBytes.length + payload.length;
  }

  const centralSize = centralChunks.reduce((n, c) => n + c.length, 0);
  const eocd = new ArrayBuffer(22);
  const ev = new DataView(eocd);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + centralSize + 22;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of [...localChunks, ...centralChunks, new Uint8Array(eocd)]) {
    out.set(c, pos);
    pos += c.length;
  }
  return out.buffer;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('compareVersions', () => {
  it('compares semver strings and v-prefixed tags', () => {
    expect(compareVersions('1.2.0', '1.1.0')).toBeGreaterThan(0);
    expect(compareVersions('v1.2.0', '1.2.0')).toBe(0);
    expect(compareVersions('1.0.0', '1.0.1')).toBeLessThan(0);
    expect(compareVersions('v2', '1.9.9')).toBeGreaterThan(0);
    expect(compareVersions('1.10.0', '1.2.0')).toBeGreaterThan(0);
    expect(compareVersions('1.2', '1.2.0')).toBe(0);
  });
});

describe('parseSha256', () => {
  it('extracts a 64-char hex digest from release notes', () => {
    const hash = 'a'.repeat(64);
    expect(parseSha256(`SHA-256: \`${hash}\``)).toBe(hash);
    expect(parseSha256(`${hash}  BetterTab-v1.1.0.zip`, 'BetterTab-v1.1.0.zip')).toBe(hash);
    expect(parseSha256('No hash here')).toBe('');
  });
});

describe('stripTop', () => {
  it('strips a shared top-level folder like GitHub zipballs', () => {
    const input = new Map([
      ['better-tab-1.1.0/manifest.json', new Uint8Array([1])],
      ['better-tab-1.1.0/js/app.js', new Uint8Array([2])],
    ]);
    const stripped = stripTop(input);
    expect([...stripped.keys()]).toEqual(['manifest.json', 'js/app.js']);
  });

  it('keeps paths intact when there is no single shared top folder', () => {
    const input = new Map([
      ['manifest.json', new Uint8Array([1])],
      ['js/app.js', new Uint8Array([2])],
    ]);
    const stripped = stripTop(input);
    expect([...stripped.keys()]).toEqual(['manifest.json', 'js/app.js']);
  });
});

describe('unzip', () => {
  it('unpacks stored (0) and deflated (8) entries and skips folders', async () => {
    const buf = buildZip([
      { name: 'pkg/', data: '', method: 0 },
      { name: 'pkg/hello.txt', data: 'hello world', method: 0 },
      { name: 'pkg/compressed.txt', data: 'bettertab '.repeat(20), method: 8 },
    ]);
    const files = await unzip(buf);
    const dec = new TextDecoder();
    expect(files.has('pkg/')).toBe(false);
    expect(dec.decode(files.get('pkg/hello.txt'))).toBe('hello world');
    expect(dec.decode(files.get('pkg/compressed.txt'))).toBe('bettertab '.repeat(20));
  });

  it('throws on invalid zip buffers', async () => {
    await expect(unzip(new Uint8Array([1, 2, 3, 4]).buffer)).rejects.toThrow('Not a zip file');
  });
});

describe('palette', () => {
  it('converts RGB to HSL', () => {
    expect(rgbToHsl(255, 0, 0)).toEqual([0, 1, 0.5]);
    expect(rgbToHsl(128, 128, 128)[1]).toBe(0);
  });

  it('resolves clockFillFor choices', () => {
    const pal = ['#112233', '#445566'];
    expect(clockFillFor('default', pal)).toBeNull();
    expect(clockFillFor('white', pal)).toBeNull();
    expect(clockFillFor('dark', pal)).toBe('#1a1e21');
    expect(clockFillFor('w1', pal)).toBe('#445566');
    expect(clockFillFor('w9', pal)).toBeNull();
    expect(clockFillFor('custom', pal, '#abcdef')).toBe('#abcdef');
  });

  it('builds a swatch background gradient', () => {
    expect(swatchBg('#336699')).toContain('#336699');
  });

  it('extracts up to 5 distinct hex colours via pictureColors', () => {
    const pixels = new Uint8ClampedArray(80 * 45 * 4);
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] = 30;
      pixels[i + 1] = 140;
      pixels[i + 2] = 200;
      pixels[i + 3] = 255;
    }
    vi.stubGlobal('document', {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage: () => {},
          getImageData: () => ({ data: pixels }),
        }),
      }),
    });
    const colors = pictureColors({});
    expect(colors.length).toBeGreaterThan(0);
    expect(colors.length).toBeLessThanOrEqual(5);
    expect(colors[0]).toMatch(/^#[0-9a-f]{6}$/);
  });
});
