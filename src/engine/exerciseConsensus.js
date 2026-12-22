// ══ EXERCISE CONSENSUS SCORE (dp_lift_scores_v1) ═════════════════════════════════
// How good a lift is for hypertrophy, 0-100: the mean of four independent AI reviews
// (2026-12-22). Replaces the S/A/B/C bands for SELECTION: the bands put near-equal lifts
// 20 points apart (Cable Lateral Raise 100, DB Lateral Raise 60; the reviews say 89 and 86).
// Two lifts under SCORE_TIE points apart are equally good. The number compares lifts of the
// same movement; which movements a session needs is the slot logic's job (sessionBuilder).

import { EXERCISE_TIER_RANK, DEFAULT_UNRANKED_TIER } from './exerciseTierRank.js';

/** Closer than this = equally good. */
export const SCORE_TIE = 4;
/** Bodyweight strength lifts worth more to an advanced lifter. */
const ADVANCED_BONUS = 5;
const ADVANCED_LIFTS = new Set([
  'Pull-up', 'Weighted Pull-up', 'Neutral-Grip Pull-up', 'Chin-up', 'Dip', 'Glute-Ham Raise',
]);

/** Filed under a group whose muscle they do not train (adductors under glutes and core, the
 *  shin under calves): never ahead of a lift that trains the group itself. */
const OTHER_MUSCLE = new Set(['Adduction Machine', 'Copenhagen Plank', 'Tibialis Raise']);
const OTHER_MUSCLE_MALUS = 60;

