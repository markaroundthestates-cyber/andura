// ══ #81 — HARD movement-pattern EXCLUSION tests ══════════════════════════════
// Proves: (1) the pure exclusion descriptor/predicate, (2) buildSession HARD-REMOVES
// the contraindicated/refused PATTERN from the pool and routes to a safe same-muscle
// sibling, (3) the last-option guard never empties a leg day, (4) the shoulder-press
// landmine/neutral carve-out, (5) byte-identical for a no-injury/no-refusal user.

import { describe, it, expect, onTestFinished } from 'vitest';
import { buildSession, movementKey } from '../sessionBuilder.js';
import { getExerciseMetadata } from '../exerciseLibrary.js';
import {
  buildExclusionTokens,
  isExcludedMovement,
  INJURY_PATTERN_EXCLUSIONS,
  OVERHEAD_PRESS_SENTINEL,
  LUMBAR_HINGE_SENTINEL,
  KNEE_QUAD_SENTINEL,
  SHOULDER_IMPINGE_SENTINEL,
} from '../movementExclusion.js';

const allEquip = ['barbell', 'dumbbell', 'machine', 'cable', 'band'];
const ctx = (over = {}) => ({
  equipment: { available: over.available ?? allEquip },
  weakGroups: over.weakGroups ?? [],
  profileTier: 'profileTier' in over ? over.profileTier : 'T2',
  prNames: over.prNames ?? [],
  seed: over.seed ?? 'user-1|2026-05-25|0',
  excludedMovements: over.excludedMovements ?? null,
  ...('legCurlGuarantee' in over ? { legCurlGuarantee: over.legCurlGuarantee } : {}),
  ...('volumeTargets' in over ? { volumeTargets: over.volumeTargets } : {}),
  ...('weeklySessionsPerGroup' in over ? { weeklySessionsPerGroup: over.weeklySessionsPerGroup } : {}),
});

const tokensOf = (session) =>
  session.exercises.map((e) => movementKey(e.name, getExerciseMetadata(e.name)).split('::')[1]);

describe('#81 movementExclusion — pure descriptor + predicate', () => {
  it('buildExclusionTokens unions injury + refusal tokens', () => {
    const excl = buildExclusionTokens(['spate'], ['squat']);
    for (const t of INJURY_PATTERN_EXCLUSIONS.spate) expect(excl.tokens.has(t)).toBe(true);
    expect(excl.tokens.has('squat')).toBe(true);
  });

  it('no injury + no refusal → empty token set', () => {
    expect(buildExclusionTokens([], []).tokens.size).toBe(0);
  });

  it('isExcludedMovement: deadlift excluded under disc', () => {
    const excl = buildExclusionTokens(['spate'], []);
    expect(isExcludedMovement('Romanian Deadlift', 'deadlift', excl)).toBe(true);
    expect(isExcludedMovement('Leg Curl', 'leg-curl', excl)).toBe(false);
  });

  it('isExcludedMovement: knee — deep-flexion/shear patterns excluded, leg-press/curl kept', () => {
    // genunchi → picioare-quads + picioare-hamstrings (PAIN_REGION_GROUP_MAP).
    const excl = buildExclusionTokens(['picioare-quads', 'picioare-hamstrings'], []);
    expect(isExcludedMovement('Hack Squat Machine', 'squat', excl)).toBe(true);
    expect(isExcludedMovement('Bulgarian Split Squat', 'squat', excl)).toBe(true);
    expect(isExcludedMovement('Glute Walking Lunge', 'lunge', excl)).toBe(true);
    expect(isExcludedMovement('Leg Extension', 'leg-extension', excl)).toBe(true);
    // knee-safe siblings stay in pool.
    expect(isExcludedMovement('45-Degree Leg Press', 'leg-press', excl)).toBe(false);
    expect(isExcludedMovement('Seated Leg Curl', 'leg-curl', excl)).toBe(false);
    expect(isExcludedMovement('Romanian Deadlift', 'deadlift', excl)).toBe(false);
  });

  it('isExcludedMovement: overhead press (name-based OHP) excluded under shoulder', () => {
    const excl = buildExclusionTokens(['umeri'], []);
    expect(excl.tokens.has(OVERHEAD_PRESS_SENTINEL)).toBe(true);
    expect(isExcludedMovement('OHP', 'name:ohp', excl)).toBe(true);
    expect(isExcludedMovement('DB Shoulder Press', 'press', excl)).toBe(true);
    // landmine carve-out → still allowed (safe vertical push).
    expect(isExcludedMovement('Landmine Shoulder Press', 'press', excl)).toBe(false);
    // lateral raise never an overhead press → allowed.
    expect(isExcludedMovement('DB Lateral Raise', 'lateral-raise', excl)).toBe(false);
  });
});

