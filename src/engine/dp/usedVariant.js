// ══ USED VARIANT — the plan names the variant he actually trains (2026-10-10) ══
// Founder: "vezi cu chest fly alea ca eu le am M torture fly la aparat mereu", then on
// the pulldowns "sunt una si aceeasi". The selector rotates through library twins —
// Cable Fly / Pec Deck / Cable Fly, Lat Pulldown / its grip variants, Leg Curl /
// Seated Leg Curl — so a plan could name a variant he never does and cold-start it
// (Wide-Grip Lat Pulldown 52x6 next to his 12 sessions of Lat Pulldown).
//
// A planned lift becomes its TWIN when: one name literally spells the other, both are
// the same movement (sessionBuilder's deep movement key), same tier, same kind of
// equipment (or both stations: cable / machine), and he trained the twin in >= 2
// sessions in the last 60 days of his log while the planned name has fewer. Pure
// rename: history is never folded (his real cable flies stay cable flies).

import { DB } from '../../db.js';
import { EXERCISE_METADATA } from '../exerciseLibrary.js';
import { movementKey, equipmentAllowsLift } from '../sessionBuilder.js';
import { availableEquipmentFor } from '../schedule/scheduleAdapter/availableEquipment.js';
import { getMissingEquipment } from '../schedule/scheduleAdapter/missingEquipmentStorage.js';
import { isEquipmentMissingExercise } from '../schedule/scheduleAdapter/equipmentMemoryStorage.js';
import { isHeldForPain } from './painMemory.js';
import { isEnabled } from '../../util/featureFlags.js';

const WINDOW_DAYS = 60;
const MIN_SESSIONS = 2;
const SESSION_MAX_MS = 5 * 3600000;

const norm = (s) => String(s).toLowerCase().replace(/[/()]/g, ' ').replace(/\s+/g, ' ').trim();
const isStation = (t) => t === 'cable' || t === 'machine';

/** A name normalized once, with its word count. @param {string} n */
const normed = (n) => { const s = norm(n); return { s, w: s.split(' ').length }; };

/** One name is a literal multi-word phrase of the other. @param {{s: string, w: number}} a @param {{s: string, w: number}} b */
function literalTwin(a, b) {
  const [s, l] = a.w <= b.w ? [a, b] : [b, a];
  return s.s !== l.s && s.w >= 2 && (l.s.includes(`${s.s} `) || l.s.includes(` ${s.s}`));
}

/** @type {Map<string, string[]>|null} */
let _twins = null;

/** Active twins of a lift (computed once over the library). @param {string} name @returns {string[]} */
export function usedVariantTwins(name) {
  if (!_twins) {
    _twins = new Map();
    const act = Object.entries(EXERCISE_METADATA).filter(([, m]) => m && m.status === 'CORE_AUTO');
    // Each name normalized once: per pair it was 4 normalizations (a ~20k-pair regex
    // pass, the slowest part of a cold compose on the A13).
    const nn = new Map(act.map(([n]) => [n, normed(n)]));
    for (const [a, ma] of act) {
      for (const [b, mb] of act) {
        if (a === b || !literalTwin(/** @type {{s: string, w: number}} */ (nn.get(a)), /** @type {{s: string, w: number}} */ (nn.get(b)))) continue;
        if (ma.tier !== mb.tier || movementKey(a, ma, true) !== movementKey(b, mb, true)) continue;
        if (ma.equipment_type !== mb.equipment_type && !(isStation(ma.equipment_type) && isStation(mb.equipment_type))) continue;
        (_twins.get(a) ?? _twins.set(a, []).get(a))?.push(b);
      }
    }
  }
  return _twins.get(name) ?? [];
}

const COMPOUND_TIER = 1;

/**
 * dp_used_compound_v1 (founder 2026-12-20: "eu fac rdl si ea recomanda glute ham raise") —
 * the heavy hamstring slot alternates between hinges; one he never does gives way to the
 * one he trains most. Same muscle, same tier, same demand, and never a movement he refused
 * or that hurts. @param {string} name @param {Map<string, number>} used
 * @param {(name: string, token: string) => boolean} excluded @returns {string[]}
 */
