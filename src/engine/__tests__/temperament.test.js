// ══ BUILD #3/F — temperament: sandbagger vs grinder tests (F4 spec §F) ═══════
// (1) Pure inference: a sandbagger (greu while holding reserve) → bias > 0; a
//     grinder (usor while reps collapse near the demonstrated max) → bias < 0; a
//     consistent rater → ~0; a thin history → null (neutral); the band is clamped.
// (2) Persistence round-trip (synced dp-temperament, global + per-exercise keys).
// (3) Consumer: with the flag ON, a learned sandbagger bias raises the RIR for a
//     greu set (so e1RM climbs); flag OFF → the legacy 3/1/0 map (byte-identical).

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  temperamentBiasFromLogs,
  structuralRir,
  saveTemperament,
  saveTemperaments,
  temperamentBias,
  TEMPERAMENT_KEY,
  GLOBAL_KEY,
  BIAS_CLAMP,
  MIN_SETS,
} from '../dp/temperament.js';
import { DP } from '../dp.js';
import { canonicalLoggedName } from '../dp/logIdentity.js';
import { DB } from '../../db.js';
import * as flags from '../../util/featureFlags.js';

// The 3-bucket reverse-map horizon the engine stores (workoutStore RATING_TO_RPE).
const RPE = { usor: 6.5, potrivit: 7.5, greu: 8.5 };

describe('structuralRir — true reserve from reps + load', () => {
  it('reps well over target + load below demonstrated → clear reserve', () => {
    // hit 12 reps when 8 asked, at 80% of demonstrated → reserve from BOTH signals.
    const r = structuralRir({ w: 80, reps: 12, repTarget: 8, demoKg: 100 });
    expect(r).toBeGreaterThan(1);
  });
  it('reps short at the demonstrated max → near failure (≈0 reserve)', () => {
    const r = structuralRir({ w: 100, reps: 5, repTarget: 8, demoKg: 100 });
    expect(r).toBe(0);
  });
  it('returns null for unusable reps', () => {
    expect(structuralRir({ w: 80, reps: 0, repTarget: 8, demoKg: 100 })).toBeNull();
  });
});

describe('temperamentBiasFromLogs — pure inference', () => {
  // A SANDBAGGER rates greu (assumed RIR 0) while structurally holding reserve.
  const sandbagger = Array.from({ length: MIN_SETS }, () => ({
    w: 80, reps: 12, rpe: RPE.greu, repTarget: 8, demoKg: 100,
  }));
  // A GRINDER rates usor (assumed RIR 3) while structurally near failure.
  const grinder = Array.from({ length: MIN_SETS }, () => ({
    w: 100, reps: 6, rpe: RPE.usor, repTarget: 8, demoKg: 100,
  }));
  // A CONSISTENT rater: potrivit (assumed RIR 1) with ~1 RIR of true reserve.
  const consistent = Array.from({ length: MIN_SETS }, () => ({
    w: 92, reps: 9, rpe: RPE.potrivit, repTarget: 8, demoKg: 100,
  }));

  it('a sandbagger gets a positive bias (don\'t stall the climb)', () => {
    const t = temperamentBiasFromLogs(sandbagger);
    expect(t).not.toBeNull();
    expect(t.bias).toBeGreaterThan(0.3);
  });
  it('a grinder gets a negative bias (don\'t over-climb)', () => {
    const t = temperamentBiasFromLogs(grinder);
    expect(t).not.toBeNull();
    expect(t.bias).toBeLessThan(0);
  });
  it('a consistent rater stays near neutral', () => {
    const t = temperamentBiasFromLogs(consistent);
    expect(t).not.toBeNull();
    expect(Math.abs(t.bias)).toBeLessThan(0.5);
  });
  it('a thin history stays neutral (null)', () => {
    expect(temperamentBiasFromLogs(sandbagger.slice(0, MIN_SETS - 1))).toBeNull();
  });
  it('the bias is clamped to the sane band', () => {
    // An extreme sandbagger can never exceed BIAS_CLAMP.
    const extreme = Array.from({ length: 40 }, () => ({
      w: 50, reps: 20, rpe: RPE.greu, repTarget: 8, demoKg: 100,
    }));
    const t = temperamentBiasFromLogs(extreme);
    expect(t.bias).toBeLessThanOrEqual(BIAS_CLAMP);
  });
});