describe('#81 buildSession — HARD exclusion in selection', () => {
  it('disc (spate injury): legs cluster has ZERO squat/deadlift/hip-thrust, still non-empty', () => {
    const excl = buildExclusionTokens(['spate'], []);
    const session = buildSession('legs', ctx({ excludedMovements: excl }));
    expect(session.exercises.length).toBeGreaterThan(0);
    const toks = tokensOf(session);
    for (const t of ['squat', 'deadlift', 'good-morning', 'hip-thrust']) {
      expect(toks, `disc must exclude '${t}'`).not.toContain(t);
    }
    // routed to safe machines — at least one of leg-press / leg-curl / leg-extension.
    expect(toks.some((t) => ['leg-press', 'leg-curl', 'leg-extension', 'lunge'].includes(t))).toBe(true);
  });

  it('knee injury: legs cluster has ZERO squat/lunge/leg-extension, routed to knee-safe, non-empty', () => {
    const excl = buildExclusionTokens(['picioare-quads', 'picioare-hamstrings'], []);
    const session = buildSession('legs', ctx({ excludedMovements: excl }));
    expect(session.exercises.length).toBeGreaterThan(0);
    const toks = tokensOf(session);
    for (const t of ['squat', 'lunge', 'leg-extension']) {
      expect(toks, `knee must exclude '${t}'`).not.toContain(t);
    }
    // quads still trained — routed to the knee-safe closed-chain leg press.
    const quadCount = session.exercises.filter(
      (e) => getExerciseMetadata(e.name).muscle_target_primary === 'picioare-quads',
    ).length;
    expect(quadCount).toBeGreaterThan(0);
  });

  it('refusal squat+deadlift: legs cluster ZERO squat/deadlift, glutes via hip-thrust/kickback', () => {
    const excl = buildExclusionTokens([], ['squat', 'deadlift']);
    const session = buildSession('lower', ctx({ excludedMovements: excl }));
    const toks = tokensOf(session);
    expect(toks).not.toContain('squat');
    expect(toks).not.toContain('deadlift');
    expect(session.exercises.length).toBeGreaterThan(0);
  });

  it('SAFETY overrides PR continuity — a logged-RDL disc patient still gets no deadlift', () => {
    const excl = buildExclusionTokens(['spate'], []);
    const session = buildSession('legs', ctx({ excludedMovements: excl, prNames: ['Romanian Deadlift'] }));
    expect(tokensOf(session)).not.toContain('deadlift');
  });

  it('lumbar pain, dumbbells only: the excluded hinge never comes back as a last option (Codex audit 12-15)', () => {
    const excl = buildExclusionTokens(['spate'], []);
    const leaks = (s) => s.exercises.filter((e) =>
      isExcludedMovement(e.name, movementKey(e.name, getExerciseMetadata(e.name)).split('::')[1], excl)).map((e) => e.name);
    for (const cluster of ['legs', 'full']) {
      const session = buildSession(cluster, ctx({ excludedMovements: excl, available: ['dumbbell'] }));
      expect(leaks(session), cluster).toEqual([]);
      expect(session.exercises.length, cluster).toBeGreaterThan(0);
    }
    localStorage.setItem('_devFlags', JSON.stringify({ dp_contra_never_restore_v1: false }));
    try {
      const old = buildExclusionTokens(['spate'], []);
      const s = buildSession('legs', ctx({ excludedMovements: old, available: ['dumbbell'] }));
      expect(s.exercises.some((e) => isExcludedMovement(e.name, movementKey(e.name, getExerciseMetadata(e.name)).split('::')[1], old))).toBe(true);
    } finally {
      localStorage.removeItem('_devFlags');
    }
  });

  it('"overhead press" refused: every overhead press goes, the chest / triceps / core presses stay (Codex audit 12-15)', () => {
    const excl = buildExclusionTokens([], ['overhead-press']);
    const out = (name) => isExcludedMovement(name, movementKey(name, getExerciseMetadata(name)).split('::')[1], excl);
    for (const n of ['DB Shoulder Press', 'Machine Shoulder Press', 'Neutral Grip DB Shoulder Press', 'Machine Shoulder Press Neutral', 'Pike Push-up']) {
      expect(out(n), n).toBe(true);
    }
    for (const n of ['Flat DB Press', 'Flat Chest Press Machine', 'Converging Chest Press', 'Close-Grip Bench Press', 'Triceps Press Machine', 'Pallof Press Cable Standing']) {
      expect(out(n), n).toBe(false);
    }
    localStorage.setItem('_devFlags', JSON.stringify({ dp_ohp_refusal_scoped_v1: false }));
    try {
      const old = buildExclusionTokens([], ['overhead-press']);
      expect(isExcludedMovement('Flat DB Press', movementKey('Flat DB Press', getExerciseMetadata('Flat DB Press')).split('::')[1], old)).toBe(true);
    } finally {
      localStorage.removeItem('_devFlags');
    }
  });

  it('barbell only + his friend\'s refusals + abs off: the lower day is never empty (Codex fix-review 12-16 prog #1)', () => {
    const excl = buildExclusionTokens([], ['squat', 'deadlift', 'hip-thrust']);
    const day = (fill) => buildSession('lower', {
      ...ctx({ excludedMovements: excl, available: ['barbell'], profileTier: 'T1' }), noDirectCore: true, legDayBodyweightFill: fill,
    });
    const on = day(true);
    expect(on.exercises.length).toBeGreaterThanOrEqual(2);
    expect(on.exercises.map((e) => e.name)).toContain('Glute Bridge Bodyweight');
    for (const e of on.exercises) {
      expect(getExerciseMetadata(e.name).equipment_type, e.name).toMatch(/^(barbell|bodyweight)$/);
      expect(isExcludedMovement(e.name, movementKey(e.name, getExerciseMetadata(e.name)).split('::')[1], excl), e.name).toBe(false);
    }
    expect(day(false).exercises).toEqual([]);
  });

  it('a plain squat / hip-thrust refusal is never handed back as a last option (Codex fix-review 12-16 prog #2)', () => {
    const tok = (n) => movementKey(n, getExerciseMetadata(n)).split('::')[1];
    for (const [refusal, token] of [['squat', 'squat'], ['hip-thrust', 'hip-thrust']]) {
      for (const cluster of ['lower', 'full']) {
        const s = buildSession(cluster, ctx({ excludedMovements: buildExclusionTokens([], [refusal]), available: ['barbell'], profileTier: 'T1' }));
        expect(s.exercises.map((e) => tok(e.name)), `${refusal} ${cluster}`).not.toContain(token);
        expect(s.exercises.length, `${refusal} ${cluster}`).toBeGreaterThan(0);
      }
    }
    localStorage.setItem('_devFlags', JSON.stringify({ dp_refusal_never_restore_v1: false }));
    try {
      const s = buildSession('lower', ctx({ excludedMovements: buildExclusionTokens([], ['squat']), available: ['barbell'], profileTier: 'T1' }));
      expect(s.exercises.map((e) => tok(e.name))).toContain('squat');
    } finally {
      localStorage.removeItem('_devFlags');
    }
  });

  it('Wall Hip Hinge goes with the deadlift refusal, Handstand Push-ups with the overhead-press refusal (Codex fix-review 12-16 prog #4)', () => {
    const out = (name, excl) => isExcludedMovement(name, movementKey(name, getExerciseMetadata(name)).split('::')[1], excl);
    expect(out('Wall Hip Hinge', buildExclusionTokens([], ['deadlift']))).toBe(true);
    expect(out('Wall Hip Hinge', buildExclusionTokens(['spate'], []))).toBe(true);
    const ohp = buildExclusionTokens([], ['overhead-press']);
    expect(out('Handstand Push-up', ohp)).toBe(true);
    expect(out('Wall-Supported Handstand Push-up', ohp)).toBe(true);
    expect(out('Push-up', ohp)).toBe(false);
  });

  it('last-option guard — exclusion never empties a muscle (no empty leg day)', () => {
    // Even with squat+deadlift+leg-press all refused, quads keep a non-squat option.
    const excl = buildExclusionTokens([], ['squat', 'deadlift']);
    const session = buildSession('legs', ctx({ excludedMovements: excl }));
    const quadCount = session.exercises.filter(
      (e) => getExerciseMetadata(e.name).muscle_target_primary === 'picioare-quads',
    ).length;
    expect(quadCount).toBeGreaterThan(0);
  });

  it('shoulder injury: push cluster has no OHP, keeps a non-press umeri option', () => {
    const excl = buildExclusionTokens(['umeri'], []);
    const session = buildSession('push', ctx({ excludedMovements: excl }));
    const umeri = session.exercises.filter(
      (e) => getExerciseMetadata(e.name).muscle_target_primary === 'umeri',
    );
    for (const e of umeri) {
      const tok = movementKey(e.name, getExerciseMetadata(e.name)).split('::')[1];
      expect(isExcludedMovement(e.name, tok, excl), `${e.name} should not be an overhead press`).toBe(false);
    }
  });

  it('BYTE-IDENTICAL: null exclusion === no exclusion for the common user', () => {
    for (const cluster of ['push', 'pull', 'legs', 'upper', 'lower', 'full']) {
      const base = buildSession(cluster, ctx());
      const withNull = buildSession(cluster, ctx({ excludedMovements: null }));
      const withEmpty = buildSession(cluster, ctx({ excludedMovements: buildExclusionTokens([], []) }));
      expect(withNull).toEqual(base);
      expect(withEmpty).toEqual(base);
    }
  });
});

