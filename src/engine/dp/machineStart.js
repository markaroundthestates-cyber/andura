// ══ MACHINE START — what a press machine really carries (dp_machine_start_v1, 2026-12-23) ══
// The start table priced a chest press machine 10% over the bar and every woman at 0.78 of a man:
// two women in three opened it too heavy. Published one-rep maxes (strengthlevel.com, read
// 2026-12-23; the middle lifter, men / women, kg):
//   bench 96 / 51 · Smith bench 90 / 46 · dumbbell press 38 / 20 per hand · chest machine 86 / 37
//   overhead press 62 / 33 · shoulder machine 73 / 31
//   sled leg press 227 / 151 · horizontal leg press 168 / 112
// So per kg of bodyweight a woman has about 0.62 of a man on a bar and 0.50 on a press machine
// (legs are near the table's 0.78), and the chest machine is about 0.9 of the bench, not 1.1.

import { classifyPattern } from './ceiling.js';
import { getExerciseMetadata } from '../exerciseLibrary.js';
import { isEnabled } from '../../util/featureFlags.js';

/** Chest machine over bench (and over what two dumbbells predict). */
const CHEST = 0.9;
/** The same as a share of the start table's 1.10 for a machine press. */
const CHEST_START = CHEST / 1.1;
/** A woman's press on a guided bar, over the table's 0.78. */
const WOMAN_PRESS = 0.62 / 0.78;
/** What a press machine takes further from a woman: 0.50 against 0.62. */
const WOMAN_MACHINE = 0.8;
/** Incline over flat: 0.88 / 0.82 on the bar. */
const INCLINE = 0.85;
/** Horizontal over sled leg press. */
const HORIZONTAL = 0.75;

const HORIZONTAL_RE = /horizontal leg press/i;
const isWoman = (/** @type {unknown} */ sex) => String(sex).toLowerCase() === 'f';

/** 'chest' | 'shoulder' = a press machine, 'smith' = a Smith press, '' = anything else. @param {string} ex */
function kindOf(ex) {
  if (getExerciseMetadata(ex)?.equipment_type !== 'machine' || /kettlebell/i.test(ex)) return '';
  const pattern = classifyPattern(ex);
  if (pattern !== 'benchpress' && pattern !== 'ohp') return '';
  if (/smith/i.test(ex)) return 'smith';
  return pattern === 'ohp' ? 'shoulder' : 'chest';
}

/** A press machine, not a Smith (flag dp_machine_start_v1). @param {string} ex @returns {boolean} */
export const isPressMachine = (ex) => isEnabled('dp_machine_start_v1') && ['chest', 'shoulder'].includes(kindOf(ex));

/**
 * Correction of the start table for one lift.
 * @param {string} ex @param {unknown} sex @returns {number} in (0, 1]
 */
export function machineStartShare(ex, sex) {
  if (!isEnabled('dp_machine_start_v1')) return 1;
  if (HORIZONTAL_RE.test(ex)) return HORIZONTAL;
  const kind = kindOf(ex);
  if (!kind) return 1;
  return (kind === 'chest' ? CHEST_START : 1) * (/incline/i.test(ex) ? INCLINE : 1)
    * (isWoman(sex) ? WOMAN_PRESS * (kind === 'smith' ? 1 : WOMAN_MACHINE) : 1);
}

/**
 * Correction of a first load worked out from a logged lift.
 * @param {string} ex new lift @param {string} src logged lift @param {unknown} sex @returns {number} in (0, 1]
 */
export function machineTransferShare(ex, src, sex) {
  if (!isEnabled('dp_machine_start_v1')) return 1;
  if (HORIZONTAL_RE.test(ex)) return HORIZONTAL_RE.test(src) ? 1 : HORIZONTAL;
  const kind = kindOf(ex);
  if (!kind) return 1;
  const from = kindOf(src);
  const angle = /incline/i.test(ex) && !/incline/i.test(src) ? INCLINE : 1;
  if (kind === 'smith' || from === 'chest' || from === 'shoulder') return angle;
  return angle * (kind === 'chest' && from !== 'smith' ? CHEST : 1) * (isWoman(sex) ? WOMAN_MACHINE : 1);
}
