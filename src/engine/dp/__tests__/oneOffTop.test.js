// dp_one_off_top_v1 — one set above what was asked does not move the next load until it is
// done again. Flat Chest Press Machine, asked 70 kg: 80 on by mistake, then 70 and 60.
import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../../dp.js';
import { DB } from '../../../db.js';
import { withoutOneOffTop } from '../oneOffTop.js';
import { matchedLogs, readOnlyLogs } from '../logIdentity.js';

const EX = 'Flat Chest Press Machine';
const at = (m, d, h = 9) => new Date(2026, m - 1, d, h).getTime();
/** One session: [kg, reps, asked, rpe] per set. */
const session = (m, d, sets) => sets.map(([w, reps, rk, rpe = 7.5], i) => ({
  ex: EX, w, kg: w, reps: String(reps), rpe, set: i + 1, sets: 1, ts: at(m, d) + i * 180000, session: at(m, d), date: `2026-${m}-${d}`,
  ...(rk ? { rk } : {}),
}));
const before = [
  session(12, 7, [[60, 10, 60], [60, 10, 60], [70, 7, 60], [70, 7, 70]]),
  session(12, 12, [[60, 9, 60], [60, 8, 60], [60, 9, 60]]),
  session(12, 18, [[70, 8, 70], [70, 8, 70], [70, 6, 70]]),
];
const mistake = session(12, 22, [[80, 6, 70], [70, 7, 70], [60, 7, 70]]);
const seed = (...sessions) => DB.set('logs', sessions.flat().sort((a, b) => b.ts - a.ts));
const next = (day = 25) => {
  const r = DP.getSmartRecommendation(EX, 80, null, at(12, day), 'normala', [], { sex: 'm', energyPhase: 'CUT' });
  return [r.kg, r.repsTarget];
};

beforeEach(() => {
  localStorage.clear();
  window._suppressFirebaseSync = true;
});

// One plan reads a lift's rows dozens of times. A new array each time made withoutFinishers work the
// whole history out again on every read (283 -> 405 ms a plan on a long log).
describe('worked out once per stored log', () => {
  it('the same array back while the log is the same, a new one after a new set', () => {
    seed(...before, mistake);
    const kept = withoutOneOffTop(matchedLogs(EX));
    expect(kept).toHaveLength(12);
    expect(withoutOneOffTop(matchedLogs(EX))).toBe(kept);
    expect(readOnlyLogs(EX, 60)).toBe(readOnlyLogs(EX, 60));
    expect(readOnlyLogs(EX, 5)).toHaveLength(5);
    seed(...before, mistake, session(12, 24, [[80, 8, 80], [80, 8, 80]])); // done again: it counts now
    expect(withoutOneOffTop(matchedLogs(EX))).toHaveLength(15);
    expect(readOnlyLogs(EX, 60)).toHaveLength(15);
  });
});

describe('a set above what was asked', () => {
  it('does not turn the next session into straight sets at its load', () => {
    seed(...before, mistake);
    expect(next()).toEqual([70, 8]);
    localStorage.setItem('_devFlags', JSON.stringify({ dp_one_off_top_v1: false }));
    expect(next()).toEqual([80, 7]);
  });

  it('still does not two sessions later', () => {
    seed(...before, mistake, session(12, 25, [[70, 8, 70], [70, 8, 70], [70, 8, 70]]));
    expect(next(29)[0]).toBeLessThan(80);
  });

  it('the same when the sets after it were rushed, hard or a drop set', () => {
    /** The sets 75 s apart and marked as rushed, or 30 s apart. */
    const quick = (sets, gapSec, mark) => session(12, 22, sets).map((l, i) => ({ ...l, ts: at(12, 22) + i * gapSec * 1000, ...(mark && i ? { sr: true } : {}) }));
    for (const sets of [[[70, 6, 70, 8.5], [60, 6, 70, 8.5]], [[70, 6, 70, 8.5], [70, 5, 70, 8.5]], [[70, 6, 70, 8.5]]]) {
      seed(...before, quick([[80, 6, 70], ...sets], 75, true));
      expect(next()).toEqual([70, 7]);
    }
    seed(...before, quick([[80, 6, 70], [70, 7, 70], [60, 7, 70]], 30, false));
    expect(next()).toEqual([70, 8]);
  });

  it('a climb to 80 still counts with a drop set or a pump set behind it', () => {
    const climb = session(12, 22, [[70, 8, 70], [70, 8, 70], [80, 6, 70], [64, 8, 70], [48, 8, 70]]);
    const dropped = climb.map((l, i) => (i > 2 ? { ...l, ts: climb[2].ts + (i - 2) * 30000 } : l));
    seed(...before, dropped);
    expect(next()[0]).toBe(80);
    seed(...before, session(12, 22, [[70, 8, 70], [70, 8, 70], [80, 6, 70], [35, 30, 70]]));
    expect(next()[0]).toBe(80);
  });

  it('counts once he lifts it again', () => {
    seed(...before, mistake, session(12, 25, [[80, 6, 70], [70, 7, 70], [70, 7, 70]]));
    expect(next(29)[0]).toBe(80);
  });

  it('counts at once when he holds it for a second set, or when it was asked', () => {
    seed(...before, session(12, 22, [[80, 6, 70], [80, 6, 80], [70, 7, 80]]));
    expect(next()[0]).toBe(80);
    seed(...before, session(12, 22, [[80, 6, 80], [70, 7, 80], [70, 7, 80]]));
    expect(next()[0]).toBe(80);
  });
});

describe('withoutOneOffTop', () => {
  const kept = (...sessions) => withoutOneOffTop(sessions.flat().sort((a, b) => b.ts - a.ts)).length;

  it('takes out only that set, and the full log keeps it', () => {
    expect(kept(...before, mistake)).toBe(12);
    seed(...before, mistake);
    expect(DP.getLogs(EX, 60, true).some((l) => l.w === 80)).toBe(true);
  });

  it('keeps a climb that ends on its top and a set that felt easy', () => {
    expect(kept(before[1], session(12, 22, [[60, 9, 60], [70, 8, 60], [80, 6, 60]]))).toBe(6);
    expect(kept(before[1], session(12, 22, [[80, 8, 70, 6.5], [70, 8, 70], [70, 8, 70]]))).toBe(6);
  });

  it('keeps the top set of someone who opens on it every time', () => {
    const top = (d) => session(12, d, [[80, 6, 70], [70, 8, 70], [70, 8, 70]]);
    expect(kept(top(15), top(18), top(22))).toBe(9);
  });

  it('keeps everything of his first session of the lift', () => {
    expect(kept(mistake)).toBe(3);
  });

  it('a set with no asked load on it is read the same way', () => {
    expect(kept(before[1], session(12, 22, [[80, 6], [60, 9], [60, 9]]))).toBe(5);
  });
});