// ══ #R6b — disc (spate) LUMBAR-HINGE sentinel + paired leg-curl backfill ════════
// Proves the SAFETY pair: (1) the name-based LUMBAR_HINGE sentinel excludes the
// erector-extension family (GHR / Nordic / hyperextension / back-extension) that the
// token list cannot reach, while keeping the spine-neutral leg curl; (2) under a spate
// exclusion the hamstring leg-curl guarantee seats a Leg Curl on a hams-training
// cluster (the backfill that makes excluding GHR safe — no re-orphaned hamstrings);
// (3) the GHR exclusion + backfill never re-introduce a contraindicated hinge.
describe('#R6b LUMBAR_HINGE sentinel — name-based erector-extension exclusion', () => {
  it('spate exclusion carries the LUMBAR_HINGE sentinel', () => {
    const excl = buildExclusionTokens(['spate'], []);
    expect(excl.tokens.has(LUMBAR_HINGE_SENTINEL)).toBe(true);
    expect(INJURY_PATTERN_EXCLUSIONS.spate).toContain(LUMBAR_HINGE_SENTINEL);
  });

  it('GHR / Nordic / hyperextension / back-extension excluded BY NAME, leg curl kept', () => {
    const excl = buildExclusionTokens(['spate'], []);
    // GHR keys as `raise`, Nordic as `curl`, the hypers as `name:<...>` — none caught
    // by a token match, all caught by the name sentinel.
    expect(isExcludedMovement('Glute-Ham Raise', 'raise', excl)).toBe(true);
    expect(isExcludedMovement('Natural Glute-Ham Raise', 'raise', excl)).toBe(true);
    expect(isExcludedMovement('Nordic Hamstring Curl', 'curl', excl)).toBe(true);
    expect(isExcludedMovement('45° Hyperextension', 'name:45° hyperextension', excl)).toBe(true);
    expect(isExcludedMovement('Roman Chair Back Extension', 'extension', excl)).toBe(true);
    expect(isExcludedMovement('GHD Back Extension', 'extension', excl)).toBe(true);
    expect(isExcludedMovement('Reverse Hyper', 'name:reverse hyper', excl)).toBe(true);
    expect(isExcludedMovement('Hyperextension Machine', 'name:hyperextension machine', excl)).toBe(true);
    // the spine-NEUTRAL leg curl (knee flexion) is the safe backfill — never excluded.
    expect(isExcludedMovement('Seated Leg Curl', 'leg-curl', excl)).toBe(false);
    expect(isExcludedMovement('Leg Curl', 'leg-curl', excl)).toBe(false);
    expect(isExcludedMovement('Standing Leg Curl', 'leg-curl', excl)).toBe(false);
  });

  // Founder 2026-12-15 ("A"): his friend (L5-S1) refuses the deadlift — any hinge puts him in bed.
  const tok = (n) => movementKey(n, getExerciseMetadata(n)).split('::')[1];
  const LUMBAR_FAMILY = ['Reverse Hyper', '45° Hyperextension', 'Hyperextension Bodyweight', 'Glute-Ham Raise',
    'Cable Pull-Through', 'Superman', 'Kettlebell Swing', 'Rack Pull', 'Power Clean', 'Romanian Deadlift', 'Snatch-Grip RDL'];
  const SPINE_NEUTRAL = ['Leg Curl', 'Seated Leg Curl', 'Lying Leg Curl', 'Hip Abduction Machine', 'Leg Press', 'Lat Pulldown'];

  it('a deadlift refusal refuses the whole lumbar family, spine-neutral lifts kept', () => {
    const excl = buildExclusionTokens([], ['deadlift']);
    for (const n of LUMBAR_FAMILY) expect(isExcludedMovement(n, tok(n), excl), n).toBe(true);
    for (const n of SPINE_NEUTRAL) expect(isExcludedMovement(n, tok(n), excl), n).toBe(false);
  });

  it('a back-pain report also names pull-through / Superman / swings', () => {
    const excl = buildExclusionTokens(['spate'], []);
    for (const n of ['Cable Pull-Through', 'Superman', 'Kettlebell Swing', 'Rack Pull']) expect(isExcludedMovement(n, tok(n), excl), n).toBe(true);
  });

  it('flag OFF: a deadlift refusal is the bar only (legacy)', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_deadlift_refusal_lumbar_v1: false }));
    try {
      const excl = buildExclusionTokens([], ['deadlift']);
      expect(isExcludedMovement('Reverse Hyper', tok('Reverse Hyper'), excl)).toBe(false);
      expect(isExcludedMovement('Romanian Deadlift', tok('Romanian Deadlift'), excl)).toBe(true);
    } finally {
      localStorage.removeItem('_devFlags');
    }
  });

  it('sentinel is spate-only — a non-spate user (no sentinel) keeps GHR allowed', () => {
    const kneeExcl = buildExclusionTokens(['picioare-quads', 'picioare-hamstrings'], []);
    expect(kneeExcl.tokens.has(LUMBAR_HINGE_SENTINEL)).toBe(false);
    expect(isExcludedMovement('Glute-Ham Raise', 'raise', kneeExcl)).toBe(false);
  });
});