/** @type {Readonly<Record<string, number>>} */
const REVIEWED = {
  // antebrate
  'Wrist Curl DB Seated Palms-Up': 85.7,
  'Reverse Curl EZ-bar': 80.9,
  'Wrist Roller': 71.7,
  "Farmer's Walk DB": 59.4,
  "Farmer's Walk Trap Bar": 59.4,
  'Dead Hang': 51.7,
  'Plate Pinch Hold': 50.2,
  // biceps
  'Preacher Curl': 89.9,
  'Machine Seated Curl': 88.7,
  'EZ-bar Preacher Curl': 88.2,
  'Cable Curl': 86.4,
  'Bayesian Curl': 85.9,
  'Incline DB Curl': 84.7,
  'EZ-bar Curl Standing': 83.9,
  'DB Curl Standing': 82.7,
  'Barbell Curl Standing': 82.2,
  'Cable Hammer Curl Rope': 76.4,
  'DB Hammer Curl Standing': 75.2,
  'Hammer Curl': 75.2,
  // core
  'Cable Crunch Kneeling': 88.9,
  'Ab Wheel Rollout': 78.4,
  'Captains Chair Leg Raise': 77.7,
  'Hanging Leg Raise': 73.7,
  'Reverse Crunch': 72.9,
  'Cable Woodchop High-to-Low': 70.4,
  'Hanging Knee Raise': 70.4,
  'Bicycle Crunch': 57.2,
  'Pallof Press Cable Standing': 51.2,
  'Side Plank': 50.2,
  'Plank': 47.4,
  'Dead Bug': 43.4,
  // fese
  'Adduction Machine': 90.4,
  'Plate-Loaded Hip Thrust Machine': 89.2,
  'Glute Drive Machine': 88.9,
  'Smith Hip Thrust': 86.9,
  'Hip Thrust': 85.2,
  'Hip Abduction Machine': 79.4,
  'Cable Glute Kickback': 74.4,
  'DB Hip Thrust': 73.4,
  'Cable Pull-Through': 68.4,
  'Single-Leg Glute Bridge': 60.4,
  'Glute Bridge Bodyweight': 48.2,
  // gambe
  'Standing Calf Raise Machine': 92.2,
  'Leg Press Calf Raise': 89.4,
  'Smith Standing Calf Raise': 87.4,
  'Tibialis Raise': 79.2,
  'Seated Calf Raise Machine': 73.2,
  'Standing DB Calf Raise': 71.2,
  'Single-Leg Calf Raise Bodyweight': 65.7,
  // picioare-hamstrings
  'Seated Leg Curl': 94.2,
  'Leg Curl': 86.2,
  'Romanian Deadlift': 85.9,
  'Standing Leg Curl': 82.2,
  'DB Romanian Deadlift': 81.4,
  'Glute-Ham Raise': 75.4,
  'DB Single-Leg RDL': 64.4,
  'Hyperextension Bodyweight': 61.2,
  'Reverse Hyper': 58.2,
  'Trap Bar Deadlift': 56.4,
  'Band Leg Curl': 54.7,
  // picioare-quads
  'Hack Squat Machine': 92.4,
  'Pendulum Squat': 91.7,
  'Leg Extension': 89.9,
  'Leg Press': 89.9,
  'Smith Machine Squat': 87.9,
  'Leg Extension Single-Leg': 87.7,
  'Belt Squat': 87.4,
  'Barbell Back Squat (High Bar)': 83.7,
  'Bulgarian Split Squat': 78.9,
  'Front Squat': 76.4,
  'Reverse Lunge': 72.9,
  'DB Lunge': 70.9,
  'Walking Lunge': 69.9,
  'Goblet Squat': 66.2,
  'Bodyweight Squat': 44.2,
  // piept
  'Converging Chest Press': 90.9,
  'Flat Chest Press Machine': 89.9,
  'Incline Chest Press Machine': 89.9,
  'Pec Deck / Cable Fly': 88.7,
  'Smith Incline Bench': 88.2,
  'Smith Machine Bench': 87.9,
  'Cable Pec Deck': 87.2,
  'Incline DB Press': 86.7,
  'Flat DB Press': 86.4,
  'Flat Barbell Bench': 85.2,
  'Incline Barbell Bench': 84.7,
  'Cable Fly': 83.9,
  'Cable Crossover High-to-Low': 81.2,
  'Assisted Dip Machine': 79.7,
  'Dip': 78.4,
  'DB Fly': 73.9,
  'Push-up': 70.7,
  'Floor Press Barbell': 64.9,
  'Incline Push-up': 55.2,
  'Knee Push-up': 52.9,
  // spate
  'Chest-Supported Row': 91.4,
  'Hammer Strength Row': 90.9,
  'Neutral-Grip Lat Pulldown': 89.9,
  'Lat Pulldown': 89.7,
  'T-Bar Row Machine': 88.9,
  'V-Bar Lat Pulldown': 88.7,
  'Cable Row': 87.2,
  'V-Bar Cable Row': 87.2,
  'Wide-Grip Lat Pulldown': 86.9,
  'Chest-Supported DB Row': 86.7,
  'Single-Arm Cable Row': 85.4,
  'Weighted Pull-up': 83.4,
  'Machine Pullover': 83.2,
  'DB Row': 82.9,
  'Chin-up': 82.7,
  'Pull-up': 81.7,
  'Landmine T-Bar Row': 80.2,
  'Barbell Row': 77.7,
  'Straight-Arm Lat Pulldown': 76.9,
  'Pendlay Row': 72.9,
  'Band-Assisted Pull-up': 70.4,
  'DB Shrug': 69.9,
  'BB Shrug': 69.7,
  'Inverted Row Bar': 69.2,
  '45° Hyperextension': 65.2,
  // triceps
  'Cable Overhead Triceps Extension Rope': 91.4,
  'Cable Single-Arm Overhead Triceps Extension': 89.9,
  'Cable Triceps Pushdown Straight Bar': 85.7,
  'Cable Triceps Pushdown V-bar': 85.7,
  'Lying Triceps Extension EZ-bar': 85.2,
  'Cable Triceps Pushdown Rope': 84.4,
  'Cable Triceps Pushdown Single-Arm': 83.2,
  'DB Overhead Triceps Extension Two-Hand': 83.2,
  'Triceps Press Machine': 82.9,
  'Smith Close-Grip Bench': 79.4,
  'Close-Grip Bench Press': 76.9,
  'Cable Triceps Kickback Rope': 69.4,
  'Diamond Push-up': 64.9,
  // umeri
  'Machine Lateral Raise': 90.4,
  'Rear Delt Fly': 89.2,
  'Reverse Pec Deck': 89.2,
  'Cable Lateral Raise': 88.7,
  'Machine Shoulder Press': 87.9,
  'Egyptian Lateral Raise': 86.7,
  'Smith OHP': 85.9,
  'DB Lateral Raise': 85.7,
  'Cable Rear Delt Fly': 85.4,
  'Seated DB Press': 84.7,
  'Leaning Lateral Raise': 82.7,
  'DB Shoulder Press': 82.4,
  'OHP': 78.2,
  'DB Rear Delt Fly': 76.7,
  'Landmine Shoulder Press': 72.9,
  'Face Pull': 72.4,
  'Y Raise': 65.7,
  'Pike Push-up': 60.9,
  'Band Pull-Apart': 51.2,

};

