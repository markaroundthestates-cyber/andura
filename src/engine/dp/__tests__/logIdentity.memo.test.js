// dp_read_memo_v1 (founder 2026-10-10: "verifica andura pe unde gandeste... cache, dar
// cu refresh ca sa nu arate date eronate"). The name resolution, the logged-names list
// and the temperament view are memoized — and must follow every change at once.
import { describe, it, expect, beforeEach } from 'vitest';
import { canonicalLoggedName, loggedExerciseNames, matchedLogs, loggedRowMatcher } from '../logIdentity.js';
import { temperamentBias } from '../temperament.js';

const gym = (equivalents) => localStorage.setItem('dp-gyms', JSON.stringify({
  activeId: 'g', gyms: { g: { id: 'g', name: 'MyGym Domnesti', stacks: {}, equivalents } },
}));

describe('read memo follows every change', () => {
  beforeEach(() => localStorage.clear());

  it('a new gym equivalence is seen at once', () => {
    gym({});
    expect(canonicalLoggedName('Converging Chest Press')).toBe('Converging Chest Press');
    gym({ 'Converging Chest Press': 'Flat Chest Press Machine' });
    expect(canonicalLoggedName('Converging Chest Press')).toBe('Flat Chest Press Machine');
  });

  it('a newly logged lift joins the names and its rows at once', () => {
    localStorage.setItem('logs', JSON.stringify([{ ex: 'Lat Pulldown', w: 52, reps: 8, ts: 2 }]));
    expect(loggedExerciseNames()).toEqual(['Lat Pulldown']);
    localStorage.setItem('logs', JSON.stringify([{ ex: 'Chest-Supported Row', w: 50, reps: 8, ts: 3 }, { ex: 'Lat Pulldown', w: 52, reps: 8, ts: 2 }]));
    expect(loggedExerciseNames()).toEqual(['Chest-Supported Row', 'Lat Pulldown']);
    expect(matchedLogs('Chest-Supported Row')?.length).toBe(1);
  });

  it('a callers copy of the names cannot change the memo', () => {
    localStorage.setItem('logs', JSON.stringify([{ ex: 'Lat Pulldown', w: 52, reps: 8, ts: 2 }]));
    loggedExerciseNames()?.push('junk');
    expect(loggedExerciseNames()).toEqual(['Lat Pulldown']);
  });

  it('a learned temperament update is read at once', () => {
    localStorage.setItem('dp-temperament', JSON.stringify({ 'Cable Row': { bias: 1, n: 20, v: 2 } }));
    expect(temperamentBias('Cable Row')).toBe(1);
    localStorage.setItem('dp-temperament', JSON.stringify({ 'Cable Row': { bias: -0.5, n: 21, v: 2 } }));
    expect(temperamentBias('Cable Row')).toBe(-0.5);
  });

  it('nothing stored locally → null, the caller reads through DB as before', () => {
    expect(loggedExerciseNames()).toBeNull();
    expect(matchedLogs('Lat Pulldown')).toBeNull();
  });
});

describe('matchedLogs reads each lift from a per-name index (perf 2026-12-19)', () => {
  beforeEach(() => localStorage.clear());
  // Interleaved lifts, an alias pair (Chest Fly → Cable Fly), zero / missing loads, equal ts.
  const log = [];
  for (let i = 0; i < 40; i++) {
    log.push({ ex: 'Lat Pulldown', w: 50 + (i % 3) * 5, reps: 8, ts: 1000 - i });
    log.push({ ex: i % 2 ? 'Chest Fly' : 'Cable Fly', w: i % 7 ? 20 : 0, reps: 12, ts: 1000 - i });
    log.push({ ex: 'Converging Chest Press', w: 60, reps: 8, ts: 1000 - (i % 5) });
    log.push({ ex: 'Flat Chest Press Machine', reps: 8, w: i % 9 ? 70 : undefined, ts: 900 - i });
  }
  const scan = (ex) => log.filter((l) => loggedRowMatcher(ex)(l) && Number.isFinite(l.w) && Number(l.w) > 0)
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));

  it('answers exactly as the full scan, aliases and equal timestamps included', () => {
    localStorage.setItem('logs', JSON.stringify(log));
    for (const ex of ['Lat Pulldown', 'Cable Fly', 'Chest Fly', 'Converging Chest Press', 'Flat Chest Press Machine', 'Leg Press']) {
      expect(matchedLogs(ex)).toEqual(scan(ex));
    }
  });

  it('a new gym equivalence joins the other name\'s rows at once', () => {
    localStorage.setItem('logs', JSON.stringify(log));
    gym({});
    const before = matchedLogs('Flat Chest Press Machine')?.length;
    gym({ 'Converging Chest Press': 'Flat Chest Press Machine' });
    expect(matchedLogs('Flat Chest Press Machine')).toEqual(scan('Flat Chest Press Machine'));
    expect(matchedLogs('Flat Chest Press Machine')?.length).toBeGreaterThan(before ?? 0);
  });
});
