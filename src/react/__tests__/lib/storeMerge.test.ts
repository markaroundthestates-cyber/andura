// ══ storeMerge — no-clobber / dedupe / max / LWW unit tests (08.050/051) ════
// Proves the ANDURA never-delete invariant at the merge primitive level: no
// local entry is ever dropped, remote-only entries are always added, scalars
// never regress (streak), profile/goals are last-write-wins by timestamp.

import { describe, it, expect } from 'vitest';
import {
  mergeArrayUnion,
  mergeMaxScalar,
  mergeMaxIsoDate,
  mergeStreakPair,
  mergeLastWriteWins,
  mergeObjectUnion,
  mergeDailyFields,
} from '../../lib/storeMerge';
import type { DailyFieldsEntry } from '../../lib/storeMerge';

describe('mergeArrayUnion — id-keyed union, no entry dropped', () => {
  it('keeps both sides, dedup by ts', () => {
    const local = [{ ts: 2, ex: 'Bench' }];
    const remote = [{ ts: 1, ex: 'Squat' }, { ts: 2, ex: 'SHOULD-NOT-WIN' }];
    const merged = mergeArrayUnion(local, remote);
    expect(merged.map((e) => e.ts).sort()).toEqual([1, 2]);
    // Local wins the ts=2 collision (it is what the user touched on this device).
    expect(merged.find((e) => e.ts === 2)?.ex).toBe('Bench');
    // Remote-only ts=1 pulled down.
    expect(merged.find((e) => e.ts === 1)?.ex).toBe('Squat');
  });

  it('dedup by date (weightLog shape)', () => {
    const local = [{ date: '2026-05-25', kg: 80 }];
    const remote = [{ date: '2026-05-20', kg: 81 }, { date: '2026-05-25', kg: 99 }];
    const merged = mergeArrayUnion(local, remote);
    expect(merged).toHaveLength(2);
    expect(merged.find((e) => e.date === '2026-05-25')?.kg).toBe(80); // local wins
    expect(merged.find((e) => e.date === '2026-05-20')?.kg).toBe(81); // remote added
  });

  it('dedup by dateISO (nutrition shape)', () => {
    const local = [{ dateISO: '2026-05-25', kcal: 2000 }];
    const remote = [{ dateISO: '2026-05-25', kcal: 9999 }, { dateISO: '2026-05-24', kcal: 1800 }];
    const merged = mergeArrayUnion(local, remote);
    expect(merged.find((e) => e.dateISO === '2026-05-25')?.kcal).toBe(2000);
    expect(merged.find((e) => e.dateISO === '2026-05-24')?.kcal).toBe(1800);
  });

  it('local-only entries never dropped when remote empty', () => {
    const local = [{ ts: 1 }, { ts: 2 }];
    expect(mergeArrayUnion(local, [])).toEqual(local);
    expect(mergeArrayUnion(local, null)).toEqual(local);
    expect(mergeArrayUnion(local, undefined)).toEqual(local);
  });

  it('remote-only entries fully restored on a fresh device (empty local)', () => {
    const remote = [{ ts: 1 }, { ts: 2 }, { ts: 3 }];
    expect(mergeArrayUnion([], remote)).toEqual(remote);
    expect(mergeArrayUnion(null, remote)).toEqual(remote);
  });

  it('collapses internal local duplicates defensively', () => {
    const local = [{ ts: 1 }, { ts: 1 }];
    expect(mergeArrayUnion(local, [])).toHaveLength(1);
  });

  it('id-less primitive entries dedupe by value signature', () => {
    expect(mergeArrayUnion(['a', 'b'], ['b', 'c'])).toEqual(['a', 'b', 'c']);
  });

  it('explicit date key dedupes weightLog regardless of differing ts', () => {
    // Same day on two devices (different write ts) must collapse to one local entry,
    // while a remote-only day is still pulled down.
    const local = [{ date: '2026-05-25', kg: 80, ts: 9999 }];
    const remote = [{ date: '2026-05-25', kg: 99, ts: 1 }, { date: '2026-05-20', kg: 81, ts: 1 }];
    const merged = mergeArrayUnion(local, remote, 'date');
    expect(merged).toHaveLength(2);
    expect(merged.find((e) => e.date === '2026-05-25')?.kg).toBe(80); // local wins
    expect(merged.find((e) => e.date === '2026-05-20')?.kg).toBe(81); // remote added
  });

  it('explicit ts key keeps two same-day sessions distinct', () => {
    const local = [{ ts: 100, date: '2026-05-25' }];
    const remote = [{ ts: 200, date: '2026-05-25' }];
    expect(mergeArrayUnion(local, remote, 'ts')).toHaveLength(2);
  });
});

