// CROSS-WEEK CARRYOVER BALANCE — PURE unit tests (dp_carryover_balance_v1,
// 2026-06-15). detectOwedClusters flags a region SCHEDULED last microcycle that
// got ZERO real working sets; reorderSplitForCarryover front-loads it this week
// (placement only — same day-type multiset, never last, spacing-safe). The OFF /
// empty-owed arm MUST be byte-identical to the legacy split. Deterministic: every
// time comes from the injected clock, never Date.now().

import { describe, it, expect, beforeEach } from 'vitest';
import { detectOwedClusters, detectDoneEarlySwap } from '../scheduleAdapter/carryoverBalance.js';
import { clusterForDay, frequencyToSplit, reorderSplitForCarryover } from '../scheduleAdapter/frequencySplit.js';
import { getExerciseMetadata } from '../../exerciseLibrary.js';

// Carryover placement is asserted on the template's day mapping; dp_split_layout_spacing_v1
// (recovery reorder by calendar) is covered in frequencySplit.layoutSpacing.test.js.
beforeEach(() => {
  localStorage.setItem('_devFlags', JSON.stringify({ dp_split_layout_spacing_v1: false }));
});

// A fixed planning clock (Thu 2026-06-04, LOCAL). resolveWeekStartMs derives the
// LOCAL MONDAY 00:00 of nowMs's week (the Monday-anchored microcycle boundary, like
// getWeekStartIso / mapDateToIndex) — Monday 2026-06-01 local — so the prior window
// [Monday-7d, Monday) is deterministic from nowMs. Built with LOCAL Date so the test
// agrees with the function's local-weekday math on any test machine's timezone.
const NOW_MS = new Date(2026, 5, 4, 12, 0, 0).getTime(); // Thu 2026-06-04 12:00 local
const WEEK_START = new Date(2026, 5, 1, 0, 0, 0, 0).getTime(); // Monday 2026-06-01 00:00 local
const IN_WINDOW = new Date(2026, 4, 30, 12, 0, 0).getTime(); // Sat 2026-05-30 — inside [Mon-7d, Mon)

// Real canonical exercises (verified muscle_target_primary RO group):
const EX = {
  chest: 'Incline DB Press',         // piept   → push/upper
  back: 'Lat Pulldown',              // spate   → pull/upper
  shoulders: 'DB Shoulder Press',    // umeri   → push/upper
  biceps: 'Incline DB Curl',         // biceps  → pull/upper
  quads: 'Leg Press',                // picioare-quads      → lower/legs
  hams: 'Romanian Deadlift',         // picioare-hamstrings → lower/legs
};

const log = (ex, ts) => ({ ex, ts, w: 50, reps: 8 });

// v-taper @4d week: Wed/Thu/Fri/Sat (indices 2,3,4,5). The de-emph template
// FOCUS_LOWER_DEEMPH_SPLITS[4] = ['push','pull','upper','lower'] → lower is LAST.
const VTAPER_WEEK = [false, false, true, true, true, true, false];
const ACTIVE_IDXS = [2, 3, 4, 5];