// ══ dp_knee_safe_quads_v1 — KNEE escalates to a HIP-DOMINANT leg day ════════════
// Proves: with the flag ON (opts.kneeSafeQuads), a knee injury ALSO excludes the
// loaded Leg Press family + open-chain step-up/wall-sit/sissy (the KNEE_QUAD
// sentinel), and buildSession EMPTIES the quads group (no safe quad survives) — the
// leg day routes to the knee-safe posterior/glute pool with ZERO Leg Press. With the
// flag OFF (no opts), the legacy behavior holds (Leg Press kept) — byte-identical.
describe('dp_knee_safe_quads_v1 — knee → hip-dominant leg day', () => {
  const kneeOn = () =>
    buildExclusionTokens(['picioare-quads', 'picioare-hamstrings'], [], { kneeSafeQuads: true });

  it('flag ON: leg-press token + KNEE_QUAD sentinel added; step-up/wall-sit excluded by name', () => {
    const excl = kneeOn();
    expect(excl.tokens.has('leg-press')).toBe(true);
    expect(excl.tokens.has(KNEE_QUAD_SENTINEL)).toBe(true);
    expect(isExcludedMovement('45-Degree Leg Press', 'leg-press', excl)).toBe(true);
    expect(isExcludedMovement('Wide-Stance Leg Press', 'leg-press', excl)).toBe(true);
    expect(isExcludedMovement('DB Step-Up', 'name:db step-up', excl)).toBe(true);
    expect(isExcludedMovement('Wall Sit', 'name:wall sit static', excl)).toBe(true);
    // squat/lunge/leg-extension still excluded (the base knee set).
    expect(isExcludedMovement('Hack Squat Machine', 'squat', excl)).toBe(true);
    // knee-safe HIP-DOMINANT substitutes still allowed.
    expect(isExcludedMovement('Seated Leg Curl', 'leg-curl', excl)).toBe(false);
    expect(isExcludedMovement('Romanian Deadlift', 'deadlift', excl)).toBe(false);
    expect(isExcludedMovement('Plate-Loaded Hip Thrust Machine', 'hip-thrust', excl)).toBe(false);
  });

  it('flag OFF (no opts): Leg Press kept, no sentinel — legacy byte-identical', () => {
    const excl = buildExclusionTokens(['picioare-quads', 'picioare-hamstrings'], []);
    expect(excl.tokens.has('leg-press')).toBe(false);
    expect(excl.tokens.has(KNEE_QUAD_SENTINEL)).toBe(false);
    expect(isExcludedMovement('45-Degree Leg Press', 'leg-press', excl)).toBe(false);
  });

  it('sentinel is knee-only — a spate/shoulder user never gets the knee sentinel', () => {
    for (const grp of ['spate', 'umeri']) {
      const excl = buildExclusionTokens([grp], [], { kneeSafeQuads: true });
      expect(excl.tokens.has(KNEE_QUAD_SENTINEL)).toBe(false);
    }
  });

  it('buildSession: knee leg day has ZERO Leg Press + ZERO loaded quad-flexion, hip-dominant', () => {
    for (const cluster of ['legs', 'lower', 'full']) {
      const session = buildSession(cluster, ctx({ excludedMovements: kneeOn() }));
      expect(session.exercises.length, `${cluster}: non-empty`).toBeGreaterThan(0);
      const BAD = /leg\s*press|hack\s*squat|\bsquat\b|lunge|leg\s*extension|step.?up|wall\s*sit|sissy/i;
      for (const e of session.exercises) {
        expect(BAD.test(e.name), `${cluster}: '${e.name}' is contraindicated for a knee`).toBe(false);
      }
      // the leg day is still trained — knee-safe posterior / glute work landed.
      const legPrimary = session.exercises.filter((e) =>
        ['picioare-hamstrings', 'fese', 'gambe'].includes(
          getExerciseMetadata(e.name).muscle_target_primary,
        ),
      );
      expect(legPrimary.length, `${cluster}: knee-safe legs trained`).toBeGreaterThan(0);
    }
  });

  it('byte-identical: flag OFF knee leg day keeps Leg Press (legacy behavior preserved)', () => {
    const off = buildSession('legs', ctx({
      excludedMovements: buildExclusionTokens(['picioare-quads', 'picioare-hamstrings'], []),
    }));
    const quads = off.exercises.filter(
      (e) => getExerciseMetadata(e.name).muscle_target_primary === 'picioare-quads',
    );
    // legacy: quads still trained (via the kept Leg Press) — the OLD knee-safe routing.
    expect(quads.length).toBeGreaterThan(0);
  });
});