describe('persistence — synced dp-temperament', () => {
  beforeEach(() => localStorage.clear());
  it('round-trips a per-exercise and the global bias', () => {
    saveTemperament('Barbell Bench Press', { bias: 1.0, n: 10 });
    saveTemperament(GLOBAL_KEY, { bias: 0.5, n: 30 });
    expect(temperamentBias('Barbell Bench Press')).toBe(1.0);
    // an exercise WITHOUT its own entry falls back to the global bias.
    expect(temperamentBias('Some Other Lift')).toBe(0.5);
    expect(/** @type {any} */ (DB.get(TEMPERAMENT_KEY))[GLOBAL_KEY].n).toBe(30);
  });
  it('returns 0 when no trusted bias exists (neutral)', () => {
    expect(temperamentBias('Unknown Lift')).toBe(0);
  });
  it('an under-MIN_SETS per-exercise entry is not trusted (falls to 0 / global)', () => {
    saveTemperament('Thin Lift', { bias: 1.2, n: MIN_SETS - 1 });
    expect(temperamentBias('Thin Lift')).toBe(0);
  });
});

describe('DP._rirFromRpe — temperament consumer', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('FLAG OFF (default) — the legacy 3/1/0 map (byte-identical)', () => {
    // dp_temperament_v1 flipped default-ON (Wave 2026-06-14); pin it OFF to assert
    // the legacy 3/1/0 map (no learned bias) explicitly.
    localStorage.setItem('_devFlags', JSON.stringify({ dp_temperament_v1: false }));
    saveTemperament('Barbell Bench Press', { bias: 1.5, n: 10 }); // present but flag off
    expect(DP._rirFromRpe(RPE.greu, 'Barbell Bench Press')).toBe(0);
    expect(DP._rirFromRpe(RPE.potrivit, 'Barbell Bench Press')).toBe(1);
    expect(DP._rirFromRpe(RPE.usor, 'Barbell Bench Press')).toBe(3);
  });

  it('FLAG ON + a sandbagger bias — lifts a greu set off RIR 0 (the climb resumes)', () => {
    vi.spyOn(flags, 'isEnabled').mockImplementation((id) => id === 'dp_temperament_v1');
    saveTemperament('Barbell Bench Press', { bias: 1.5, n: 10 });
    // greu base RIR 0 + 1.5 bias → 1.5 (the engine no longer treats it as failure).
    expect(DP._rirFromRpe(RPE.greu, 'Barbell Bench Press')).toBe(1.5);
  });

  it('FLAG ON + a grinder bias — never drops RIR below 0', () => {
    vi.spyOn(flags, 'isEnabled').mockImplementation((id) => id === 'dp_temperament_v1');
    saveTemperament('Barbell Bench Press', { bias: -1.5, n: 10 });
    // greu base 0 + (-1.5) clamped at 0 (reserve is never negative).
    expect(DP._rirFromRpe(RPE.greu, 'Barbell Bench Press')).toBe(0);
    // usor base 3 + (-1.5) → 1.5 (discounted, don't over-climb).
    expect(DP._rirFromRpe(RPE.usor, 'Barbell Bench Press')).toBe(1.5);
  });

  it('FLAG ON but no ex supplied — the legacy map (byte-identical)', () => {
    vi.spyOn(flags, 'isEnabled').mockImplementation((id) => id === 'dp_temperament_v1');
    saveTemperament(GLOBAL_KEY, { bias: 1.5, n: 30 });
    expect(DP._rirFromRpe(RPE.greu)).toBe(0); // no ex → no bias lookup
  });
});