describe('detectOwedClusters — detection', () => {
  it('a region scheduled last week with ZERO in-window logs → owed', () => {
    // Only upper-body work last week → push/pull/upper all received real sets,
    // lower received NONE → owed = ['lower'].
    const recoveryLogs = [
      log(EX.chest, IN_WINDOW),
      log(EX.back, IN_WINDOW),
      log(EX.shoulders, IN_WINDOW),
      log(EX.biceps, IN_WINDOW),
    ];
    const owed = detectOwedClusters({
      recoveryLogs,
      activeWeek: VTAPER_WEEK,
      focusPreset: 'v-taper',
      nowMs: NOW_MS,
    });
    expect(owed).toEqual(['lower']);
  });

  it('a region TRAINED last week → not owed', () => {
    // Lower IS trained → lower not owed. Push/pull/upper also covered → owed empty.
    const recoveryLogs = [
      log(EX.chest, IN_WINDOW),
      log(EX.back, IN_WINDOW),
      log(EX.shoulders, IN_WINDOW),
      log(EX.biceps, IN_WINDOW),
      log(EX.quads, IN_WINDOW),
      log(EX.hams, IN_WINDOW),
    ];
    const owed = detectOwedClusters({
      recoveryLogs,
      activeWeek: VTAPER_WEEK,
      focusPreset: 'v-taper',
      nowMs: NOW_MS,
    });
    expect(owed).toEqual([]);
  });

  it('a log OUTSIDE the prior window does not count as trained', () => {
    // A lower log timestamped at NOW (this week, not the prior window) must NOT
    // rescue lower → lower is still owed.
    const recoveryLogs = [
      log(EX.chest, IN_WINDOW),
      log(EX.back, IN_WINDOW),
      log(EX.shoulders, IN_WINDOW),
      log(EX.biceps, IN_WINDOW),
      log(EX.quads, NOW_MS), // this week, outside [start-7d, start)
    ];
    const owed = detectOwedClusters({
      recoveryLogs,
      activeWeek: VTAPER_WEEK,
      focusPreset: 'v-taper',
      nowMs: NOW_MS,
    });
    expect(owed).toEqual(['lower']);
  });

  it('cold-start (no logs) → []', () => {
    expect(detectOwedClusters({
      recoveryLogs: [],
      activeWeek: VTAPER_WEEK,
      focusPreset: 'v-taper',
      nowMs: NOW_MS,
    })).toEqual([]);
  });

  it('malformed inputs → [] (graceful)', () => {
    expect(detectOwedClusters({ recoveryLogs: null, activeWeek: VTAPER_WEEK, nowMs: NOW_MS })).toEqual([]);
    expect(detectOwedClusters({ recoveryLogs: [], activeWeek: null, nowMs: NOW_MS })).toEqual([]);
    expect(detectOwedClusters({ recoveryLogs: [log(EX.chest, IN_WINDOW)], activeWeek: VTAPER_WEEK })).toEqual([]); // no nowMs/weekStartMs
    expect(detectOwedClusters()).toEqual([]);
  });

  it('honors an explicit weekStartMs over nowMs', () => {
    // With weekStartMs supplied, the window is [weekStartMs-7d, weekStartMs).
    const owed = detectOwedClusters({
      recoveryLogs: [log(EX.chest, IN_WINDOW), log(EX.back, IN_WINDOW), log(EX.shoulders, IN_WINDOW), log(EX.biceps, IN_WINDOW)],
      activeWeek: VTAPER_WEEK,
      focusPreset: 'v-taper',
      nowMs: 0, // would be useless, but weekStartMs takes precedence
      weekStartMs: WEEK_START,
    });
    expect(owed).toEqual(['lower']);
  });
});

