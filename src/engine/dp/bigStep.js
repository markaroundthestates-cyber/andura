// ══ BIG STEP — one set at a time onto the next load (dp_big_step_one_set_v1, founder 2026-12-22) ══
// Dumbbells that go 20 -> 24 leave nothing in between: all the sets at the new load is a jump
// he cannot make, and once the first set got there the easy ones stayed at the old load for
// good. The first set goes up; each of the others follows when his last session says he can do
// it there for the reps.

/** Under this share the next load is an ordinary step. */
const BIG_STEP = 0.095;
/** Longer than this without the lift is a comeback, not a progression. */
const BREAK_MS = 21 * 86400000;
const WINDOW_MS = 60 * 86400000;
/** Share of his strength that each set costs the next one. */
const SET_COST = 0.03;
/** First try at the new load: never announced under this many reps. */
const MIN_REPS = 3;

const repsOf = (/** @type {any} */ l) => parseInt(String(l?.reps), 10) || 0;
const atLeast = (/** @type {any} */ l, /** @type {number} */ kg) => Number(l.w) >= kg - 0.25;

/** Sessions of the lift, newest first, each in the order done. @param {ReadonlyArray<any>} rows @returns {any[][]} */
function sessionsOf(rows) {
  /** @type {Map<unknown, any[]>} */
  const by = new Map();
  for (const l of rows) {
    if (!(Number(l?.w) > 0) || !(repsOf(l) > 0)) continue;
    const key = l.session ?? l.date;
    (by.get(key) ?? by.set(key, []).get(key))?.push(l);
  }
  return [...by.values()].map((s) => s.sort((a, b) => Number(a.ts) - Number(b.ts)))
    .sort((a, b) => Number(b[0].ts) - Number(a[0].ts));
}

/**
 * Per-set targets while he moves onto `kg`, or null when today's plan stands as it is.
 * @param {ReadonlyArray<any>} rows SET rows of the lift
 * @param {{ kg: number, reps: number, sets: number, rMin: number, now: number,
 *   prev: (kg: number) => number, rirOf: (rpe: number) => number }} o kg / reps = today's target
 * @returns {Array<{ kg: number, reps: number, hold?: true }> | null} hold = done for its reps, a
 *   hard set before it does not send it back to the old load
 */
export function bigStepShape(rows, { kg, reps, sets, rMin, now, prev, rirOf }) {
  const old = kg > 0 && sets >= 2 ? prev(kg) : 0;
  if (!(old > 0 && old < kg) || kg / old - 1 < BIG_STEP) return null;
  const recent = sessionsOf(rows).filter((s) => now - Number(s[0].ts) <= WINDOW_MS);
  const last = recent[0];
  if (!last || now - Number(last[0].ts) > BREAK_MS || last.some((l) => l.dl === true)) return null;
  // Only from the load just below: a lighter day or a comeback climbs by its own rules.
  if (!last.some((l) => atLeast(l, old))) return null;
  // All his sets were there and none had to go back: nothing to move over.
  const between = recent.some((s) => s.some((l) => atLeast(l, kg)) && s.some((l) => atLeast(l, old) && !atLeast(l, kg)));
  if (!between && recent.some((s) => s.length >= 2 && s.every((l) => atLeast(l, kg) && repsOf(l) >= rMin))) return null;
  // One top set and lighter ones after it is how he trains, not a step half taken.
  const working = Math.max(...recent.map((s) => s.filter((l) => atLeast(l, old)).length));
  if (working < 2) return null;

  const max = Math.max(...last.map((l) => Number(l.w) * (1 + (repsOf(l) + rirOf(Number(l.rpe) || 7)) / 30)));
  const repsAt = (/** @type {number} */ w, /** @type {number} */ k) => 30 * ((max * (1 - SET_COST * k)) / w - 1);
  let heavy = 1;
  while (heavy < Math.min(sets, working) && repsAt(kg, heavy) - 1 >= rMin) heavy += 1;
  const tried = last.some((l) => atLeast(l, kg));
  if (heavy === sets && !tried) return null; // he can do them all: the plan as it is

  const top = tried ? reps : Math.min(reps, Math.max(MIN_REPS, Math.floor(repsAt(kg, 0))));
  const best = Math.max(0, ...recent.flat().filter((l) => Math.abs(Number(l.w) - old) <= 0.25).map(repsOf));
  return Array.from({ length: sets }, (_, k) => {
    if (k === 0) return { kg, reps: top };
    if (k < heavy) return { kg, reps: Math.max(rMin, top - k), hold: /** @type {const} */ (true) };
    return { kg: old, reps: Math.max(rMin, Math.min(best + 1, Math.floor(repsAt(old, k)) - 1)) };
  });
}
