import assert from 'node:assert/strict';
import { resolveScheduledMode } from '../js/schedule.js';

const validModes = new Set(['chill', 'work', 'study']);

// 1. Weekday window: Wed 10:30 matches Mon-Fri 09:00-18:00
{
  const rules = [{ id: 'r1', days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', mode: 'work' }];
  const wedMorning = new Date(2026, 11, 9, 10, 30); // Wed Dec 9 2026
  const res = resolveScheduledMode(rules, 'chill', wedMorning, validModes);
  assert.equal(res.mode, 'work');
  assert.equal(res.ruleId, 'r1');
  assert.equal(res.until, '18:00');
  assert.equal(res.segmentId, 'r1@2026-12-09');
}

// 2. Midnight crossing: Fri 23:30 and Sat 02:00 both match Fri 22:00-06:00 with same segmentId; Sat 06:00 -> default
{
  const rules = [{ id: 'night', days: [5], start: '22:00', end: '06:00', mode: 'study' }];
  const friLate = new Date(2026, 11, 11, 23, 30); // Fri Dec 11 2026
  const satEarly = new Date(2026, 11, 12, 2, 0);  // Sat Dec 12 2026
  const satEnd = new Date(2026, 11, 12, 6, 0);    // Sat Dec 12 2026

  const r1 = resolveScheduledMode(rules, 'chill', friLate, validModes);
  const r2 = resolveScheduledMode(rules, 'chill', satEarly, validModes);
  const r3 = resolveScheduledMode(rules, 'chill', satEnd, validModes);

  assert.equal(r1.mode, 'study');
  assert.equal(r2.mode, 'study');
  assert.equal(r1.segmentId, 'night@2026-12-11');
  assert.equal(r2.segmentId, 'night@2026-12-11');
  assert.equal(r3.mode, 'chill');
  assert.equal(r3.segmentId, 'default');
}

// 3. No match -> default mode
{
  const rules = [{ id: 'r1', days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', mode: 'work' }];
  const satNoon = new Date(2026, 11, 12, 12, 0);
  const res = resolveScheduledMode(rules, 'chill', satNoon, validModes);
  assert.equal(res.mode, 'chill');
  assert.equal(res.segmentId, 'default');
  assert.equal(res.ruleId, null);
}

// 4. Deleted mode skipped -> falls through to next matching rule or default
{
  const rules = [
    { id: 'gone', days: [3], start: '09:00', end: '18:00', mode: 'deleted-mode' },
    { id: 'fallback-rule', days: [3], start: '09:00', end: '18:00', mode: 'work' },
  ];
  const wedNoon = new Date(2026, 11, 9, 12, 0);
  const res = resolveScheduledMode(rules, 'chill', wedNoon, validModes);
  assert.equal(res.mode, 'work');
  assert.equal(res.ruleId, 'fallback-rule');
}

// 5. First-match-wins when two rules overlap
{
  const rules = [
    { id: 'first', days: [3], start: '10:00', end: '12:00', mode: 'study' },
    { id: 'second', days: [3], start: '09:00', end: '18:00', mode: 'work' },
  ];
  const wed11 = new Date(2026, 11, 9, 11, 0);
  const res = resolveScheduledMode(rules, 'chill', wed11, validModes);
  assert.equal(res.mode, 'study');
  assert.equal(res.ruleId, 'first');
}

// 6. Invalid rules (empty days, equal start/end) are ignored
{
  const rules = [
    { id: 'bad1', days: [], start: '09:00', end: '18:00', mode: 'work' },
    { id: 'bad2', days: [3], start: '09:00', end: '09:00', mode: 'work' },
  ];
  const wed10 = new Date(2026, 11, 9, 10, 0);
  const res = resolveScheduledMode(rules, 'chill', wed10, validModes);
  assert.equal(res.mode, 'chill');
  assert.equal(res.segmentId, 'default');
}

console.log('schedule.test.mjs: all 6 assertions passed');