describe('detectOwedClusters — DST-safe prior-microcycle window (CAL-DST-01)', () => {
  // The prior window MUST step back 7 CALENDAR days, not a fixed 7*86400000ms. A
  // fixed-ms step drifts an hour across a DST transition, so the window edge lands
  // an hour off the true local Monday 00:00 and mis-attributes a skipped cluster.
  //
  // Discriminating case (current microcycle start = Mon 2026-03-30 00:00 LOCAL, the
  // Monday after the EU spring-forward on Sun 2026-03-29):
  //   calendar window  = [Mon 2026-03-23 00:00, Mon 2026-03-30 00:00)  ← correct
  //   fixed-ms window  = [Sun 2026-03-22 23:00, ...)                   ← drifted -1h
  // A 'lower' log at Sun 2026-03-22 23:30 LOCAL belongs to the week BEFORE last:
  //   calendar → EXCLUDED → lower stays owed   (correct, ['lower'])
  //   fixed-ms → wrongly INCLUDED → lower falsely rescued → owed []   (the bug)
  const DST_START = new Date(2026, 2, 30, 0, 0, 0, 0).getTime(); // Mon 2026-03-30 00:00 local
  // Only the EXACT divergence holds on a DST-observing TZ; guard so the behavioral
  // assertion is meaningful (and the idiom is still locked below regardless).
  const fixedMsStart = DST_START - 7 * 86400000;
  const calDayEdge = (() => { const d = new Date(DST_START); d.setDate(d.getDate() - 7); d.setHours(0, 0, 0, 0); return d.getTime(); })();
  const windowsDiverge = fixedMsStart !== calDayEdge;

  it('window edge is local-midnight-7-days-prior (locks the setDate idiom)', () => {
    // Holds on every TZ: a normal week's prior-window start is the LOCAL 00:00 of
    // the day exactly 7 calendar days before the microcycle start.
    const expected = (() => { const d = new Date(WEEK_START); d.setDate(d.getDate() - 7); d.setHours(0, 0, 0, 0); return d.getTime(); })();
    // Mon 2026-06-01 - 7d = Mon 2026-05-25 00:00 local; a log just inside that edge
    // rescues its cluster, a log just before it does not.
    const justInside = expected + 60 * 1000; // +1 min, inside the prior window
    const justBefore = expected - 60 * 1000; // -1 min, the week before last
    const owedInside = detectOwedClusters({
      recoveryLogs: [log(EX.chest, justInside), log(EX.back, justInside), log(EX.shoulders, justInside), log(EX.biceps, justInside), log(EX.quads, justInside), log(EX.hams, justInside)],
      activeWeek: VTAPER_WEEK, focusPreset: 'v-taper', weekStartMs: WEEK_START,
    });
    const owedBefore = detectOwedClusters({
      recoveryLogs: [log(EX.chest, justInside), log(EX.back, justInside), log(EX.shoulders, justInside), log(EX.biceps, justInside), log(EX.quads, justBefore), log(EX.hams, justBefore)],
      activeWeek: VTAPER_WEEK, focusPreset: 'v-taper', weekStartMs: WEEK_START,
    });
    expect(owedInside).toEqual([]); // lower trained inside the window → not owed
    expect(owedBefore).toEqual(['lower']); // lower log fell before the edge → owed
  });

  it('a log in the DST-drift hour is attributed to the correct microcycle', () => {
    if (!windowsDiverge) {
      // Non-DST runner: the two windows coincide, so there is no drift hour to
      // discriminate. The idiom-lock test above still guards the calendar stepping.
      expect(fixedMsStart).toBe(calDayEdge);
      return;
    }
    // 'lower' logged Sun 2026-03-22 23:30 local — the prior-PRIOR week. Upper-body
    // trained inside the true prior window (Mon 2026-03-23 12:00).
    const driftHourLog = new Date(2026, 2, 22, 23, 30, 0, 0).getTime(); // in fixed-ms window, NOT calendar
    const truePriorLog = new Date(2026, 2, 23, 12, 0, 0, 0).getTime(); // inside both windows
    const owed = detectOwedClusters({
      recoveryLogs: [
        log(EX.chest, truePriorLog),
        log(EX.back, truePriorLog),
        log(EX.shoulders, truePriorLog),
        log(EX.biceps, truePriorLog),
        log(EX.quads, driftHourLog), // calendar EXCLUDES → lower not rescued
        log(EX.hams, driftHourLog),
      ],
      activeWeek: VTAPER_WEEK,
      focusPreset: 'v-taper',
      weekStartMs: DST_START,
    });
    // Calendar window correctly excludes the drift-hour lower log → lower owed.
    // (The old fixed-ms window would wrongly include it → owed [].)
    expect(owed).toEqual(['lower']);
  });
});

