// ══ STATION LADDER — one ladder per lift (dp_station_ladder_v1, 2026-12-11) ══════
// Founder: "verifica pragurile de greutati la toate exercitiile mele... si la Dan...
// undeva sirul e rupt la el". Audit of every lift on both accounts:
//   - the SNAP and the in-session STEPS read different ladders (kickback rope: snap on
//     the cable pins, ease 27 → 18 past the 23 they both set);
//   - a step learned from mixed machines filled the line with loads that do not exist
//     (Dan: Flat Chest Press every 1 kg, Smith every 2 kg, Leg Curl 85 / 95 / 114);
//   - an old-gym ladder leaked between his loads (Machine Shoulder Press 46 / 56 / 66);
//   - the type grid leaked above them (Leg Curl 118 → 120, his next pin is 127).
//
// ONE list now answers both. In order:
//   1. the active gym's measured stack for the station, plus the loads the user sets;
//   2. the user's own recent loads + the station type's grid, when that grid is
//      really his machine's (more than half of his loads sit on it);
//   3. the user's own recent loads, walked at HIS machine's step.
// Pure — config/weights.js feeds it and picks next / previous / nearest from it.

const round05 = (/** @type {number} */ x) => Math.round(x * 2) / 2;
/** @param {number[]} a */
const asc = (a) => [...new Set(a)].sort((x, y) => x - y);
/** @param {number[]} a */
const gapsOf = (a) => a.slice(1).map((w, i) => round05(w - (a[i] ?? 0)));
/** @param {number[]} a */
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? /** @type {number} */ (s[Math.floor((s.length - 1) / 2)]) : 0;
};

/** A load counts as sitting on a ladder within half a kilo (pins are read in lb). */
const ON_RUNG = 0.5;
/** Rungs walked past the user's heaviest / lightest load. */
const EXTEND = 20;

/**
 * @typedef {{ rungs: number[], own: number[], minMove: number }} StationLadder
 *   rungs   ascending, every load the app may show on this lift
 *   own     the loads he keeps using among them (the snap prefers these on a near tie);
 *           empty when a measured gym stack decides
 *   minMove the smallest step worth offering (two machines 1 kg apart are one step)
 */

/** Share of the user's loads that sit on `list`. @param {number[]} own @param {number[]} list */
function share(own, list) {
  if (!own.length) return 0;
  return own.filter((w) => list.some((r) => Math.abs(r - w) <= ON_RUNG)).length / own.length;
}

/**
 * The machine's increment: the gap most other gaps are multiples of. Needs two gaps and
 * half of them to agree, and a gap the station could really have (`min`) unless they are
 * all the same. 0 = unknown.
 * @param {number[]} gaps @param {number} min
 */
function trustedStep(gaps, min) {
  if (gaps.length >= 2 && gaps.every((g) => g === gaps[0])) return /** @type {number} */ (gaps[0]);
  let step = 0;
  let n = 0;
  for (const g of asc(gaps)) {
    if (g < min) continue;
    const c = gaps.filter((x) => Math.abs(x / g - Math.round(x / g)) * g < 0.01).length;
    if (c > n) { step = g; n = c; }
  }
  return n >= 2 && n * 2 >= gaps.length ? step : 0;
}

/**
 * @param {{ own: number[], used: number[], deload?: number[], stack: number[]|null, stackIsGuess: boolean, grid: number[], plates?: boolean, everyRung?: boolean }} p
 *   own   distinct loads the user set recently, ascending
 *   used  the ones set at least twice
 *   deload the ones set only in a deload week: real pins, but picked by a percentage, so the
 *         gap to them says nothing about the machine's step
 *   stack the active gym's rungs for the station, or null; `stackIsGuess` when the lift
 *         is not mapped to that station by name
 *   grid  the generic grid of the station type
 *   plates a bar / Smith: any load on the grid can be built, whatever he logged
 *   everyRung dumbbells: the rack also holds the ones he never used, under his lightest and
 *         between two of his
 * @returns {StationLadder|null} null → not enough evidence, the caller keeps its chain
 */