// Galaxy A13 Save (2026-12-19): DP.learnTemperament saved each lift on its own — 37
// dp-temperament writes per Save. It now saves them together; the stored JSON must be
// exactly the per-lift result, prior entries (read by e1RMForSet mid-loop) included.
describe('DP.learnTemperament — one write, same state as per lift', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  // The per-lift body it replaces (dp.js before the batch), saving inside the loop.
  function perLift(isInCut = false) {
    const logs = DB.get('logs') || [];
    if (!Array.isArray(logs) || logs.length === 0) return;
    const byEx = {};
    for (const l of logs) {
      const ex = typeof l.ex === 'string' && l.ex ? canonicalLoggedName(l.ex) : null;
      if (!ex) continue;
      if (!DP._e1rmEligible(ex)) continue;
      if (!(Number(l.w) > 0)) continue;
      (byEx[ex] ??= []).push(l);
    }
    const globalObs = [];
    for (const ex of Object.keys(byEx)) {
      const [rMin = 8, repMax] = DP.getPhaseAwareRepRange(ex, isInCut);
      const demoKg = DP._demonstratedWorkingW_e1rm(ex, rMin) || DP._demonstratedWorkingW(ex, rMin);
      const sets = byEx[ex]
        .slice()
        .sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0))
        .map((l) => ({ w: Number(l.w), reps: l.reps, rpe: Number(l.rpe) || 7, repTarget: rMin, repMax, rk: l.rk, demoKg, ts: Number(l.ts) || 0 }));
      const perEx = temperamentBiasFromLogs(sets);
      if (perEx) saveTemperament(ex, perEx);
      for (const s of sets) globalObs.push(s);
    }
    if (globalObs.length) {
      const g = temperamentBiasFromLogs(flags.isEnabled('dp_rating_evidence_v1') ? globalObs.sort((a, b) => a.ts - b.ts) : globalObs);
      if (g) saveTemperament(GLOBAL_KEY, g);
    }
  }

  function logs(seed) {
    let x = seed;
    const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
    const lifts = [['Barbell Back Squat (High Bar)', 80], ['Lat Pulldown', 55], ['Leg Press', 140], ['Cable Fly', 20], ['Barbell Bench Press', 70], ['Bodyweight Squat', 0]];
    const t0 = Date.UTC(2026, 9, 1);
    const out = [];
    for (let s = 0; s < 14; s++) {
      const ts = t0 + s * 3 * 86400000;
      for (const [ex, base] of lifts) {
        if (rnd() < 0.3) continue;
        const n = 1 + Math.floor(rnd() * 4);
        for (let i = 0; i < n; i++) {
          const w = base > 0 ? base + (Math.floor(rnd() * 5) - 2) * 2.5 : 0;
          const rpe = [6.5, 7.5, 8.5, undefined][Math.floor(rnd() * 4)];
          out.push({ ex, w, kg: w, reps: String(5 + Math.floor(rnd() * 9)), ...(rpe ? { rpe } : {}), ts: ts + i * 60000, session: ts });
        }
      }
    }
    return out.reverse(); // newest-first, as stored
  }

  const prior = {
    'Lat Pulldown': { bias: 1.2, n: 20 },
    'Cable Fly': { bias: -0.9, n: 9 },
    'Retired Lift': { bias: 0.4, n: 7 },
    [GLOBAL_KEY]: { bias: -0.6, n: 40 },
  };

  it.each([[1, 'default'], [7, 'default'], [42, 'default'], [1234, 'temperament only'], [99, 'temperament only']])('seed %i, flags %s: batch == per lift', (seed, flagSet) => {
    if (flagSet !== 'default') vi.spyOn(flags, 'isEnabled').mockImplementation((id) => id === 'dp_temperament_v1');
    localStorage.setItem('logs', JSON.stringify(logs(seed)));
    for (const prev of [null, prior]) {
      const reset = () => (prev ? localStorage.setItem(TEMPERAMENT_KEY, JSON.stringify(prev)) : localStorage.removeItem(TEMPERAMENT_KEY));
      reset();
      perLift();
      const sequential = localStorage.getItem(TEMPERAMENT_KEY);
      reset();
      const setSpy = vi.spyOn(Storage.prototype, 'setItem');
      DP.learnTemperament(false);
      const writes = setSpy.mock.calls.filter(([k]) => k === TEMPERAMENT_KEY).length;
      setSpy.mockRestore();
      expect(localStorage.getItem(TEMPERAMENT_KEY)).toBe(sequential);
      expect(writes).toBe(1);
      expect(Object.keys(JSON.parse(sequential)).length).toBeGreaterThan(2);
    }
  });

  it('nothing learned (thin history) → no write', () => {
    localStorage.setItem('logs', JSON.stringify([{ ex: 'Lat Pulldown', w: 50, reps: '10', rpe: 7.5, ts: 1 }]));
    const setSpy = vi.spyOn(Storage.prototype, 'setItem');
    DP.learnTemperament(false);
    expect(saveTemperaments([['', { bias: 1, n: 9 }], ['X', { bias: Number.NaN, n: 9 }]])).toEqual({ ok: true });
    expect(setSpy.mock.calls.filter(([k]) => k === TEMPERAMENT_KEY)).toHaveLength(0);
  });
});