describe('reorderSplitForCarryover — placement', () => {
  it("owed 'lower' last in [push,pull,upper,lower] → moved earlier, NOT last, multiset preserved", () => {
    const split = ['push', 'pull', 'upper', 'lower'];
    const out = reorderSplitForCarryover(split, ['lower']);
    expect(out[out.length - 1]).not.toBe('lower'); // no longer last
    expect(out.indexOf('lower')).toBeLessThan(split.length - 1); // earlier slot
    // Same day-type multiset (placement only, no add/drop).
    expect([...out].sort()).toEqual([...split].sort());
    // Reordering must not add same-cluster adjacency (all distinct here → 0).
    const adj = (s) => s.reduce((n, c, i) => n + (i > 0 && s[i - 1] === c ? 1 : 0), 0);
    expect(adj(out)).toBeLessThanOrEqual(adj(split));
  });

  it('non-owed split is returned UNCHANGED (byte-identical)', () => {
    const split = ['push', 'pull', 'upper', 'lower'];
    expect(reorderSplitForCarryover(split, [])).toBe(split); // same reference, no copy
    expect(reorderSplitForCarryover(split, ['push'])).toEqual(split); // push already first → no move
  });

  it('owed push (chest-only) goes to an earlier non-adjacency-worsening slot', () => {
    const split = ['pull', 'upper', 'lower', 'push'];
    const out = reorderSplitForCarryover(split, ['push']);
    expect(out.indexOf('push')).toBeLessThan(split.length - 1);
    expect([...out].sort()).toEqual([...split].sort());
  });
});

describe('determinism — same inputs × 2 are byte-identical', () => {
  const recoveryLogs = [
    log(EX.chest, IN_WINDOW),
    log(EX.back, IN_WINDOW),
    log(EX.shoulders, IN_WINDOW),
    log(EX.biceps, IN_WINDOW),
  ];
  it('detectOwedClusters is deterministic', () => {
    const a = detectOwedClusters({ recoveryLogs, activeWeek: VTAPER_WEEK, focusPreset: 'v-taper', nowMs: NOW_MS });
    const b = detectOwedClusters({ recoveryLogs, activeWeek: VTAPER_WEEK, focusPreset: 'v-taper', nowMs: NOW_MS });
    expect(a).toEqual(b);
  });
  it('reorderSplitForCarryover is deterministic', () => {
    const split = ['push', 'pull', 'upper', 'lower'];
    const a = reorderSplitForCarryover(split, ['lower']);
    const b = reorderSplitForCarryover(split, ['lower']);
    expect(a).toEqual(b);
  });
});

describe('empty owed → clusterForDay byte-identical across all positions', () => {
  it('matches the legacy clusterForDay for >=3 clusters (the flag-OFF guarantee)', () => {
    // Empty owedClusters → reorderSplitForCarryover returns the split unchanged →
    // every day's cluster is identical to the no-owed default-arg path.
    for (let preset of ['balanced', 'v-taper', 'lower']) {
      for (let day = 0; day < 7; day++) {
        const legacy = clusterForDay(VTAPER_WEEK, day, preset, false); // default owed []
        const withEmpty = clusterForDay(VTAPER_WEEK, day, preset, false, []);
        expect(withEmpty, `preset=${preset} day=${day}`).toBe(legacy);
      }
    }
    // And the split itself is byte-identical with empty owed.
    expect(frequencyToSplit(4, 'v-taper', false, [])).toEqual(frequencyToSplit(4, 'v-taper', false));
  });
});