describe('mergeMaxScalar — streak never regresses', () => {
  it('takes the larger value', () => {
    expect(mergeMaxScalar(3, 7)).toBe(7);
    expect(mergeMaxScalar(9, 2)).toBe(9);
  });
  it('ignores non-finite operands', () => {
    expect(mergeMaxScalar(5, undefined)).toBe(5);
    expect(mergeMaxScalar(null, 4)).toBe(4);
    expect(mergeMaxScalar(NaN as unknown as number, 6)).toBe(6);
  });
  it('both absent → 0', () => {
    expect(mergeMaxScalar(null, undefined)).toBe(0);
  });
});

describe('mergeObjectUnion — keyed map union, no key dropped', () => {
  it('keeps every key from both sides', () => {
    const local = { '2026-05-25': 'rested' };
    const remote = { '2026-05-24': 'tired' };
    expect(mergeObjectUnion(local, remote, 100, 200)).toEqual({
      '2026-05-25': 'rested',
      '2026-05-24': 'tired',
    });
  });
  it('remote-only key always pulled down', () => {
    expect(mergeObjectUnion({}, { '2026-05-24': 'normal' }, 100, 50)).toEqual({ '2026-05-24': 'normal' });
  });
  it('local-only key never dropped when remote empty', () => {
    expect(mergeObjectUnion({ '2026-05-25': 'tired' }, {}, 100, 200)).toEqual({ '2026-05-25': 'tired' });
    expect(mergeObjectUnion({ '2026-05-25': 'tired' }, null, 0, 999)).toEqual({ '2026-05-25': 'tired' });
  });
  it('collision: newer remote wins that key', () => {
    const out = mergeObjectUnion({ '2026-05-25': 'rested' }, { '2026-05-25': 'tired' }, 100, 200);
    expect(out['2026-05-25']).toBe('tired');
  });
  it('collision: local wins when remote older or undated (never clobber)', () => {
    expect(mergeObjectUnion({ d: 'rested' }, { d: 'tired' }, 300, 100).d).toBe('rested');
    expect(mergeObjectUnion({ d: 'rested' }, { d: 'tired' }, null, null).d).toBe('rested');
  });
  it('null/undefined sides → empty map', () => {
    expect(mergeObjectUnion(null, undefined, 0, 0)).toEqual({});
  });
});

describe('mergeMaxIsoDate — newest day-key wins', () => {
  it('picks the lexicographically later ISO date', () => {
    expect(mergeMaxIsoDate('2026-05-20', '2026-05-25')).toBe('2026-05-25');
    expect(mergeMaxIsoDate('2026-05-25', '2026-05-20')).toBe('2026-05-25');
  });
  it('handles one side null', () => {
    expect(mergeMaxIsoDate(null, '2026-05-20')).toBe('2026-05-20');
    expect(mergeMaxIsoDate('2026-05-20', null)).toBe('2026-05-20');
    expect(mergeMaxIsoDate(null, null)).toBeNull();
  });
});

describe('mergeStreakPair — coupled count+date (no inflated streak)', () => {
  it('newer date wins WHOLESALE — an old high count does NOT graft onto a newer date', () => {
    // The regression: independent max(count)+max(date) would yield {10,'2026-06-16'}.
    const r = mergeStreakPair(
      { streak: 10, date: '2026-06-01' },
      { streak: 3, date: '2026-06-16' },
    );
    expect(r).toEqual({ streak: 3, date: '2026-06-16' });
  });
  it('symmetric — local is the newer side', () => {
    const r = mergeStreakPair(
      { streak: 3, date: '2026-06-16' },
      { streak: 10, date: '2026-06-01' },
    );
    expect(r).toEqual({ streak: 3, date: '2026-06-16' });
  });
  it('same calendar day → take the larger count (same-day cross-device race)', () => {
    const r = mergeStreakPair(
      { streak: 4, date: '2026-06-16' },
      { streak: 7, date: '2026-06-16' },
    );
    expect(r).toEqual({ streak: 7, date: '2026-06-16' });
  });
  it('only one side dated → the dated side carries the only earnable streak', () => {
    expect(mergeStreakPair({ streak: 9, date: null }, { streak: 2, date: '2026-06-16' }))
      .toEqual({ streak: 2, date: '2026-06-16' });
    expect(mergeStreakPair({ streak: 5, date: '2026-06-10' }, { streak: 8, date: null }))
      .toEqual({ streak: 5, date: '2026-06-10' });
  });
  it('both undated → degenerate legacy state keeps the higher count, null date', () => {
    expect(mergeStreakPair({ streak: 4, date: null }, { streak: 6, date: undefined }))
      .toEqual({ streak: 6, date: null });
  });
});