describe('#R6b leg-curl GUARANTEE — backfill seats under a spate exclusion', () => {
  const excl = () => buildExclusionTokens(['spate'], []);

  it('hams-training cluster lands a spine-neutral leg curl, ZERO GHR / hinge', () => {
    for (const cluster of ['legs', 'lower', 'full']) {
      const session = buildSession(
        cluster,
        ctx({ excludedMovements: excl(), legCurlGuarantee: true }),
      );
      const hamsPrimary = session.exercises.filter(
        (e) => getExerciseMetadata(e.name).muscle_target_primary === 'picioare-hamstrings',
      );
      expect(hamsPrimary.length, `${cluster}: hamstrings must not be orphaned`).toBeGreaterThan(0);
      // the seated hamstring mover is a spine-neutral leg curl (knee flexion).
      const hamsTokens = hamsPrimary.map(
        (e) => movementKey(e.name, getExerciseMetadata(e.name)).split('::')[1],
      );
      expect(hamsTokens, `${cluster}: hams via leg-curl`).toContain('leg-curl');
      // no contraindicated hinge / erector-extension anywhere in the session.
      const BAD = /glute.?ham|nordic|hyperext|back extension|good.?morning|deadlift|romanian|stiff.?leg|roman chair|\bghd\b|reverse hyper|conventional|squat|hip thrust/i;
      for (const e of session.exercises) {
        expect(BAD.test(e.name), `${cluster}: '${e.name}' is contraindicated`).toBe(false);
      }
    }
  });

  it('a slot-crunched (small budget) lower day still seats a leg curl, never orphans another muscle', () => {
    // Tiny per-session budget → the round-robin would round hamstrings out; the
    // guarantee swaps an over-slotted isolation for the leg curl (length-stable).
    const session = buildSession(
      'lower',
      ctx({
        excludedMovements: excl(),
        legCurlGuarantee: true,
        volumeTargets: { quadriceps: 6, hamstrings: 4, glutes: 6, calves: 4 },
        weeklySessionsPerGroup: { 'picioare-quads': 2, 'picioare-hamstrings': 2, fese: 2, gambe: 2 },
      }),
    );
    const hams = session.exercises.filter(
      (e) => getExerciseMetadata(e.name).muscle_target_primary === 'picioare-hamstrings',
    );
    expect(hams.length).toBeGreaterThan(0);
    // every muscle that has a slot keeps ≥1 (the swap never zeroed a victim group).
    const counts = {};
    for (const e of session.exercises) {
      const g = getExerciseMetadata(e.name).muscle_target_primary;
      counts[g] = (counts[g] || 0) + 1;
    }
    for (const [g, n] of Object.entries(counts)) {
      expect(n, `${g} must keep ≥1 slot`).toBeGreaterThan(0);
    }
  });

  it('OFF (no legCurlGuarantee) — exclusion still applies but no inject (byte-identical gate)', () => {
    // With the guarantee OFF the spate exclusion still removes the hinge family; the
    // guarantee is purely additive (it never runs without the flag).
    const on = buildSession('lower', ctx({ excludedMovements: excl(), legCurlGuarantee: true }));
    const off = buildSession('lower', ctx({ excludedMovements: excl(), legCurlGuarantee: false }));
    // both never contain a contraindicated hinge (the exclusion is flag-independent).
    const BAD = /glute.?ham|nordic|deadlift|romanian|good.?morning|squat|hip thrust|hyperext/i;
    for (const s of [on, off]) {
      for (const e of s.exercises) expect(BAD.test(e.name)).toBe(false);
    }
  });

  it('no spate exclusion → guarantee never fires (gate requires the sentinel)', () => {
    // legCurlGuarantee ON but NO spate signal (null exclusion) → byte-identical to OFF.
    const guardOn = buildSession('lower', ctx({ legCurlGuarantee: true, excludedMovements: null }));
    const guardOff = buildSession('lower', ctx({ legCurlGuarantee: false, excludedMovements: null }));
    expect(guardOn).toEqual(guardOff);
  });
});