describe('FOUNDER CASE — v-taper @4d, skipped lower last week', () => {
  it('this week the lower cluster is NOT the last active-day cluster', () => {
    // Last week: zero lower-body work logged (only upper-body), so detect flags lower.
    const recoveryLogs = [
      log(EX.chest, IN_WINDOW),
      log(EX.back, IN_WINDOW),
      log(EX.shoulders, IN_WINDOW),
      log(EX.biceps, IN_WINDOW),
    ];
    const owed = detectOwedClusters({
      recoveryLogs,
      activeWeek: VTAPER_WEEK,
      focusPreset: 'v-taper',
      nowMs: NOW_MS,
    });
    expect(owed).toContain('lower');

    // BEFORE: the last active day (Sat, idx 5) was 'lower'.
    const lastActiveDay = ACTIVE_IDXS[ACTIVE_IDXS.length - 1];
    expect(clusterForDay(VTAPER_WEEK, lastActiveDay, 'v-taper', false)).toBe('lower');

    // AFTER (owed threaded): the lower cluster is moved off the last slot — the
    // last active-day cluster is no longer 'lower' (the user trains legs fresh).
    const clustersAfter = ACTIVE_IDXS.map((d) => clusterForDay(VTAPER_WEEK, d, 'v-taper', false, owed));
    expect(clustersAfter[clustersAfter.length - 1]).not.toBe('lower');
    // 'lower' is still trained this week (placement only — never dropped).
    expect(clustersAfter).toContain('lower');
    // Same day-type multiset as the legacy week (no add/drop).
    const clustersBefore = ACTIVE_IDXS.map((d) => clusterForDay(VTAPER_WEEK, d, 'v-taper', false));
    expect([...clustersAfter].sort()).toEqual([...clustersBefore].sort());
  });
});

// Founder 2026-10-09: v-taper 4d on Tue/Thu/Fri/Sat (push/pull/upper/lower). He trained
// LEGS off-app on Friday (scheduled UPPER); the template still planned LOWER for Saturday.
describe('detectDoneEarlySwap — a past day already trained today\'s cluster', () => {
  const HIS_WEEK = [false, true, false, true, true, true, false];
  const SAT = new Date(2026, 9, 10, 8, 0).getTime();
  const at = (d, h = 8) => new Date(2026, 9, d, h, 0).getTime(); // Oct d, 2026 (Mon = 5th)
  const base = { activeWeek: HIS_WEEK, focusPreset: 'v-taper', nowMs: SAT, todayIdx: 5 };

  it('Friday did the legs → Saturday takes Friday\'s skipped UPPER, planned as Friday', () => {
    expect(clusterForDay(HIS_WEEK, 5, 'v-taper', false)).toBe('lower');
    expect(clusterForDay(HIS_WEEK, 4, 'v-taper', false)).toBe('upper');
    const recoveryLogs = [
      log(EX.chest, at(6)), log(EX.shoulders, at(6)), // Tue push
      log(EX.back, at(8)), log(EX.biceps, at(8)), // Thu pull
      log(EX.quads, at(9)), log(EX.hams, at(9)), // Fri: legs instead of upper
    ];
    expect(detectDoneEarlySwap({ ...base, recoveryLogs })).toEqual({ cluster: 'upper', fromDay: 4 });
  });

  it('the week went as scheduled → no swap', () => {
    const recoveryLogs = [log(EX.chest, at(6)), log(EX.back, at(8)), log(EX.chest, at(9)), log(EX.back, at(9))];
    expect(detectDoneEarlySwap({ ...base, recoveryLogs })).toBeNull();
  });

  it('the skipped cluster was trained elsewhere this week → no swap', () => {
    const recoveryLogs = [
      log(EX.chest, at(6)), log(EX.back, at(6)), log(EX.shoulders, at(6)), log(EX.biceps, at(6)), // Tue did upper
      log(EX.quads, at(9)), log(EX.hams, at(9)), // Fri legs
    ];
    expect(detectDoneEarlySwap({ ...base, recoveryLogs })).toBeNull();
  });

  it('legs on a REST day leave the template alone (no skipped scheduled cluster to take)', () => {
    const recoveryLogs = [log(EX.quads, at(7)), log(EX.hams, at(7))]; // Wed = rest
    expect(detectDoneEarlySwap({ ...base, recoveryLogs })).toBeNull();
  });
});

