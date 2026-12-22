// ── Lone-day MEV (founder 2026-12-21: no group ends the week below its MEV) ──
// A group trained on ONE day of the week (a de-emphasized region on a focus split: his
// legs on "upper") has no later day to make anything up — that day IS its week.
//
// dp_lone_day_recovery_floor_v1: the recovery cut (partial ×0.80 / fatigued ×0.60)
// assumes the volume a tired group gives up is made up later in the week. For a
// once-a-week group the cut stops at min(pre-cut budget, MEV), and the builder's
// "visibly lighter" one-set shave is skipped for the group the floor held.
//
// dp_lone_day_recent_cut_v1 (founder 2026-12-22: legs Sunday, legs again Wednesday, still
// sore): the floor assumes the last session is a week away. A group trained again inside its
// own recovery hours already holds that volume in its last 7 days, so its cut stands.
//
// dp_lone_day_mev_delivery_v1: when the day's isolation band (2-3 sets) cannot carry a
// once-a-week group's MEV (calves: two slots × 3 = 6 of 8), its isolations take up to 4
// sets each until the group reaches its day budget (never above MEV). Sets only — no
// exercise is added. Pure.

import { BIG11_RO_TO_EN_MAP, ISRAETEL_BASELINES } from '../../periodization/constants.js';

const mevOf = (ro) => ISRAETEL_BASELINES[BIG11_RO_TO_EN_MAP[ro] ?? ro]?.MEV;
const onceAWeek = (freq) => freq > 0 && freq <= 1;

/**
 * @param {Object<string, number>|null|undefined} preCutEN - EN budget the recovery cut ran on
 * @param {Object<string, number>|null|undefined} recoveredEN - EN budget after the cut
 * @param {Object<string, number>|null|undefined} trueSessionsPerGroupRO - real weekly frequency per RO group
 * @param {(ro: string) => boolean} [recentlyTrained] - true = trained inside its own recovery hours (the cut stands)
 * @returns {Object<string, number>|null|undefined} recoveredEN with once-a-week groups floored at min(pre, MEV)
 */
export function floorLoneDayRecoveryCut(preCutEN, recoveredEN, trueSessionsPerGroupRO, recentlyTrained) {
  if (!recoveredEN || !preCutEN || !trueSessionsPerGroupRO) return recoveredEN;
  let out = recoveredEN;
  for (const [ro, freq] of Object.entries(trueSessionsPerGroupRO)) {
    if (!onceAWeek(freq)) continue;
    const en = BIG11_RO_TO_EN_MAP[ro] ?? ro;
    const mev = mevOf(ro);
    const pre = preCutEN[en];
    const cur = recoveredEN[en];
    if (!(mev > 0) || typeof pre !== 'number' || typeof cur !== 'number') continue;
    const floor = Math.min(pre, mev);
    if (cur < floor && !recentlyTrained?.(ro)) {
      if (out === recoveredEN) out = { ...recoveredEN };
      out[en] = floor;
    }
  }
  return out;
}

/**
 * The builder's recovery state with the groups the lone-day floor held marked
 * 'recovered' (their floored dose lands whole, no extra one-set shave / drop).
 *
 * @param {Object<string, string>} stateRO - RO recovery state (merged)
 * @param {Object<string, number>|null|undefined} rawRecoveredEN - EN budget after the plain cut
 * @param {Object<string, number>|null|undefined} flooredEN - EN budget after floorLoneDayRecoveryCut
 * @returns {Object<string, string>} state (same object when nothing was floored)
 */
export function loneDayFlooredState(stateRO, rawRecoveredEN, flooredEN) {
  if (!stateRO || !rawRecoveredEN || !flooredEN || rawRecoveredEN === flooredEN) return stateRO;
  let out = stateRO;
  for (const ro of Object.keys(stateRO)) {
    const en = BIG11_RO_TO_EN_MAP[ro] ?? ro;
    if (stateRO[ro] !== 'recovered' && flooredEN[en] > rawRecoveredEN[en]) {
      if (out === stateRO) out = { ...stateRO };
      out[ro] = 'recovered';
    }
  }
  return out;
}

const LONE_DAY_ISOLATION_MAX_SETS = 4;

/**
 * Fill a once-a-week group up to min(day budget, MEV) by adding sets to its isolation
 * slots (≤ 4 each, one set per slot per pass, first slot first).
 *
 * @param {Array<{name: string}>} exs - the group's exercises
 * @param {number[]} counts - distributed set counts (same order)
 * @param {number|undefined} dayBudget - the group's per-session budget
 * @param {string} ro - RO group
 * @param {(i: number) => boolean} isIsolation - whether exs[i] is an isolation
 * @returns {number[]} counts (same array when unchanged)
 */
export function fillLoneDayMev(exs, counts, dayBudget, ro, isIsolation) {
  const mev = mevOf(ro);
  if (!(mev > 0) || typeof dayBudget !== 'number') return counts;
  const want = Math.min(Math.round(dayBudget), mev);
  let have = counts.reduce((n, c) => n + c, 0);
  if (have >= want) return counts;
  const out = [...counts];
  for (let pass = 0; pass < LONE_DAY_ISOLATION_MAX_SETS && have < want; pass++) {
    for (let i = 0; i < exs.length && have < want; i++) {
      if (isIsolation(i) && out[i] < LONE_DAY_ISOLATION_MAX_SETS) { out[i] += 1; have += 1; }
    }
  }
  return out;
}

export { onceAWeek };
