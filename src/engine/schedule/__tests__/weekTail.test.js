// dp_week_tail_spacing_v1 (founder 2026-11-21: "dacă mâine am pull, luni Andura pune push,
// marți pune pull iar... aici e o problemă de recuperare"). The week's day order starts
// from what last week's final days really trained, not from the assumption that the week
// wraps onto itself. His real sessions: Friday 11-20 push, Sunday 11-22 pull.
import { describe, it, expect, beforeEach } from 'vitest';
import { detectWeekTail } from '../scheduleAdapter/carryoverBalance.js';
import { spacedForLayout, clusterForDay } from '../scheduleAdapter/frequencySplit.js';

const week = (days) => [0, 1, 2, 3, 4, 5, 6].map((i) => days.includes(i));
const at = (d, h) => new Date(2026, 10, d, h, 0).getTime();
const rows = (d, h, names) => names.map((ex, i) => ({ ex, ts: at(d, h) + i * 300_000, w: 40, reps: 10 }));
const FRI_PUSH = rows(20, 19, ['Flat Chest Press Machine', 'Incline DB Press', 'Machine Shoulder Press', 'DB Lateral Raise', 'Cable Triceps Kickback Rope']);
const SUN_PULL = rows(22, 10, ['Cable Row', 'Lat Pulldown', 'Incline DB Curl', 'DB Hammer Curl Standing', 'Straight-Arm Lat Pulldown', 'Reverse Pec Deck']);
const MON_TUE_THU_FRI = week([0, 1, 3, 4]);

beforeEach(() => localStorage.removeItem('_devFlags'));

describe('detectWeekTail', () => {
  it('his Friday push + Sunday pull, read on Monday 11-23 → pull 1 day before, push 3', () => {
    expect(detectWeekTail({ recoveryLogs: [...FRI_PUSH, ...SUN_PULL], nowMs: at(23, 8) })).toEqual([
      { cluster: 'pull', daysBefore: 1 },
      { cluster: 'push', daysBefore: 3 },
    ]);
  });

  it('a pull day carrying the rear-delt isolation reads pull, not upper', () => {
    expect(detectWeekTail({ recoveryLogs: SUN_PULL, nowMs: at(23, 8) })[0].cluster).toBe('pull');
  });

  it('this week\'s own sessions are not the tail (only the 7 days before Monday)', () => {
    expect(detectWeekTail({ recoveryLogs: rows(23, 9, ['Lat Pulldown']), nowMs: at(24, 8) })).toEqual([]);
  });

  it('the week under way when it shipped (11-16) keeps its order: no tail', () => {
    expect(detectWeekTail({ recoveryLogs: rows(15, 10, ['Lat Pulldown', 'Cable Row']), nowMs: at(22, 8) })).toEqual([]);
  });
});

describe('the week order from the real tail', () => {
  it('Sunday pull → 4 days: push / pull / legs / upper — the forced 48 h for the back taken once, not twice', () => {
    const tail = detectWeekTail({ recoveryLogs: [...FRI_PUSH, ...SUN_PULL], nowMs: at(23, 8) });
    // push/pull/upper/lower would put the back on Tuesday AND Thursday, 48 h each.
    expect(spacedForLayout(['push', 'pull', 'upper', 'lower'], [0, 1, 3, 4], tail)).toEqual(['push', 'pull', 'lower', 'upper']);
  });

  it('Sunday push → 4 days: Monday is not push again 24 h later', () => {
    const tail = detectWeekTail({ recoveryLogs: rows(22, 10, ['Flat Chest Press Machine', 'Machine Shoulder Press', 'Cable Triceps Kickback Rope']), nowMs: at(23, 8) });
    expect(tail).toEqual([{ cluster: 'push', daysBefore: 1 }]);
    expect(clusterForDay(MON_TUE_THU_FRI, 0, 'upper', false, [], tail)).not.toBe('push');
    expect(clusterForDay(MON_TUE_THU_FRI, 0, 'upper', false, [], [])).toBe('push');
  });

  it('flag off → the tail is ignored', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_week_tail_spacing_v1: false }));
    expect(clusterForDay(MON_TUE_THU_FRI, 0, 'upper', false, [], [{ cluster: 'push', daysBefore: 1 }])).toBe('push');
  });
});
