import { runSuite } from './assert.mjs';
import { installChromeMock } from './chrome-mock.mjs';
import { extractSyncPayload, mergeSyncPayload, chunkString, createSync } from '../../js/sync.js';

const { local, sync } = installChromeMock();

await runSuite('sync', [
  ['chunkString keeps key + JSON(chunk) <= 8192 bytes with multi-byte chars', (assert) => {
    const big = ('こんにちは🚀BetterTab—' + 'αβγδε').repeat(800);
    const chunks = chunkString(big, 7600, (i) => `sync:${i}`);
    assert.ok(chunks.length > 1);
    const enc = new TextEncoder();
    for (let i = 0; i < chunks.length; i++) {
      const total = enc.encode(`sync:${i}`).length + enc.encode(JSON.stringify(chunks[i])).length;
      assert.ok(total <= 8192, `Chunk ${i} exceeded 8192 bytes: ${total}`);
    }
    assert.equal(chunks.join(''), big);
  }],
  ['extractSyncPayload excludes tokens and device-local settings', (assert) => {
    const payload = extractSyncPayload({
      v: 2,
      activeProfile: 'work',
      settings: {
        clock24: true,
        weatherLoc: { name: 'Delhi' },
        syncEnabled: true,
        bookmarksStrip: true,
        backupWallpapers: true,
        apiToken: 'secret-123',
        authKey: 'secret-456',
      },
      modeSettings: {},
      profiles: [{ id: 'work', name: 'Work', wallpaper: 'builtin', apps: [], widgets: [{ id: 'w1' }] }],
    });
    assert.equal(payload.settings.clock24, true);
    assert.equal('weatherLoc' in payload.settings, false);
    assert.equal('syncEnabled' in payload.settings, false);
    assert.equal('bookmarksStrip' in payload.settings, false);
    assert.equal('backupWallpapers' in payload.settings, false);
    assert.equal('apiToken' in payload.settings, false);
    assert.equal('authKey' in payload.settings, false);
    assert.equal('widgets' in payload.profiles[0], false);
  }],
  ['stale chunk cleanup & round trip via createSync', async (assert) => {
    await sync.area.set({ 'sync:0': 'old0', 'sync:1': 'old1', 'sync:2': 'old2', 'sync:meta': { n: 3, updatedAt: 1, by: 'other' } });
    let applied = null;
    const s = createSync({
      getState: () => ({ v: 2, activeProfile: 'chill', settings: { clock24: true }, modeSettings: {}, profiles: [{ id: 'chill', name: 'Chill', wallpaper: 'dusk', apps: [] }] }),
      onRemote: (p) => { applied = p; },
    });
    const ok = await s.pushNow({
      v: 2,
      activeProfile: 'chill',
      settings: { clock24: true },
      modeSettings: {},
      profiles: [{ id: 'chill', name: 'Chill', wallpaper: 'dusk', apps: [] }],
    });
    assert.equal(ok, true);
    const dumped = sync.dump();
    assert.equal('sync:2' in dumped, false);
    assert.equal(JSON.parse(dumped['sync:0']).settings.clock24, true);
    assert.equal(applied, null);
  }],
  ['older remote payload is ignored using updatedAt', async (assert) => {
    await local.area.set({ 'sync:localAt': 5000 });
    const older = JSON.stringify({ v: 2, activeProfile: 'work', settings: {}, modeSettings: {}, profiles: [{ id: 'work', name: 'Work', wallpaper: 'builtin', apps: [] }] });
    await sync.area.set({ 'sync:0': older, 'sync:meta': { n: 1, updatedAt: 1000, by: 'other-device' } });
    let applied = null;
    const s = createSync({
      getState: () => ({ v: 2, activeProfile: 'chill', settings: { syncEnabled: true }, profiles: [{ id: 'chill', name: 'Chill', wallpaper: 'dusk', apps: [] }] }),
      onRemoteChange: (p) => { applied = p; },
    });
    const res = await s.init({ v: 2, activeProfile: 'chill', settings: { syncEnabled: true }, profiles: [{ id: 'chill', name: 'Chill', wallpaper: 'dusk', apps: [] }] });
    assert.equal(res, null);
    assert.equal(applied, null);
  }],
  ['echo guard: applying remote payload does not schedule a push', async (assert) => {
    let remoteReceived = 0;
    const st = { v: 2, activeProfile: 'chill', settings: { syncEnabled: true }, modeSettings: {}, profiles: [{ id: 'chill', name: 'Chill', wallpaper: 'dusk', apps: [] }] };
    const s = createSync({
      getState: () => st,
      onRemoteChange: () => { remoteReceived++; },
    });
    await s.init(st);
    sync.resetSetCalls();
    const payload = JSON.stringify({ v: 2, activeProfile: 'work', settings: { clock24: true }, modeSettings: {}, profiles: [{ id: 'work', name: 'Work', wallpaper: 'builtin', apps: [] }] });
    await sync.area.set({ 'sync:0': payload, 'sync:meta': { n: 1, updatedAt: Date.now() + 99999, by: 'remote-device' } });
    await new Promise((r) => setTimeout(r, 260));
    assert.equal(remoteReceived, 1);
    // Applying remote should not trigger any extra sync.set writes beyond our test setup write.
    assert.equal(sync.getSetCalls(), 1);
    const merged = mergeSyncPayload(
      { v: 2, activeProfile: 'chill', settings: { weatherLoc: { name: 'Mumbai' } }, profiles: [{ id: 'work', name: 'Work', apps: [], widgets: [{ id: 'w' }] }] },
      JSON.parse(payload),
    );
    assert.deepEqual(merged.settings.weatherLoc, { name: 'Mumbai' });
    assert.equal(merged.profiles[0].widgets[0].id, 'w');
  }],
]);
