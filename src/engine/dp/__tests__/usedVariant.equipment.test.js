// dp_used_variant_equipment_v1 (2026-12-21, probe midweek1221) — the hinge swap brought in the
// lift he trains most without the equipment check. Real account: Romanian Deadlift in 3
// sessions of the last 60 days, DB Romanian Deadlift 0; equipmentProfile ['dumbbell'] →
// the plan showed barbell "Romanian Deadlift 4x100" instead of "DB Romanian Deadlift 4x40".
import { describe, it, expect, beforeEach } from 'vitest';
import { onUsedVariants, usedVariantEquipmentGate } from '../usedVariant.js';

const DAY = 86_400_000;
const T0 = new Date(2026, 11, 17, 7, 30).getTime();
const rows = (ex, sessions) => Array.from({ length: sessions }, (_, i) => ({
  ex, w: 100, reps: 8, ts: T0 - (i + 1) * 7 * DAY, date: new Date(T0 - (i + 1) * 7 * DAY).toISOString().slice(0, 10),
}));
const none = () => false; // no refusal / pain

describe('used-variant rename respects the equipment the composer allows', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('logs', JSON.stringify(rows('Romanian Deadlift', 3)));
  });

  it('dumbbell-only profile keeps DB Romanian Deadlift', () => {
    const gate = usedVariantEquipmentGate({ equipmentProfile: ['dumbbell'] });
    expect(onUsedVariants([{ name: 'DB Romanian Deadlift' }], none, gate)[0].name).toBe('DB Romanian Deadlift');
  });

  it('without the gate the barbell lift comes back (the bug)', () => {
    expect(onUsedVariants([{ name: 'DB Romanian Deadlift' }], none)[0].name).toBe('Romanian Deadlift');
  });

  it('a full gym still gets the hinge he trains', () => {
    const gate = usedVariantEquipmentGate({});
    expect(onUsedVariants([{ name: 'DB Romanian Deadlift' }], none, gate)[0].name).toBe('Romanian Deadlift');
  });

  it('a no-station day (bodyweight only) never gets a loaded hinge', () => {
    const gate = usedVariantEquipmentGate({ bodyweightOnly: true });
    expect(gate('Romanian Deadlift')).toBe(false);
    expect(gate('Hyperextension Bodyweight')).toBe(false);
  });
});
