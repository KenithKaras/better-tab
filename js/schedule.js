// @ts-check
// Pure mode-schedule evaluator (no DOM, no chrome APIs).
// Rules: { id, days: number[] (0=Sun..6=Sat), start: 'HH:MM', end: 'HH:MM', mode: string }

export const MAX_SCHEDULE_RULES = 4;

/** Parse 'HH:MM' into minutes since midnight (0..1439), or -1 if invalid. */
export function parseMinutes(hhmm) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return -1;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return -1;
  return h * 60 + min;
}

function dateKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Validate a schedule rule object. Returns true if days, times, and mode are valid. */
export function isValidScheduleRule(rule, validModes = null) {
  if (!rule || typeof rule !== 'object') return false;
  if (!Array.isArray(rule.days) || !rule.days.length) return false;
  if (rule.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return false;
  const startMin = parseMinutes(rule.start);
  const endMin = parseMinutes(rule.end);
  if (startMin < 0 || endMin < 0 || startMin === endMin) return false;
  if (!rule.mode || typeof rule.mode !== 'string') return false;
  if (validModes && !validModes.has(rule.mode)) return false;
  return true;
}

/**
 * Evaluate schedule rules in list order (first match wins).
 * Rules with end < start cross midnight and are evaluated against their start day.
 * @param {Array<{ id?: string, days: number[], start: string, end: string, mode: string }>} rules
 * @param {string} defaultMode
 * @param {Date} [date]
 * @param {Set<string> | null} [validModes]
 * @returns {{ mode: string, segmentId: string, ruleId: string | null, until: string | null }}
 */
export function resolveScheduledMode(rules, defaultMode, date = new Date(), validModes = null) {
  const list = Array.isArray(rules) ? rules.slice(0, MAX_SCHEDULE_RULES) : [];
  const todayDay = date.getDay();
  const nowMin = date.getHours() * 60 + date.getMinutes();
  const yestDate = new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1);
  const yestDay = yestDate.getDay();

  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (!isValidScheduleRule(r, validModes)) continue;
    const startMin = parseMinutes(r.start);
    const endMin = parseMinutes(r.end);
    const rid = r.id || `rule-${i}`;

    if (startMin < endMin) {
      if (r.days.includes(todayDay) && nowMin >= startMin && nowMin < endMin) {
        return {
          mode: r.mode,
          segmentId: `${rid}@${dateKey(date)}`,
          ruleId: rid,
          until: r.end,
        };
      }
    } else {
      // Crosses midnight: [startMin, 1440) on start day, or [0, endMin) from yesterday's start day.
      if (r.days.includes(todayDay) && nowMin >= startMin) {
        return {
          mode: r.mode,
          segmentId: `${rid}@${dateKey(date)}`,
          ruleId: rid,
          until: r.end,
        };
      }
      if (r.days.includes(yestDay) && nowMin < endMin) {
        return {
          mode: r.mode,
          segmentId: `${rid}@${dateKey(yestDate)}`,
          ruleId: rid,
          until: r.end,
        };
      }
    }
  }

  let fallback = defaultMode;
  if (validModes && validModes.size && !validModes.has(fallback)) {
    fallback = validModes.values().next().value;
  }

  // Find the earliest valid rule starting later today so UI can show "until HH:MM".
  let nextStartMin = Infinity;
  let nextStartStr = null;
  for (const r of list) {
    if (!isValidScheduleRule(r, validModes)) continue;
    if (!r.days.includes(todayDay)) continue;
    const startMin = parseMinutes(r.start);
    if (startMin > nowMin && startMin < nextStartMin) {
      nextStartMin = startMin;
      nextStartStr = r.start;
    }
  }

  return {
    mode: fallback,
    segmentId: 'default',
    ruleId: null,
    until: nextStartStr,
  };
}