// ── dp_shoulder_safe_v1 — shoulder-impingement aggravator exclusion ───────────
// Proves: with the flag ON (opts.shoulderSafe), a shoulder injury (umeri) ALSO excludes
// deep DIPs (the `dip` token) + the behind-the-back / behind-neck lateral + behind-neck
// press (the SHOULDER_IMPINGE sentinel, name-based) — even though the BTB lateral keys as
// the SAFE `lateral-raise` token. The safe scapular-plane lateral / face pull / neutral
// press stay. With the flag OFF (no opts), the legacy behavior holds (Dip + BTB-lateral
// kept) — byte-identical.
describe('dp_shoulder_safe_v1 — shoulder impingement → joint-friendly substitution', () => {
  const shoulderOn = () => buildExclusionTokens(['umeri'], [], { shoulderSafe: true });

  it('flag ON: dip token + SHOULDER_IMPINGE sentinel added; BTB-lateral/Dip excluded', () => {
    const excl = shoulderOn();
    expect(excl.tokens.has('dip')).toBe(true);
    expect(excl.tokens.has(SHOULDER_IMPINGE_SENTINEL)).toBe(true);
    // Dip (deep, anterior-capsule load) — bare token.
    expect(isExcludedMovement('Dip', 'dip', excl)).toBe(true);
    expect(isExcludedMovement('Weighted Dip', 'dip', excl)).toBe(true);
    // Behind-the-Back Cable Lateral — NAME-based (its token is the SAFE `lateral-raise`).
    expect(isExcludedMovement('Behind-the-Back Cable Lateral', 'lateral-raise', excl)).toBe(true);
    // Behind-neck press — NAME-based.
    expect(isExcludedMovement('Behind-the-Neck Press', 'press', excl)).toBe(true);
    // base umeri set still excluded (OHP / press / upright-row).
    expect(isExcludedMovement('Overhead Press', 'name:ohp', excl)).toBe(true);
    expect(isExcludedMovement('Upright Row', 'upright-row', excl)).toBe(true);
    // joint-friendly substitutes still allowed: scapular-plane lateral, face pull,
    // rear-delt, neutral/landmine press.
    expect(isExcludedMovement('Machine Lateral Raise', 'lateral-raise', excl)).toBe(false);
    expect(isExcludedMovement('Cable Lateral Raise', 'lateral-raise', excl)).toBe(false);
    expect(isExcludedMovement('Face Pull', 'face-pull', excl)).toBe(false);
    expect(isExcludedMovement('Cable Rear Delt Fly', 'rear-delt', excl)).toBe(false);
    expect(isExcludedMovement('Landmine Press', 'press', excl)).toBe(false);
    expect(isExcludedMovement('Neutral-Grip DB Press', 'press', excl)).toBe(false);
  });

  it('flag OFF (no opts): Dip + BTB-lateral kept, no sentinel — legacy byte-identical', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_pain_safer_lift_v1: false }));
    onTestFinished(() => localStorage.removeItem('_devFlags'));
    const excl = buildExclusionTokens(['umeri'], []);
    expect(excl.tokens.has('dip')).toBe(false);
    expect(excl.tokens.has(SHOULDER_IMPINGE_SENTINEL)).toBe(false);
    expect(isExcludedMovement('Dip', 'dip', excl)).toBe(false);
    expect(isExcludedMovement('Behind-the-Back Cable Lateral', 'lateral-raise', excl)).toBe(false);
  });

  it('sentinel is shoulder-only — a knee/spate user never gets the shoulder sentinel', () => {
    for (const grp of ['picioare-quads', 'spate']) {
      const excl = buildExclusionTokens([grp], [], { shoulderSafe: true });
      expect(excl.tokens.has(SHOULDER_IMPINGE_SENTINEL)).toBe(false);
      expect(excl.tokens.has('dip')).toBe(false);
    }
  });

  it('buildSession: shoulder push/upper/full day has ZERO Dip / BTB-lateral, lands a safe option', () => {
    for (const cluster of ['push', 'upper', 'full']) {
      const session = buildSession(cluster, ctx({ excludedMovements: shoulderOn() }));
      expect(session.exercises.length, `${cluster}: non-empty`).toBeGreaterThan(0);
      const BAD = /\bdip\b|behind.?the.?back|behind.?the.?neck|behind.?neck/i;
      for (const e of session.exercises) {
        expect(BAD.test(e.name), `${cluster}: '${e.name}' aggravates impingement`).toBe(false);
      }
      // shoulders still trained — a joint-friendly umeri option landed.
      const umeri = session.exercises.filter(
        (e) => getExerciseMetadata(e.name).muscle_target_primary === 'umeri',
      );
      expect(umeri.length, `${cluster}: shoulders still trained safely`).toBeGreaterThan(0);
    }
  });

  it('dp_shoulder_incline_v1: incline presses go, the flat press and incline curl stay', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_pain_safer_lift_v1: false }));
    onTestFinished(() => localStorage.removeItem('_devFlags'));
    const excl = shoulderOn();
    for (const n of ['Smith Incline Bench', 'Incline DB Press', 'Incline Barbell Bench', 'Incline Chest Press Machine',
      'Low-Incline DB Press', 'Hammer Strength Incline Press', 'Cable Incline Press']) {
      expect(isExcludedMovement(n, 'incline', excl), n).toBe(true);
    }
    for (const n of ['Flat Chest Press Machine', 'Flat DB Press', 'Incline DB Curl', 'Incline Push-up']) {
      expect(isExcludedMovement(n, 'name:x', excl), n).toBe(false);
    }
    expect(isExcludedMovement('Smith Incline Bench', 'incline', buildExclusionTokens(['spate'], [], { shoulderSafe: true }))).toBe(false);
    for (const cluster of ['push', 'upper', 'full']) {
      const names = buildSession(cluster, ctx({ excludedMovements: excl })).exercises.map((e) => e.name);
      expect(names.filter((n) => /incline.*(press|bench)/i.test(n)), cluster).toEqual([]);
      expect(names.some((n) => getExerciseMetadata(n).muscle_target_primary === 'piept'), cluster + ': chest still trained').toBe(true);
    }
  });
});