function trainedHinges(name, used, excluded) {
  const m = EXERCISE_METADATA[name];
  if (!m || m.tier !== COMPOUND_TIER || m.muscle_target_primary !== 'picioare-hamstrings' || used.get(name)) return [];
  return [...used.keys()].filter((n) => {
    const c = EXERCISE_METADATA[n];
    return c && n !== name && c.status === 'CORE_AUTO' && c.tier === m.tier && c.muscle_target_primary === m.muscle_target_primary
      && c.force_demand === m.force_demand && !excluded(n, movementKey(n, c).split('::')[1] ?? '');
  });
}

/**
 * dp_used_variant_equipment_v1 — the composer's equipment gate for this user (same profile /
 * missing picker / no-station day getDailyWorkout hands buildSession).
 * @param {any} user userState.user @returns {(name: string) => boolean}
 */
export function usedVariantEquipmentGate(user) {
  const equipment = availableEquipmentFor(user, getMissingEquipment());
  // Only a home without a bar asks what he has logged.
  const logged = equipment.noBar ? new Set((/** @type {any[]} */ (DB.get('logs') ?? [])).map((/** @type {any} */ l) => l?.ex)) : null;
  return (name) => equipmentAllowsLift(name, equipment, logged?.has(name) === true);
}

/**
 * Distinct session days per logged name in the window.
 * @param {number[]} [sharedEnds] when his sessions with a friend ended: their sets do not count
 * @returns {Map<string, number>}
 */
export function recentSessionsByName(sharedEnds = []) {
  const logs = /** @type {Array<{ex?: string, ts?: number, date?: string}>|null} */ (DB.getShared ? DB.getShared('logs') : DB.get('logs'));
  /** @type {Map<string, Set<string>>} */
  const days = new Map();
  if (!Array.isArray(logs) || !logs.length) return new Map();
  let newest = 0;
  for (const l of logs) if (Number(l && l.ts) > newest) newest = Number(l.ts);
  const since = newest - WINDOW_DAYS * 86400000;
  for (const l of logs) {
    if (!l || typeof l.ex !== 'string' || !(Number(l.ts) >= since)) continue;
    if (sharedEnds.some((end) => Number(l.ts) <= end && end - Number(l.ts) < SESSION_MAX_MS)) continue;
    const day = typeof l.date === 'string' ? l.date : String(Math.floor(Number(l.ts) / 86400000));
    (days.get(l.ex) ?? days.set(l.ex, new Set()).get(l.ex))?.add(day);
  }
  return new Map([...days].map(([k, v]) => [k, v.size]));
}

/**
 * Rename each planned lift to the twin he actually trains (rules above). A rename that
 * would repeat a name already in the session is skipped. No twin used → same entry.
 * @template {{name: string}} T @param {ReadonlyArray<T>} exercises
 * @param {(name: string, token: string) => boolean} [excluded] refused / painful movements
 * @param {(name: string) => boolean} [allowed] dp_used_variant_equipment_v1 — the composer's
 *   equipment gate: a twin or hinge he cannot load here is never the rename (DB-only profile
 *   got the barbell Romanian Deadlift 4x100 back over DB Romanian Deadlift 4x40)
 * @param {number[]} [sharedEnds] see recentSessionsByName
 * @returns {ReadonlyArray<T>}
 */
export function onUsedVariants(exercises, excluded, allowed, sharedEnds) {
  if (!Array.isArray(exercises) || !exercises.length) return exercises;
  const used = recentSessionsByName(sharedEnds);
  if (!used.size) return exercises;
  const names = new Set(exercises.map((e) => e && e.name));
  // dp_used_variant_missing_v1 (Codex audit 12-15, program #10) — a twin he marked
  // "Aparat lipsa" is not the one he trains any more: renaming back to it undid the
  // mark the next day (Lat Pulldown missing → still Lat Pulldown x2 in his PULL day).
  const skipMissing = isEnabled('dp_used_variant_missing_v1');
  return exercises.map((e) => {
    if (!e || typeof e.name !== 'string') return e;
    const own = used.get(e.name) ?? 0;
    let best = null;
    let bestN = Math.max(own, MIN_SESSIONS - 1);
    const hinges = excluded && isEnabled('dp_used_compound_v1') ? trainedHinges(e.name, used, excluded) : [];
    for (const t of [...usedVariantTwins(e.name), ...hinges]) {
      const n = used.get(t) ?? 0;
      if (n > bestN && !names.has(t) && !(skipMissing && isEquipmentMissingExercise(t)) && !isHeldForPain(t) && !(allowed && !allowed(t))) { best = t; bestN = n; }
    }
    if (!best) return e;
    names.add(best);
    return { ...e, name: best };
  });
}
