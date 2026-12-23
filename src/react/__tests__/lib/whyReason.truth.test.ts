// The "why?" line against what the engine REALLY prescribed. The status alone is not
// enough: CONSOLIDATE is the everyday "same weight, one more rep", INCREASE often raises
// only the reps, TECHNIQUE / STAGNANT keep the weight.

import { beforeEach, describe, expect, it } from 'vitest';
import { DP } from '../../../engine/dp.js';
import { DB } from '../../../db.js';
import { whyForExercise } from '../../lib/whyReason';
import { _getBundle } from '../../../i18n/index.js';

const EX = 'Cable Row';
const DAY = 86_400_000;

function logSessions(rows: Array<{ w: number; reps: number; rpe: number }>): void {
  const now = Date.now();
  DB.set('logs', rows
    .map((r, i) => {
      const ts = now - (rows.length - i) * 3 * DAY;
      return { ex: EX, ...r, set: 1, ts, date: new Date(ts).toISOString().slice(0, 10) };
    })
    .reverse());
}
function why(opts: { readiness?: number } = {}): { key: string | null; ro: string; kg: number; last: number } {
  const rec = DP.getSmartRecommendation(EX, opts.readiness ?? 80, null) as {
    kg: number; status: string; progressionNote?: string;
  };
  const key = whyForExercise({
    engineName: EX, name: EX, targetKg: rec.kg,
    recReason: { status: rec.status, ...(rec.progressionNote ? { note: rec.progressionNote } : {}) },
  });
  const leaf = (key ?? '').split('.').slice(1);
  const ro = leaf.reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], (_getBundle('ro') as Record<string, unknown>).why);
  return { key, ro: String(ro), kg: rec.kg, last: DP.getState(EX).lastW };
}

beforeEach(() => localStorage.clear());

describe('why line = what the plan did', () => {
  it('a normal "potrivit" set (same weight, +1 rep) is not explained as poor recovery', () => {
    logSessions([{ w: 60, reps: 9, rpe: 7.5 }, { w: 60, reps: 9, rpe: 7.5 }]);
    const r = why();
    expect(r.kg).toBe(r.last);
    expect(r.ro).not.toMatch(/refacut/);
    expect(r.ro).toMatch(/repetari/);
  });

  it('low readiness that held a climb still says so', () => {
    logSessions([{ w: 60, reps: 12, rpe: 6.5 }, { w: 60, reps: 12, rpe: 6.5 }]);
    expect(why({ readiness: 45 }).ro).toMatch(/refacut/);
  });

  it('a catch-up does not claim the user found it easy (it also fires after "potrivit")', () => {
    for (const loc of ['ro', 'en'] as const) {
      const w = (_getBundle(loc) as { why: Record<string, Record<string, string>> }).why;
      for (const group of ['reason', 'reasonMetric']) {
        expect(w[group]!.catchUp).not.toMatch(/usor|eas(y|ily)/i);
      }
    }
  });

  it('an easy set below the rep ceiling raises the reps, not the weight', () => {
    logSessions([{ w: 60, reps: 8, rpe: 8 }, { w: 60, reps: 9, rpe: 6.5 }]);
    const r = why();
    if (r.kg === r.last) expect(r.ro).not.toMatch(/urc putin greutatea/);
    else expect(r.kg).toBeGreaterThan(r.last);
  });

  it('never says it lowers / raises the weight when the weight did not move that way', () => {
    const seen = new Set<string>();
    for (const rpe of [6.5, 7.5, 8.5, 10]) {
      for (const reps of [4, 8, 10, 12, 15]) {
        for (const n of [1, 2, 4, 6]) {
          for (const readiness of [45, 80]) {
            localStorage.clear();
            logSessions(Array.from({ length: n }, () => ({ w: 60, reps, rpe })));
            const r = why({ readiness });
            const where = `rpe ${rpe} reps ${reps} n ${n} rdy ${readiness}: ${r.last} -> ${r.kg} | ${r.key} | ${r.ro}`;
            seen.add(String(r.key));
            if (/urc (putin greutatea|catre)/.test(r.ro)) expect(r.kg, where).toBeGreaterThan(r.last);
            if (/[Cc]obor putin/.test(r.ro)) expect(r.kg, where).toBeLessThan(r.last);
            if (/aceeasi greutate/.test(r.ro)) expect(r.kg, where).toBe(r.last);
            expect(r.ro, where).not.toMatch(/definire|adaug o serie/);
          }
        }
      }
    }
    expect(seen.size).toBeGreaterThan(3);
  });
});

