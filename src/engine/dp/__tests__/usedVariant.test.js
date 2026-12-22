// dp_used_variant_v1 + dp_same_lift_variants_v1 (founder 2026-10-10: "eu le am M torture
// fly la aparat mereu"; "lat pulldown si wide grip lat pulldown... sunt una si aceeasi").
// Session counts are his real last 60 days: Pec Deck / Cable Fly 7, Cable Fly 1,
// Lat Pulldown 12, Wide-Grip Lat Pulldown 0.
import { describe, it, expect, beforeEach } from 'vitest';
import { onUsedVariants, usedVariantTwins } from '../usedVariant.js';
import { loggedRowMatcher } from '../logIdentity.js';
import { EXERCISE_METADATA } from '../../exerciseLibrary.js';
import { movementKey } from '../../sessionBuilder.js';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 9, 9);
const rows = (ex, sessions) => Array.from({ length: sessions }, (_, i) => ({
  ex, w: 50, reps: 8, ts: T0 - i * 4 * DAY, date: new Date(T0 - i * 4 * DAY).toISOString().slice(0, 10),
}));

describe('onUsedVariants — the plan names the twin he trains', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('logs', JSON.stringify([...rows('Pec Deck / Cable Fly', 7), ...rows('Cable Fly', 1), ...rows('Lat Pulldown', 12)]));
  });

  it('Cable Fly → Pec Deck / Cable Fly (his M Torture), Wide-Grip → Lat Pulldown', () => {
    const out = onUsedVariants([{ name: 'Cable Fly' }, { name: 'Wide-Grip Lat Pulldown' }, { name: 'Machine Shoulder Press' }]);
    expect(out.map((e) => e.name)).toEqual(['Pec Deck / Cable Fly', 'Lat Pulldown', 'Machine Shoulder Press']);
  });

  it('sessions trained with a friend do not make a habit (dp_known_lifts_v1)', () => {
    const own = [1, 9].map((d) => ({ ex: 'Wide-Grip Lat Pulldown', w: 50, reps: 9, ts: T0 - d * DAY }));
    const shared = [3, 6, 13, 16].map((d) => ({ ex: 'Lat Pulldown', w: 50, reps: 9, ts: T0 - d * DAY }));
    localStorage.setItem('logs', JSON.stringify([...own, ...shared]));
    const plan = [{ name: 'Wide-Grip Lat Pulldown' }];
    expect(onUsedVariants(plan)[0].name).toBe('Lat Pulldown');
    expect(onUsedVariants(plan, undefined, undefined, shared.map((r) => r.ts + 35 * 60000))[0].name).toBe('Wide-Grip Lat Pulldown');
  });

  it('never repeats a lift already in the session', () => {
    const out = onUsedVariants([{ name: 'Lat Pulldown' }, { name: 'Wide-Grip Lat Pulldown' }]);
    expect(out.map((e) => e.name)).toEqual(['Lat Pulldown', 'Wide-Grip Lat Pulldown']);
  });

  it('a twin trained once is not a habit — no rename', () => {
    localStorage.setItem('logs', JSON.stringify(rows('Pec Deck / Cable Fly', 1)));
    expect(onUsedVariants([{ name: 'Cable Fly' }])[0].name).toBe('Cable Fly');
  });

  it('a twin marked "Aparat lipsa" is never brought back (Codex audit 12-15)', () => {
    localStorage.setItem('wv2-equipment-missing-exercises', JSON.stringify(['Lat Pulldown']));
    expect(onUsedVariants([{ name: 'Wide-Grip Lat Pulldown' }])[0].name).toBe('Wide-Grip Lat Pulldown');
    localStorage.setItem('_devFlags', JSON.stringify({ dp_used_variant_missing_v1: false }));
    expect(onUsedVariants([{ name: 'Wide-Grip Lat Pulldown' }])[0].name).toBe('Lat Pulldown');
    localStorage.removeItem('_devFlags');
  });

  it('different movements never pair (Lat Pulldown ≁ Straight-Arm; Hip Thrust ≁ Smith Hip Thrust)', () => {
    expect(usedVariantTwins('Lat Pulldown')).not.toContain('Straight-Arm Lat Pulldown');
    expect(usedVariantTwins('Hip Thrust')).not.toContain('Smith Hip Thrust');
  });
});

describe('dp_same_lift_variants_v1 — one history for Lat Pulldown / Wide-Grip', () => {
  beforeEach(() => localStorage.clear());

  it('a Wide-Grip row reads as Lat Pulldown and back', () => {
    expect(loggedRowMatcher('Lat Pulldown')({ ex: 'Wide-Grip Lat Pulldown' })).toBe(true);
    expect(loggedRowMatcher('Wide-Grip Lat Pulldown')({ ex: 'Lat Pulldown' })).toBe(true);
    expect(loggedRowMatcher('Lat Pulldown')({ ex: 'Neutral-Grip Lat Pulldown' })).toBe(false);
  });

  it('flag OFF → two lifts', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_same_lift_variants_v1: false }));
    expect(loggedRowMatcher('Lat Pulldown')({ ex: 'Wide-Grip Lat Pulldown' })).toBe(false);
  });
});

describe('usedVariantTwins — the once-per-name normalization keeps every twin', () => {
  // The pre-2026-12-21 per-pair form (4 normalizations per pair), as the reference.
  const norm = (s) => String(s).toLowerCase().replace(/[/()]/g, ' ').replace(/\s+/g, ' ').trim();
  const literalTwin = (a, b) => {
    const [s, l] = norm(a).split(' ').length <= norm(b).split(' ').length ? [norm(a), norm(b)] : [norm(b), norm(a)];
    return s !== l && s.split(' ').length >= 2 && (l.includes(`${s} `) || l.includes(` ${s}`));
  };
  const isStation = (t) => t === 'cable' || t === 'machine';
  it('matches the per-pair reference for every CORE_AUTO lift', () => {
    const act = Object.entries(EXERCISE_METADATA).filter(([, m]) => m && m.status === 'CORE_AUTO');
    for (const [a, ma] of act) {
      const want = act.filter(([b, mb]) => a !== b && literalTwin(a, b) && ma.tier === mb.tier
        && movementKey(a, ma, true) === movementKey(b, mb, true)
        && (ma.equipment_type === mb.equipment_type || (isStation(ma.equipment_type) && isStation(mb.equipment_type))))
        .map(([b]) => b);
      expect(usedVariantTwins(a)).toEqual(want);
    }
  });
});