describe('mergeLastWriteWins — profile/goals by updatedAt', () => {
  it('newer remote wins', () => {
    expect(mergeLastWriteWins({ w: 80 }, { w: 82 }, 100, 200)).toEqual({ w: 82 });
  });
  it('local wins on tie (never clobber with equally-old remote)', () => {
    expect(mergeLastWriteWins({ w: 80 }, { w: 82 }, 200, 200)).toEqual({ w: 80 });
  });
  it('local wins when remote is older', () => {
    expect(mergeLastWriteWins({ w: 80 }, { w: 82 }, 300, 100)).toEqual({ w: 80 });
  });
  it('undefined remote → keep local', () => {
    expect(mergeLastWriteWins({ w: 80 }, undefined, 0, 999)).toEqual({ w: 80 });
  });
  it('missing timestamps treated as 0 (oldest) → local survives', () => {
    expect(mergeLastWriteWins({ w: 80 }, { w: 82 }, null, null)).toEqual({ w: 80 });
  });
});

describe('mergeDailyFields — kcal and protein of one day merge value by value (Codex fix-review 12-16 sync #4)', () => {
  it('the same values under two entry stamps end identical on both devices (else they re-send the day forever)', () => {
    const at = { dateISO: '2026-12-07', kcal: 2509, kcalTs: 100, protein: 84, proteinTs: 200 };
    const a = [{ ...at, ts: 100 }];
    const b = [{ ...at, ts: 200 }];
    expect(mergeDailyFields(a, b)).toEqual(mergeDailyFields(b, a));
  });

  const T0 = Date.parse('2026-12-14T08:00:00Z');
  const day = '2026-12-14';

  it("the phone's later kcal survives the PC's later protein-only edit", () => {
    const phone = [{ dateISO: day, kcal: 2000, protein: 150, ts: T0 + 60_000, kcalTs: T0 + 60_000, proteinTs: T0 }];
    const pc = [{ dateISO: day, kcal: 1500, protein: 180, ts: T0 + 120_000, kcalTs: T0, proteinTs: T0 + 120_000 }];
    const [e] = mergeDailyFields(phone, pc);
    expect(e).toMatchObject({ kcal: 2000, kcalTs: T0 + 60_000, protein: 180, proteinTs: T0 + 120_000, ts: T0 + 120_000 });
    // Same answer on the PC side: both devices converge.
    expect(mergeDailyFields(pc, phone)[0]).toMatchObject({ kcal: 2000, protein: 180 });
  });

  it('an automatic kcal written later beats an older manual kcal, and keeps the manual protein', () => {
    const local = [{ dateISO: day, kcal: 2310, protein: 160, ts: T0 + 3_600_000, kcalTs: T0 + 3_600_000, proteinTs: T0 + 600_000 }];
    const remote = [{ dateISO: day, kcal: 1900, protein: 120, ts: T0 + 1_800_000, kcalTs: T0 + 1_800_000, proteinTs: 0 }];
    expect(mergeDailyFields(local, remote)[0]).toMatchObject({ kcal: 2310, protein: 160 });
    const unloggedProtein: DailyFieldsEntry[] = [{ dateISO: day, kcal: 1900, protein: null, ts: T0 + 1_800_000, kcalTs: T0 + 1_800_000, proteinTs: 0 }];
    expect(mergeDailyFields(unloggedProtein, local)[0]).toMatchObject({ kcal: 2310, protein: 160 });
  });

  it('a stamped value beats an unstamped one only when newer (legacy entry = its ts)', () => {
    const legacy = [{ dateISO: day, kcal: 1500, protein: 150, ts: T0 }];
    const stamped = [{ dateISO: day, kcal: 2000, protein: 150, ts: T0 + 60_000, kcalTs: T0 + 60_000, proteinTs: T0 }];
    expect(mergeDailyFields(legacy, stamped)[0]).toMatchObject({ kcal: 2000, protein: 150 });
  });

  it('entries without per-value stamps merge whole, as before (newer entry wins)', () => {
    const local = [{ dateISO: day, kcal: 1500, protein: 150, ts: T0 }];
    const remote = [{ dateISO: day, kcal: 1800, protein: 120, ts: T0 + 1 }];
    expect(mergeDailyFields(local, remote)[0]).toBe(remote[0]);
    expect(mergeDailyFields(remote, local)[0]).toBe(remote[0]);
  });
});