describe('a climb back to a load he already lifted', () => {
  const SQUAT = 'Barbell Back Squat (High Bar)';
  // One session three days ago.
  const after = (sets: Array<[w: number, reps: number, rpe: number]>) => {
    const ts = Date.now() - 3 * DAY;
    DB.set('logs', sets.map(([w, reps, rpe], i) => ({
      ex: SQUAT, w, kg: w, reps: String(reps), rpe, set: i + 1, ts: ts + i * 180_000, session: ts, date: new Date(ts).toISOString().slice(0, 10),
    })).reverse());
    const rec = DP.getSmartRecommendation(SQUAT, 80, null) as { kg: number; repsTarget: number; status: string; progressionNote: string };
    return { rec, key: whyForExercise({ engineName: SQUAT, name: SQUAT, targetKg: rec.kg, recReason: { status: rec.status, note: rec.progressionNote } }) };
  };

  it('80x6 hard, the reps asked: stays on 80 for one more rep', () => {
    const { rec, key } = after([[60, 8, 6.5], [80, 6, 8.5], [60, 10, 7.5], [60, 12, 7.5], [60, 8, 7.5]]);
    expect(rec).toMatchObject({ kg: 80, repsTarget: 7, status: 'CONSOLIDATE' });
    expect(key).toBe('why.reason.fillReps');
  });

  it('70 failed at 5 reps, then easy sets at 60: back to 70, not "it was easy"', () => {
    const { rec, key } = after([[70, 5, 9], [60, 10, 6.5], [60, 12, 6.5], [60, 12, 6.5]]);
    expect(rec).toMatchObject({ kg: 70, repsTarget: 6, status: 'CATCH UP' });
    expect(rec.progressionNote).toBe('Revenim la 70 kg, greutate pe care ai mai ridicat-o.');
    expect(key).toBe('why.reason.backTo');
    for (const loc of ['ro', 'en'] as const) {
      expect((_getBundle(loc) as { why: { reason: Record<string, string> } }).why.reason.backTo).toMatch(/\w/);
    }
  });

  it('a load he has never lifted keeps the reserve line', () => {
    const { rec, key } = after([[60, 8, 6.5], [60, 10, 6.5], [60, 12, 6.5], [60, 12, 6.5]]);
    expect(rec.kg).toBeGreaterThan(60);
    expect(rec.status).toBe('CATCH UP');
    expect(rec.progressionNote).not.toMatch(/Revenim/);
    expect(key).toBe('why.reason.catchUp');
  });
});

describe('why line on an adapted day', () => {
  const ex = { engineName: EX, name: EX, targetKg: 65, recReason: { status: 'INCREASE' } };
  it('names the deload / pain / your own pick instead of "I raise the weight"', () => {
    expect(whyForExercise(ex, { load: 'deload' })).toBe('why.load.deload');
    expect(whyForExercise(ex, { load: 'pain' })).toBe('why.load.pain');
    expect(whyForExercise(ex, { load: 'easier' })).toBe('why.load.easier');
    expect(whyForExercise(ex, { load: 'harder' })).toBe('why.load.harder');
  });
  it('a comeback after a break is explained as a comeback', () => {
    expect(whyForExercise({ ...ex, recReason: { status: 'RETURN DELOAD' } })).toBe('why.reason.returnDeload');
  });
});
