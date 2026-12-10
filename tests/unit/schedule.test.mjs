import { runSuite } from './assert.mjs';
import { resolveScheduledMode } from '../../js/schedule.js';

const validModes = new Set(['chill', 'work', 'study']);

await runSuite('schedule', [
  ['weekday window matches', (assert) => {
    const rules = [{ id: 'r1', days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', mode: 'work' }];
    const res = resolveScheduledMode(rules, 'chill', new Date(2026, 11, 9, 10, 30), validModes);
    assert.equal(res.mode, 'work');
    assert.equal(res.segmentId, 'r1@2026-12-09');
    assert.equal(res.until, '18:00');
  }],
  ['midnight crossing keeps same segmentId across midnight', (assert) => {
    const rules = [{ id: 'night', days: [5], start: '22:00', end: '06:00', mode: 'study' }];
    const fri = resolveScheduledMode(rules, 'chill', new Date(2026, 11, 11, 23, 30), validModes);
    const sat = resolveScheduledMode(rules, 'chill', new Date(2026, 11, 12, 2, 15), validModes);
    const end = resolveScheduledMode(rules, 'chill', new Date(2026, 11, 12, 6, 0), validModes);
    assert.equal(fri.mode, 'study');
    assert.equal(sat.mode, 'study');
    assert.equal(fri.segmentId, 'night@2026-12-11');
    assert.equal(sat.segmentId, 'night@2026-12-11');
    assert.equal(end.mode, 'chill');
    assert.equal(end.segmentId, 'default');
  }],
  ['first match wins', (assert) => {
    const rules = [
      { id: 'first', days: [3], start: '10:00', end: '12:00', mode: 'study' },
      { id: 'second', days: [3], start: '09:00', end: '18:00', mode: 'work' },
    ];
    const res = resolveScheduledMode(rules, 'chill', new Date(2026, 11, 9, 11, 0), validModes);
    assert.equal(res.mode, 'study');
    assert.equal(res.ruleId, 'first');
  }],
  ['no match falls back to default', (assert) => {
    const rules = [{ id: 'r1', days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', mode: 'work' }];
    const res = resolveScheduledMode(rules, 'chill', new Date(2026, 11, 12, 14, 0), validModes);
    assert.equal(res.mode, 'chill');
    assert.equal(res.segmentId, 'default');
  }],
  ['deleted mode rule is skipped', (assert) => {
    const rules = [
      { id: 'gone', days: [3], start: '09:00', end: '18:00', mode: 'deleted-mode' },
      { id: 'ok', days: [3], start: '09:00', end: '18:00', mode: 'work' },
    ];
    const res = resolveScheduledMode(rules, 'chill', new Date(2026, 11, 9, 12, 0), validModes);
    assert.equal(res.mode, 'work');
    assert.equal(res.ruleId, 'ok');
  }],
  ['manual override segmentId differs on next segment boundary', (assert) => {
    const rules = [{ id: 'r1', days: [3], start: '09:00', end: '18:00', mode: 'work' }];
    const seg1 = resolveScheduledMode(rules, 'chill', new Date(2026, 11, 9, 10, 0), validModes).segmentId;
    const seg2 = resolveScheduledMode(rules, 'chill', new Date(2026, 11, 9, 18, 0), validModes).segmentId;
    assert.notEqual(seg1, seg2);
    assert.equal(seg2, 'default');
  }],
]);