// Founder 2026-11-16 (upper 4d Mon/Tue/Thu/Fri = push/pull/upper/lower): the rear-delt
// isolation moved onto the pull day (dp_rear_delt_pull_day_v1). Tuesday's back + biceps +
// Reverse Pec Deck then read as 'upper' (3 of 5 groups > 2 of 2) and Thursday's upper day
// was swapped for a second pull day.
describe('detectDoneEarlySwap — a day that trained all of its own cluster did its own cluster', () => {
  const WEEK = [true, true, false, true, true, false, false];
  const THU = new Date(2026, 10, 19, 7, 30).getTime();
  const at = (d, h = 9) => new Date(2026, 10, d, h, 0).getTime();
  it('pull day + Reverse Pec Deck → Thursday stays upper', () => {
    expect(clusterForDay(WEEK, 1, 'upper', true)).toBe('pull');
    expect(clusterForDay(WEEK, 3, 'upper', true)).toBe('upper');
    const recoveryLogs = [
      log(EX.chest, at(16)), log(EX.shoulders, at(16)),
      log(EX.back, at(17)), log(EX.biceps, at(17)), log('Reverse Pec Deck', at(17)),
    ];
    expect(detectDoneEarlySwap({ activeWeek: WEEK, focusPreset: 'upper', splitRebalance: true, nowMs: THU, todayIdx: 3, recoveryLogs })).toBeNull();
  });
});

// Founder 2026-12-19 ("saptamana asta nu apare deloc sa fac picioare"): push and pull days
// read as 'upper' under a balanced template, so no past day "did" today's push and the
// one-to-one swap never fired; legs stayed untrained all week (dp_week_redundant_day_swap_v1).
describe('detectDoneEarlySwap — today\'s groups already got their days, an earlier cluster got none', () => {
  const WEEK = [true, true, true, true, true, false, false]; // Mon-Fri
  const WED = new Date(2026, 11, 16, 8, 0).getTime(); // Mon = Dec 14
  const at = (d, h = 9) => new Date(2026, 11, d, h, 0).getTime();
  const base = { activeWeek: WEEK, focusPreset: 'balanced', splitRebalance: true, nowMs: WED, todayIdx: 2 };
  const pushDay = (d) => [log(EX.chest, at(d)), log(EX.shoulders, at(d)), log('Pushdown', at(d))];

  it('push twice already (read as upper) and legs untouched → Wednesday takes Tuesday\'s lower', () => {
    expect(getExerciseMetadata('Pushdown').muscle_target_primary).toBe('triceps');
    expect([0, 1, 2].map((d) => clusterForDay(WEEK, d, 'balanced', true))).toEqual(['upper', 'lower', 'push']);
    const recoveryLogs = [...pushDay(14), ...pushDay(15)];
    expect(detectDoneEarlySwap({ ...base, recoveryLogs })).toEqual({ cluster: 'lower', fromDay: 1 });
  });

  it('flag OFF → template stands', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_split_layout_spacing_v1: false, dp_week_redundant_day_swap_v1: false }));
    expect(detectDoneEarlySwap({ ...base, recoveryLogs: [...pushDay(14), ...pushDay(15)] })).toBeNull();
  });

  it('today\'s groups are still short of their template days → template stands', () => {
    const recoveryLogs = [log(EX.back, at(14)), log(EX.biceps, at(14)), ...pushDay(15)];
    expect(detectDoneEarlySwap({ ...base, recoveryLogs })).toBeNull();
  });

  it('the skipped legs were trained on Sunday (< 72 h) → template stands', () => {
    const recoveryLogs = [log(EX.quads, at(13, 18)), log(EX.hams, at(13, 18)), ...pushDay(14), ...pushDay(15)];
    expect(detectDoneEarlySwap({ ...base, recoveryLogs })).toBeNull();
  });

  it('legs got work this week → not untouched → template stands', () => {
    const recoveryLogs = [...pushDay(14), ...pushDay(15), log(EX.quads, at(15, 19))];
    expect(detectDoneEarlySwap({ ...base, recoveryLogs })).toBeNull();
  });
});
