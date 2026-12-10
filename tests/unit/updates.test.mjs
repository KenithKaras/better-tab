import { runSuite } from './assert.mjs';
import { compareVersions, REPO, UPSTREAM_REPO } from '../../js/updates.js';
import { installUpdate } from '../../js/updater.js';

await runSuite('updates', [
  ['compareVersions compares semver and v-tags', (assert) => {
    assert.ok(compareVersions('1.2.0', '1.1.0') > 0);
    assert.equal(compareVersions('v1.2.0', '1.2.0'), 0);
    assert.ok(compareVersions('1.0.9', '1.0.10') < 0);
    assert.ok(compareVersions('v2', '1.9.9') > 0);
  }],
  ['installUpdate refuses to run while REPO === UPSTREAM_REPO', async (assert) => {
    assert.equal(REPO, UPSTREAM_REPO);
    await assert.rejects(
      () => installUpdate({ version: '9.9.9', download: 'https://example.com/a.zip', sha256: 'a'.repeat(64) }),
      /In-place updates are disabled on this fork/,
    );
  }],
]);