export function buildStationLadder({ own: loads, used, deload = [], stack, stackIsGuess, grid, plates, everyRung }) {
  if (stack && stack.length >= 2 && (!stackIsGuess || loads.length < 2 || share(loads, stack) >= 0.5)) {
    return { rungs: asc([...stack, ...used]), own: [], minMove: 0.4 * median(gapsOf(stack)) };
  }
  if (loads.length < 2) return null;
  const picked = (/** @type {number[]} */ a) => { const b = a.filter((w) => !deload.includes(w)); return b.length ? b : a; };
  const base = picked(loads);
  const local = grid.filter((w) => w >= /** @type {number} */ (base[0]) * 0.8
    && w <= /** @type {number} */ (base[base.length - 1]) * 1.25);
  const gridGap = median(gapsOf(local.length >= 2 ? local : grid)) || 2.5;
  const minMove = 0.4 * gridGap;
  // A load set once, hardly off one he keeps using, is that rung misread (61 / 60).
  const own = loads.filter((w) => used.includes(w) || used.every((u) => Math.abs(u - w) > minMove));
  if (own.length < 2) return null;
  const lo = /** @type {number} */ (own[0]);
  const hi = /** @type {number} */ (own[own.length - 1]);

  const gaps = gapsOf(picked(own));
  const step = trustedStep(gaps, 0.85 * gridGap);
  // How the ladder continues past an edge of his range.
  const edge = (/** @type {number} */ g) => {
    if (step && Math.abs(g / step - Math.round(g / step)) * step < 0.01) return step;
    return g >= 0.85 * gridGap && g <= Math.max(2 * gridGap, 10) ? g : gridGap;
  };
  const up = edge(gaps[gaps.length - 1] ?? gridGap);
  const down = edge(gaps[0] ?? gridGap);

  const out = [...own];
  const clear = (/** @type {number} */ w) => own.every((r) => Math.abs(r - w) >= (everyRung ? 1 : gridGap / 2) - 1e-9);
  const gridBetween = (/** @type {number} */ a, /** @type {number} */ b) => grid.filter((w) => w > a && w < b && clear(w));

  if (plates || share(base, grid) > 0.5) {
    out.push(...gridBetween(0, hi));
    const above = grid.filter((w) => w > hi && clear(w));
    if (above.length && /** @type {number} */ (above[0]) - hi <= up + gridGap / 2) out.push(...above);
  } else {
    for (let i = 1; i < own.length; i++) {
      const a = /** @type {number} */ (own[i - 1]);
      const b = /** @type {number} */ (own[i]);
      const k = step ? Math.round((b - a) / step) : 0;
      if (k >= 2 && Math.abs(b - a - k * step) < 0.01) {
        for (let j = 1; j < k; j++) out.push(round05(a + j * step));
      } else if (b - a > (everyRung ? gridGap : 2 * gridGap)) {
        out.push(...gridBetween(a, b));
      }
    }
    // His own step goes on down to 10 kg when a rack can have it; the rest is the ordinary rack.
    const walked = !everyRung || (step > 0 && step <= gridGap);
    for (let k = 1; walked && k <= EXTEND && lo - k * down > (everyRung ? 10 : 0); k++) out.push(round05(lo - k * down));
    if (everyRung) out.push(...gridBetween(0, lo).filter((w) => !walked || w <= 10));
  }
  // Nothing above his heaviest yet, or the grid ends: go on at the machine's step.
  let top = Math.max(...out);
  for (let k = 0; k < EXTEND; k++) { top = round05(top + up); out.push(top); }
  return { rungs: asc(out.filter((w) => w > 0)), own: used.length ? used : own, minMove };
}

/** Next rung above `current`; the top rung when there is none.
 *  @param {StationLadder} l @param {number} current */
export function ladderNext(l, current) {
  const min = Math.max(l.minMove, 1e-9);
  return l.rungs.find((w) => w >= current + min) ?? l.rungs.find((w) => w > current + 1e-9)
    ?? /** @type {number} */ (l.rungs[l.rungs.length - 1]);
}

/** Next rung below `current`; the bottom rung when there is none.
 *  @param {StationLadder} l @param {number} current */
export function ladderPrev(l, current) {
  const min = Math.max(l.minMove, 1e-9);
  const below = [...l.rungs].reverse();
  return below.find((w) => w <= current - min) ?? below.find((w) => w < current - 1e-9)
    ?? /** @type {number} */ (l.rungs[0]);
}

/** Nearest rung (a tie → the lighter). One of his own loads wins over a grid rung it is
 *  almost level with ("imi da 61 in loc de 60 cat bag eu").
 *  @param {StationLadder} l @param {number} weight */
export function ladderSnap(l, weight) {
  const near = (/** @type {number[]} */ list) => list.reduce((best, w) =>
    Math.abs(w - weight) < Math.abs(best - weight) - 1e-9 ? w : best);
  const r = near(l.rungs);
  if (!l.own.length) return r;
  if (weight > /** @type {number} */ (l.own[l.own.length - 1])) return r;
  const mine = near(l.own);
  const tol = Math.min(2.5, 0.04 * weight);
  return Math.abs(mine - weight) <= Math.abs(r - weight) + tol ? mine : r;
}