/** Every score by lift. */
export const CONSENSUS_SCORE = Object.freeze({
  ...REVIEWED,
  // Not reviewed: the mean of the reviewed lifts of the same movement and old band (of the
  // same muscle and band when the movement has none), so each keeps its place.
  '45-Degree Leg Press': 89.9,
  'Barbell Back Squat (Low Bar)': 81.9,
  'Behind-the-Back Cable Lateral': 89.6,
  'Cable Crossover Standing': 81.3,
  'Cable Curl Lying on Bench': 82.2,
  'Cable Overhead Triceps Extension EZ-bar': 90.7,
  'Cable Shrug': 69.7,
  'Cable Wrist Curl': 80.9,
  'Copenhagen Plank': 81.3,
  'Cossack Squat': 82.2,
  'DB Lying Triceps Extension': 85.2,
  'DB Preacher Curl': 83.5,
  'DB Sumo Squat': 81.9,
  'Decline Sit-up': 76.3,
  'Donkey Calf Raise': 87.4,
  'Glute Walking Lunge': 85.8,
  'Glute-Focus Step-up': 82.2,
  'Hack Squat Calf Raise': 87.4,
  'Hammer Strength Lateral': 82.7,
  'Kroc Row': 82,
  'Leg Curl Single-Leg': 78.4,
  'Lying Triceps Extension Barbell': 85.2,
  'Machine Preacher Curl': 83.5,
  'Machine Shrug': 69.9,
  'Meadows Row': 82,
  'Neutral-Grip Pull-up': 78.5,
  'Nordic Hamstring Curl': 78.4,
  'Reverse Cable Crossover': 87.3,
  'Reverse Wrist Curl Cable': 80.9,
  'Rope Face Pull': 76.7,
  'Seated Rear Delt': 76.7,
  'Single-Arm Lat Pulldown': 88.8,
  'Single-Arm Rear Delt': 76.7,
  'Smith Machine Shrug': 69.9,
  'Smith Reverse Lunge': 69.9,
  'Smith Split Squat': 81.9,
  'Standing Cable Hip Abduction': 79.4,
  'Standing Single-Leg Calf Raise': 87.4,
  'Wide-Grip Cable Row': 89.2,
  'Wide-Stance Leg Press': 89.9,
});

/** A lift with no score of its own (only reachable once logged): the median of its old band. */
const BAND_SCORE = Object.freeze({ S: 88, A: 83, B: 73, C: 60, D: 0 });

/**
 * Selection score of a lift (higher = better).
 * @param {string} nameEn library name @param {boolean} [advanced] profile tier T2
 */
export function consensusScore(nameEn, advanced = false) {
  const base = CONSENSUS_SCORE[nameEn] ?? BAND_SCORE[EXERCISE_TIER_RANK[nameEn] ?? DEFAULT_UNRANKED_TIER];
  return base
    + (advanced && ADVANCED_LIFTS.has(nameEn) ? ADVANCED_BONUS : 0)
    - (OTHER_MUSCLE.has(nameEn) ? OTHER_MUSCLE_MALUS : 0);
}

/** Scored by the reviews themselves, not filled in. @param {string} nameEn */
export const isReviewed = (nameEn) => Object.hasOwn(REVIEWED, nameEn);

/** Is score `a` clearly better than `b`? @param {number} a @param {number} b */
export const clearlyBetter = (a, b) => a - b >= SCORE_TIE - 1e-9;
