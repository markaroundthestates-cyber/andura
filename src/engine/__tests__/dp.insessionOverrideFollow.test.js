// ══ dp_insession_override_follow_v1 (founder 2026-12-14, "vreau doar sa ne asiguram ca e
// ok andura") — his and Dan's real sets of 12-14, where the shown load was changed:
// the next set follows what they did at the load they chose. OFF documents the bug.
import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';

const P = 7.5; // potrivit
const U = 6.5; // usor
const NOW = Date.UTC(2026, 11, 14, 7, 0, 0);
const MATRIX = [4.5, 9, 14, 18, 23, 27, 32, 36, 41, 45, 50, 54, 59, 64, 68, 73, 77, 82, 86, 91];
const RACK = [8, 9, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30];
const flags = (o) => localStorage.setItem('_devFlags', JSON.stringify(o));
const adjust = (ex, rpe, rec, logged) => DP.checkInSessionAdjust(ex, [rpe], [logged.reps], {
  recKg: rec.kg, recReps: rec.reps, loggedKg: logged.kg, wasManualOverride: true, setIdx: 1, nowMs: NOW,
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('dp-gyms', JSON.stringify({ activeId: 'g', gyms: { g: { id: 'g', name: 'MyGym Domnesti', stacks: { matrix_cable: MATRIX, dumbbell: RACK } } } }));
});

describe('a load he chose himself — the next set follows him', () => {
  it('Dan, Hammer Curl: 18x6 shown, 16x10 potrivit → next 16x10 (was 16x6)', () => {
    expect(adjust('Hammer Curl', P, { kg: 18, reps: 6 }, { kg: 16, reps: 10 })).toMatchObject({ adjust: true, dir: 'down', newKg: 16, newReps: 10 });
    flags({ dp_insession_override_follow_v1: false });
    expect(adjust('Hammer Curl', P, { kg: 18, reps: 6 }, { kg: 16, reps: 10 }).newReps).toBeUndefined();
  });

  it('Dan, Straight-Arm Lat Pulldown: 27x13 shown, 32x17 usor → next 36 (was held at 27)', () => {
    const r = adjust('Straight-Arm Lat Pulldown', U, { kg: 27, reps: 13 }, { kg: 32, reps: 17 });
    expect(r).toMatchObject({ adjust: true, dir: 'up', newKg: 36 });
    expect(r.msg).toMatch(/usor|easy/i);
    flags({ dp_insession_override_follow_v1: false });
    expect(adjust('Straight-Arm Lat Pulldown', U, { kg: 27, reps: 13 }, { kg: 32, reps: 17 })).toMatchObject({ holdKg: 27 });
  });

  it('Daniel, Chest-Supported Row: 80x8 potrivit against the 70x8 working set → 80, not "easy"', () => {
    const r = adjust('Chest-Supported Row', P, { kg: 70, reps: 8 }, { kg: 80, reps: 8 });
    expect(r).toMatchObject({ adjust: true, dir: 'up', newKg: 80 });
    expect(r.msg).not.toMatch(/usor|easy/i);
  });

  it('a heavier load for fewer reps keeps his reps (dp_override_up_reps_v1, audit R5-066)', () => {
    const on = adjust('Cable Curl', P, { kg: 18, reps: 11 }, { kg: 23, reps: 10 });
    expect(on).toMatchObject({ adjust: true, dir: 'up', newKg: 23, newReps: 10 });
    // Easy: one rung past his load, for no more reps than he did.
    expect(adjust('Cable Curl', U, { kg: 18, reps: 11 }, { kg: 23, reps: 10 })).toMatchObject({ newKg: 27, newReps: 10 });
    // More reps than asked, easy: the next rung opens on the target.
    expect(adjust('Cable Curl', U, { kg: 27, reps: 13 }, { kg: 32, reps: 17 }).newReps).toBeUndefined();
    flags({ dp_override_up_reps_v1: false });
    expect(adjust('Cable Curl', P, { kg: 18, reps: 11 }, { kg: 23, reps: 10 })).toMatchObject({ newKg: 23 });
    expect(adjust('Cable Curl', P, { kg: 18, reps: 11 }, { kg: 23, reps: 10 }).newReps).toBeUndefined();
  });

  it('the lightest load done as shown is not a lighter choice (dp_override_bottom_rung_v1, audit R5-063)', () => {
    // 8 kg is the lightest dumbbell here.
    expect(adjust('Hammer Curl', P, { kg: 8, reps: 12 }, { kg: 8, reps: 8 })).toMatchObject({ adjust: true, newReps: 8, holdKg: 8 });
    expect(adjust('Hammer Curl', U, { kg: 8, reps: 12 }, { kg: 8, reps: 13 })).toMatchObject({ adjust: true, dir: 'up', newReps: 13 });
    flags({ dp_override_bottom_rung_v1: false });
    expect(adjust('Hammer Curl', P, { kg: 8, reps: 12 }, { kg: 8, reps: 8 })).toEqual({ adjust: false });
  });

  it('Dan, Incline DB Curl: 12x10 shown, 14x8 potrivit → stays on 14, and is not called easy', () => {
    const r = adjust('Incline DB Curl', P, { kg: 12, reps: 10 }, { kg: 14, reps: 8 });
    if (r.adjust) expect(r.msg).not.toMatch(/usor|easy/i);
    expect(r.newKg === undefined || r.newKg === 14).toBe(true);
  });
});