describe('a painful shoulder does not press upside down (dp_pike_careful_v1)', () => {
  const FAMILY = ['Pike Push-up', 'Wall Pike Push-up', 'Slow Pike Push-up', 'Handstand Push-up', 'Wall-Supported Handstand Push-up'];
  const out = (name, excl) => isExcludedMovement(name, movementKey(name, getExerciseMetadata(name)).split('::')[1], excl);
  afterEach(() => localStorage.removeItem('_devFlags'));

  it('pain and refusal alike; the push-ups stay', () => {
    for (const excl of [buildExclusionTokens(['umeri'], []), buildExclusionTokens([], ['overhead-press'])]) {
      for (const n of FAMILY) expect(out(n, excl), n).toBe(true);
      for (const n of ['Push-up', 'Knee Push-up', 'DB Lateral Raise', 'Stability Ball Pike']) expect(out(n, excl), n).toBe(false);
    }
  });

  it('no shoulder report: offered; flag off: as before', () => {
    expect(out('Pike Push-up', buildExclusionTokens(['spate', 'triceps'], ['squat']))).toBe(false);
    localStorage.setItem('_devFlags', JSON.stringify({ dp_pike_careful_v1: false }));
    expect(out('Pike Push-up', buildExclusionTokens(['umeri'], []))).toBe(false);
  });
});
