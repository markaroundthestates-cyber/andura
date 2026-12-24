// ══ EQUIPMENT WEIGHT CONFIGS ══════════════════════════════════
// Per-machine weight stacks based on real gym equipment (Matrix + Bailib + plates)

import { isEnabled } from '../util/featureFlags.js';
import { learnedStep, snapToLadder, learnedUserLadder } from '../engine/dp/equipmentLadder.js';
import { resolveRealStack } from '../engine/dp/realMachineStacks.js';
import { activeGymStepsForType, activeGym, scopedGymId, soleGymId } from '../engine/dp/gymProfile.js';
import { loggedRungs, usedLoads, rungStep, refusedRungs, recentLoads, withoutRefused } from '../engine/dp/loggedRungs.js';
import { buildStationLadder, ladderNext, ladderPrev, ladderSnap } from '../engine/dp/stationLadder.js';
import { getExerciseMetadata } from '../engine/exerciseLibrary.js';
import { takesPlate } from '../engine/dp/bodyAdded.js';
import { bodyweightFraction } from '../engine/bodyweightLoad.js';

/** Snap a weight onto a discrete ladder: nearest rung, a tie rounding DOWN (the
 *  lighter, safer load). PURE. `ladder` must be a non-empty ascending number[]. */
function _nearestRung(weight, ladder) {
  let bestRung = ladder[0];
  let bestDist = Math.abs(ladder[0] - weight);
  for (let i = 1; i < ladder.length; i++) {
    const d = Math.abs(ladder[i] - weight);
    // strictly-less keeps the FIRST (lower) rung on a tie → round DOWN for safety.
    if (d < bestDist - 1e-9) { bestDist = d; bestRung = ladder[i]; }
  }
  return bestRung;
}

/** Snap a generic-rounded weight onto THE USER'S OWN learned station ladder when one
 *  is TRUSTED for this exercise (dp_user_ladder_v1). PER-USER — built from THIS user's
 *  distinct logged loads on THIS station (equipmentLadder.learnedUserLadder), so a
 *  different gym snaps to ITS real rungs, never the founder's. Takes PRECEDENCE over
 *  the founder's hard-coded realMachineStacks (which becomes a cold-start SEED, not a
 *  global override). PURE + defensive: no trusted ladder / flag off / bad input → the
 *  passed-through value UNCHANGED (byte-identical). */
function _snapToUserLadder(weight, exerciseName, fallback) {
  if (!isEnabled('dp_user_ladder_v1')) return fallback;
  if (!Number.isFinite(weight) || typeof exerciseName !== 'string' || !exerciseName) return fallback;
  const ladder = learnedUserLadder(exerciseName);
  if (!Array.isArray(ladder) || ladder.length < 1) return fallback;
  if (weight < ladder[0] && _everyDumbbell(getEquipmentType(exerciseName))) return fallback;
  return _nearestRung(weight, ladder);
}

/** Snap a generic-rounded weight onto the founder's REAL pin-machine stack when one
 *  of his CONFIRMED stations matches (dp_real_ladder_snap_v1). PURE + defensive: no
 *  real stack / flag off / bad input → the generic value UNCHANGED (byte-identical).
 *  Nearest rung; a tie rounds DOWN (the lighter, safer load). The four explicit
 *  founder stacks live in realMachineStacks.js. This is the SEED/fallback prior — the
 *  per-user learned ladder (_snapToUserLadder) overrides it once the user has trusted
 *  data, so it only ever fires at cold-start or for an under-logged founder station. */
function _snapToRealStack(weight, exerciseName, generic) {
  if (!isEnabled('dp_real_ladder_snap_v1')) return generic;
  // dp_cable_tower_v1 — route the founder's "Cable Row" onto the 10lb cable stack
  // (his real station: 59/68/73 are exact rungs) instead of the step-6 ROW grid it
  // was mis-mapped to; flag OFF → opts ignored → byte-identical (Cable Row keeps ROW).
  const stack = resolveRealStack(exerciseName, { cableTower: isEnabled('dp_cable_tower_v1') });
  if (!stack || stack.length < 1 || !Number.isFinite(weight)) return generic;
  // ABOVE-TOP ESCAPE (live 07-12, §D131 "no old-gym pollution"): the founder stacks
  // describe stations at his OLD gym — their TOP rung is just where that machine
  // ended, never a capacity ceiling. At a NEW active "Sala mea" gym a weight ABOVE
  // the old top means a different machine with more rungs; nearest-rung would CLAMP
  // it to the old top forever (live: Leg Curl demonstrated 100 → clamped to the old
  // stack's 66 every session). Escape to the generic ladder for that case only —
  // BELOW the top the old rung spacing stays an authoritative prior (Reverse Pec
  // Deck etc. unchanged). No active gym / flag off → clamp as before (byte-identical).
  if (isEnabled('dp_gym_retires_founder_stacks_v1') && weight > (stack[stack.length - 1] ?? Infinity) && activeGym()) return generic;
  return _nearestRung(weight, stack);
}

export const EQUIPMENT_WEIGHTS = {
  // Matrix Dual Adjustable Pulley (helcometru) — incremente ~4.5kg
  'matrix_cable': [5, 9, 14, 18, 23, 27, 32, 36, 41, 45, 50, 54, 59, 63, 68, 72, 77, 81, 86, 90],

  // Bailib Lat Pulldown + Cable Row — incremente 5kg
  'bailib_stack': [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80],

  // Pec Deck / Rear Delt (aparat cu selector) — incremente ~4.5kg
  'pec_deck': [18, 23, 27, 32, 36, 41, 45, 50, 54, 59],

  // Leg Extension / Leg Curl (selector stack)
  'leg_machine': [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160],

  // Leg Press cu discuri olimpice (bara ~20kg + discuri per parte)
  'leg_press_plates': [20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 180, 200, 220, 240, 260, 280, 300, 320],

  // Fixed dumbbells: 1 kg steps to 10, 2.5 above. The list started at 7 until 2026-12-23, the lightest
  // one the founder used; his gym has them from 1 kg (dp_dumbbells_from_one_v1).
  'dumbbell': [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12.5, 15, 17.5, 20, 22.5, 25, 27.5, 30, 32.5, 35, 37.5, 40, 42.5, 45, 47.5, 50],

  // ── TINY ISOLATIONS — light DB ladder (rear-delt fly, lateral raise) ─────────
  // Gigel sim 2026-06-06 (Target 3): rear-delt / lateral-raise true working loads
  // are ~2-8kg, but the CORE_AUTO names (DB Rear Delt Fly / DB Lateral Raise /
  // Leaning Lateral Raise) were UNMAPPED → fell to the bailib_stack default (5kg
  // floor, coarse 5kg steps) — and the sim's legacy 'Rear Delt Fly' hit the 18kg
  // pec_deck floor (+40% to +400% overshoot). A fly priced at a row's load wasted
  // the whole movement for 24-48 sessions. These get a fine DB ladder from 2kg so
  // the (already-correct low 0.06 BW fraction) is not clamped up to a machine floor.
  'light_iso_db': [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 22.5, 25],

  // Tiny cable isolations (Cable Rear Delt Fly, Cable Lateral Raise) — fine pulley
  // stack from ~2.5kg. Same intent as light_iso_db, on the finer cable increments.
  'light_iso_cable': [2.5, 3.75, 5, 6.25, 7.5, 8.75, 10, 12.5, 15, 17.5, 20, 22.5, 25, 30, 35],

  // Bara olimpica + discuri (bench/press cu bara) — bara ~20kg, increment 2.5kg
  // pana la 70, apoi pasi de 5/10kg. (CR-01: fara asta Flat Barbell Bench cadea
  // pe bailib_stack si capa orice bench >80kg la 80.)
  'barbell_plates': [20, 22.5, 25, 27.5, 30, 32.5, 35, 37.5, 40, 42.5, 45, 47.5, 50, 52.5, 55, 57.5, 60, 62.5, 65, 67.5, 70, 75, 80, 85, 90, 95, 100, 105, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 220, 230, 250],

  // ── Heavy barbell COMPOUNDS — squat / deadlift / hip-thrust (audit F-1) ─────
  // Empty olympic bar floor (20kg), 2.5/5kg micro-steps low, 5/10kg plate steps
  // high, ceiling 360kg (>= MAX_KG for Barbell Squat 320 / Trap Bar DL 360 / Hip
  // Thrust 360). Without this, squat/DL/hip-thrust were UNMAPPED → bailib_stack
  // (top 80) → any >80kg load eased to the 5kg floor (140kg squat hard -> 5kg).
  'barbell_heavy': [20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 220, 240, 260, 280, 300, 320, 340, 360],

  // ── Heavy plate-loaded LEG machines — hack / pendulum / belt squat, leg-press
  // calf raise (audit F-1). Reaches 400kg (== their MAX_KG); plate steps. The
  // 320-top leg_press_plates was too low for these (real loads 360-400 -> floor).
  'leg_machine_heavy': [20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360, 380, 400],

  // ── Plate-loaded UPPER machines — chest press / row / shoulder-press machines
  // (Hammer Strength, converging press, T-bar machine, etc.) (audit F-1). Step
  // 5kg, ceiling 250kg (>= their MAX_KG 120-250).
  'machine_plates': [10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 90, 100, 110, 120, 130, 140, 150, 160, 180, 200, 220, 250],

  // ── Calf-raise selector / plate machines (standing/seated calf) (audit F-1).
  // Heavy stacks reach 250kg (>= MAX_KG); 5/10kg steps.
  'calf_machine': [20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 180, 200, 220, 250],

  // ── Bodyweight ADDED-LOAD ladder — #7 config coverage (2026-06-08) ──────────
  // For bodyweight CORE_AUTO movements (Pull-up / Dip / Push-up / core / etc.)
  // the prescribed `kg` is ADDED weight only (belt plate / dip-belt DB / weight
  // vest), starting at 0 (pure bodyweight). The 24 bodyweight CORE_AUTO were
  // UNMAPPED → fell to bailib_stack (5kg floor) → a user adding a 2.5kg belt
  // plate to a pull-up snapped UP to 5kg, and a pure-bodyweight 0 snapped to the
  // 5kg floor too. A fine belt-plate ladder from 0 (2.5kg micro-plate steps low,
  // 5kg high) so an added-load progression is honest. Ceiling 80kg (>= the
  // Weighted Pull-up / Dip MAX_KG belt caps). The history path snaps the added
  // load on this ladder; toPlannedExercise leaves the cold-start added load raw
  // (0) for bodyweight, so this only ever refines the logged-belt progression.
  'bodyweight_added': [0, 2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5, 25, 27.5, 30, 35, 40, 45, 50, 55, 60, 70, 80],
};

// Mapare exercitiu → tipul de echipament din sala
export const EXERCISE_EQUIPMENT_MAP = {
  'Lat Pulldown':          'bailib_stack',
  'Cable Row':             'bailib_stack',
  'Face Pulls':            'matrix_cable',
  'Bayesian Curl':         'matrix_cable',
  'Cable Curl':            'matrix_cable',
  'Overhead Triceps':      'matrix_cable',
  'Pushdown':              'matrix_cable',
  'Cable Fly':             'matrix_cable',
  'Lateral Raises (cable)':'matrix_cable',
  'Rear Delt Cable':       'matrix_cable',
  'Pec Deck / Cable Fly':  'pec_deck',
  // Bare canonical 'Rear Delt Fly' (ANCHOR_NAME + library key — the composer still
  // emits it for users with PR history, and the diary cohort drives it). A rear-delt
  // fly is a TINY isolation (true ~3-8kg); routing it to pec_deck floored the 5kg
  // prior up to the 18kg minimum plate (+40% to +400% overshoot, movement wasted
  // 24-48 sessions — Gigel sim 2026-06-06 Target 3, frozen +0.745 cold-start bias).
  // A free rear-delt fly is a dumbbell movement → light DB ladder (floor 2kg). This
  // does NOT touch any machine PRESS (Pec Deck/Leg Press/DB & machine presses keep
  // their stacks); only this fly isolation moves off the 18kg plate floor.
  'Rear Delt Fly':         'light_iso_db',
  // ── Tiny rear-delt / lateral-raise ISOLATIONS (Gigel sim Target 3) ──────────
  // The CANONICAL CORE_AUTO names the composer actually emits — route them to the
  // light isolation ladders so their ~2-8kg true loads are not clamped to the 5kg
  // bailib default or the 18kg pec_deck floor. DB variants → light DB ladder; cable
  // variants → fine cable ladder; machine selector variants → fine cable ladder too
  // (machine rear-delt/lateral selectors start light, not at an 18kg plate).
  'DB Rear Delt Fly':      'light_iso_db',
  'Cable Rear Delt Fly':   'light_iso_cable',
  'Reverse Pec Deck':      'light_iso_cable',
  'DB Lateral Raise':      'light_iso_db',
  'Leaning Lateral Raise': 'light_iso_db',
  'Cable Lateral Raise':   'light_iso_cable',
  'Egyptian Lateral Raise': 'light_iso_cable',
  'Machine Lateral Raise': 'light_iso_cable',
  'Leg Extension':         'leg_machine',
  'Leg Curl':              'leg_machine',
  'Leg Press':             'leg_press_plates',
  'Incline DB Press':      'dumbbell',
  'Incline DB Press pump': 'dumbbell',
  'DB Shoulder Press':     'dumbbell',
  'Flat DB Press':         'dumbbell',
  'Flat Barbell Bench':    'barbell_plates',
  'Lateral Raises':        'dumbbell',
  'Incline DB Curl':       'dumbbell',
  'Hammer Curl':           'dumbbell',
  'Preacher Curl':         'dumbbell',
  // Barbell RDL is a heavy posterior-chain hinge — it belongs on the heavy
  // barbell ladder (reaches 360kg), NOT the dumbbell ladder (top 50kg). The bare
  // 'Romanian Deadlift' is the BARBELL variant (library equipment_type=barbell);
  // the dumbbell variant has its own 'DB Romanian Deadlift' entry below. (Fresh-
  // eyes 2026-06-08: an advanced lifter's RDL back-solved to ~140kg snapped to the
  // 50kg dumbbell-ladder ceiling — pinned flat-50 for everyone regardless of
  // strength/training-age. Routing to barbell_heavy lets the population prior +
  // demonstrated load scale it, while a beginner's lighter prior stays low.)
  'Romanian Deadlift':     'barbell_heavy',
  'Calf Raises':           'dumbbell',

  // ── Heavy CORE_AUTO compounds — previously UNMAPPED → bailib_stack (top 80) →
  // any load >80kg eased/deloaded to the 5kg floor (audit F-1, 2026-06-07). Each
  // routed to a ladder whose top exceeds its real working load + MAX_KG cap.
  // Heavy barbell hinge/squat/thrust (ladder reaches 360kg):
  'Barbell Back Squat (High Bar)': 'barbell_heavy',
  'Front Squat':           'barbell_heavy',
  'Trap Bar Deadlift':     'barbell_heavy',
  'Hip Thrust':            'barbell_heavy',
  "Farmer's Walk Trap Bar":'barbell_heavy',
  // Barbell presses / rows / OHP / barbell+EZ curls & extensions (reaches 250kg):
  'Incline Barbell Bench': 'barbell_plates',
  'Close-Grip Bench Press':'barbell_plates',
  'Floor Press Barbell':   'barbell_plates',
  'Barbell Row':           'barbell_plates',
  'Pendlay Row':           'barbell_plates',
  'Landmine T-Bar Row':    'barbell_plates',
  'BB Shrug':              'barbell_plates',
  'OHP':                   'barbell_plates',
  'Landmine Shoulder Press':'barbell_plates',
  'Barbell Curl Standing': 'barbell_plates',
  'EZ-bar Curl Standing':  'barbell_plates',
  'EZ-bar Preacher Curl':  'barbell_plates',
  'Lying Triceps Extension EZ-bar': 'barbell_plates',
  'Reverse Curl EZ-bar':   'barbell_plates',
  // Heavy plate-loaded leg / glute machines (reaches 400kg):
  'Hack Squat Machine':    'leg_machine_heavy',
  'Pendulum Squat':        'leg_machine_heavy',
  'Belt Squat':            'leg_machine_heavy',
  'Smith Machine Squat':   'leg_machine_heavy',
  'Leg Press Calf Raise':  'leg_machine_heavy',
  'Smith Hip Thrust':      'leg_machine_heavy',
  'Glute Drive Machine':   'leg_machine_heavy',
  'Plate-Loaded Hip Thrust Machine': 'leg_machine_heavy',
  // Plate-loaded upper / Smith / misc machines (reaches 250kg):
  'Smith Machine Bench':   'machine_plates',
  'Smith Incline Bench':   'machine_plates',
  'Smith Close-Grip Bench':'machine_plates',
  'Smith OHP':             'machine_plates',
  'Flat Chest Press Machine':'machine_plates',
  'Incline Chest Press Machine':'machine_plates',
  'Converging Chest Press':'machine_plates',
  'Assisted Dip Machine':  'machine_plates',
  'Triceps Press Machine': 'machine_plates',
  'Hammer Strength Row':   'machine_plates',
  'T-Bar Row Machine':     'machine_plates',
  'Chest-Supported Row':   'machine_plates',
  'Machine Pullover':      'machine_plates',
  'Machine Shoulder Press':'machine_plates',
  'Glute-Ham Raise':       'machine_plates',
  'Reverse Hyper':         'machine_plates',
  'Hip Abduction Machine': 'machine_plates',
  'Adduction Machine':     'machine_plates',
  'Captains Chair Leg Raise':'machine_plates',
  'Ab Wheel Rollout':      'machine_plates',
  'Plate Pinch Hold':      'machine_plates',
  'Wrist Roller':          'machine_plates',
  'Machine Seated Curl':   'machine_plates',
  // Calf-raise machines (reaches 250kg):
  'Standing Calf Raise Machine':'calf_machine',
  'Smith Standing Calf Raise':  'calf_machine',
  'Seated Calf Raise Machine':  'calf_machine',
  // Selector leg-curl / single-leg extension (existing leg_machine, top 160):
  'Seated Leg Curl':       'leg_machine',
  'Standing Leg Curl':     'leg_machine',
  'Leg Extension Single-Leg':'leg_machine',

  // ══ #7 CONFIG COVERAGE — the remaining 66 CORE_AUTO that were UNMAPPED ══════
  // (2026-06-08). Every one fell to the bailib_stack DEFAULT (5kg floor, coarse
  // 5kg steps, top 80) → the chest-fly-32kg / odd-DB bug class (task-list #35):
  // a DB Fly / Cable Crossover priced at a ROW's load (an 8kg fly snapped UP to
  // 10kg on the 5kg row grid), a light isolation floored at 5kg, a bodyweight
  // belt-plate snapped to the 5kg floor. Each routed to a ladder whose
  // floor/ceiling/granularity match its REAL working load.

  // ── Chest FLY isolations (the headline bug class) — light fine ladders, NOT a
  // row stack. A free DB fly is a light DB movement; a cable crossover a fine
  // cable. (Cable Fly + Pec Deck already mapped; these were the gaps.)
  'DB Fly':                'light_iso_db',
  'Cable Crossover High-to-Low': 'light_iso_cable',

  // ── Cable PULLDOWN / ROW variants — the heavy lat/row stack (same as the base
  // Lat Pulldown / Cable Row that were mapped to bailib_stack): real working
  // loads 30-80kg, the bailib stack is CORRECT for these (it was only wrong as a
  // silent DEFAULT for light isolations).
  'Wide-Grip Lat Pulldown':    'bailib_stack',
  'Neutral-Grip Lat Pulldown': 'bailib_stack',
  'V-Bar Lat Pulldown':        'bailib_stack',
  'Straight-Arm Lat Pulldown': 'matrix_cable', // lat ISOLATION — finer/lighter than a pulldown
  'V-Bar Cable Row':           'bailib_stack',
  'Single-Arm Cable Row':      'matrix_cable', // single-arm = per-side lighter, finer pulley

  // ── Cable arms / pushdowns / overhead — the fine Matrix pulley (2.5kg-ish),
  // matching the existing 'Pushdown'/'Overhead Triceps'/'Cable Curl' family.
  'Cable Hammer Curl Rope':                     'matrix_cable',
  'Cable Triceps Pushdown Straight Bar':        'matrix_cable',
  'Cable Triceps Pushdown V-bar':               'matrix_cable',
  'Cable Triceps Pushdown Rope':                'matrix_cable',
  'Cable Triceps Pushdown Single-Arm':          'matrix_cable',
  'Cable Overhead Triceps Extension Rope':      'matrix_cable',
  'Cable Single-Arm Overhead Triceps Extension':'matrix_cable',

  // ── Cable glutes / core — Matrix pulley (mid loads, fine steps).
  'Cable Pull-Through':        'matrix_cable',
  'Cable Glute Kickback':      'light_iso_cable', // tiny per-leg isolation
  'Pallof Press Cable Standing':'light_iso_cable', // anti-rotation, light
  'Cable Woodchop High-to-Low':'matrix_cable',
  'Cable Crunch Kneeling':     'matrix_cable',

  // ── Rear-delt cable already light_iso_cable above; Face Pull is a light rear-
  // delt/ext-rotation cable → fine light ladder (not the heavy lat stack).
  'Face Pull':                 'matrix_cable',

  // ── DUMBBELL compounds / mid lifts — the standard fixed-DB rack (7-50kg, 2.5
  // steps). These are real DB loads, not tiny isolations.
  'DB Row':                    'dumbbell',
  'Chest-Supported DB Row':    'dumbbell',
  'DB Shrug':                  'dumbbell',
  'Seated DB Press':           'dumbbell',
  'Goblet Squat':              'dumbbell',
  'Bulgarian Split Squat':     'dumbbell',
  'DB Lunge':                  'dumbbell',
  'Walking Lunge':             'dumbbell',
  'Reverse Lunge':             'dumbbell',
  'DB Romanian Deadlift':      'dumbbell',
  'DB Single-Leg RDL':         'dumbbell',
  'DB Hip Thrust':             'dumbbell',
  'Standing DB Calf Raise':    'dumbbell',
  'DB Curl Standing':          'dumbbell',
  'DB Hammer Curl Standing':   'dumbbell',
  'DB Overhead Triceps Extension Two-Hand': 'dumbbell',
  "Farmer's Walk DB":          'dumbbell', // carry load IS a DB pair load

  // ── Tiny DB rear/lower-trap raise — light DB ladder (floor 2kg), like the
  // lateral/rear-delt isolations (a Y raise true load is ~2-6kg).
  'Y Raise':                   'light_iso_db',
  // The same small dumbbells: on the main rack these could not open under 7 kg per hand.
  'Y Raise Prone':             'light_iso_db',
  'Y-T-W Raise':               'light_iso_db',
  'Lu Raise':                  'light_iso_db',
  'DB Front Raise':            'light_iso_db',
  'Alternating Front Raise':   'light_iso_db',
  'Single-Arm Front Raise':    'light_iso_db',
  'Incline Front Raise':       'light_iso_db',
  'Lying Front Raise':         'light_iso_db',
  'DB Kickback Standing':      'light_iso_db',
  'DB Kickback Bench Support': 'light_iso_db',

  // ── BAND resistance — no stack; a fine light ladder is the closest proxy for
  // the band-tension "kg" the user logs (band-assisted pull-up assist, pull-apart
  // tension, band leg curl). Light fine cable ladder (2.5kg floor).
  'Band-Assisted Pull-up':     'light_iso_cable',
  'Band Pull-Apart':           'light_iso_cable',
  'Band Leg Curl':             'light_iso_cable',

  // ── BODYWEIGHT movements — the prescribed kg is ADDED load only (belt/vest),
  // starting at 0. Fine belt-plate ladder so a 2.5kg add isn't snapped to a 5kg
  // floor and a pure-bodyweight 0 stays 0 (the history path snaps added load on
  // this; cold-start added stays raw 0 in toPlannedExercise's isBw branch).
  'Dip':                       'bodyweight_added',
  'Push-up':                   'bodyweight_added',
  'Knee Push-up':              'bodyweight_added',
  'Diamond Push-up':           'bodyweight_added',
  'Incline Push-up':           'bodyweight_added',
  'Pike Push-up':              'bodyweight_added',
  'Pull-up':                   'bodyweight_added',
  'Weighted Pull-up':          'bodyweight_added',
  'Chin-up':                   'bodyweight_added',
  'Inverted Row Bar':          'bodyweight_added',
  'Bodyweight Squat':          'bodyweight_added',
  'Hyperextension Bodyweight': 'bodyweight_added',
  'Single-Leg Glute Bridge':   'bodyweight_added',
  'Glute Bridge Bodyweight':   'bodyweight_added',
  'Tibialis Raise':            'bodyweight_added',
  'Single-Leg Calf Raise Bodyweight': 'bodyweight_added',
  'Dead Hang':                 'bodyweight_added',
  'Plank':                     'bodyweight_added',
  'Side Plank':                'bodyweight_added',
  'Dead Bug':                  'bodyweight_added',
  'Reverse Crunch':            'bodyweight_added',
  'Hanging Leg Raise':         'bodyweight_added',
  'Hanging Knee Raise':        'bodyweight_added',
  'Bicycle Crunch':            'bodyweight_added',
};

/** @param {string} exerciseName */
/**
 * dp_learned_ladder_phase_v1 (founder 2026-11-14: "Andura a recomandat greutati care nu
 * erau pe aparat") — the learned step walked from the table's floor (leg_machine 10 →
 * 10, 19, ..., 82, 91, 100), right for his Leg Curl but not for his Leg Extension, whose
 * pins sit 2 kg higher (75, 84, 93, 102): a deload step under 93 landed on 91. The walk
 * now starts on the offset his own loads share (the most common one). No loads → floor.
 * @param {string} ex @param {number} lo @param {number} step @returns {number} offset in [0, step)
 */
function _ladderPhase(ex, lo, step) {
  if (!isEnabled('dp_learned_ladder_phase_v1') || !(step > 0)) return 0;
  const counts = new Map();
  for (const w of usedLoads(ex)) {
    if (!(w >= lo)) continue;
    const off = Math.round((((w - lo) % step) + step) % step * 100) / 100;
    const k = off >= step - 0.01 ? 0 : off;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  let best = 0;
  let bestN = 0;
  for (const [k, n] of counts) if (n > bestN) { best = k; bestN = n; }
  return best;
}

/** First rung of the dumbbell lists before dp_dumbbells_from_one_v1. @type {Record<string, number>} */
const OLD_LIGHTEST = { dumbbell: 7, light_iso_db: 2 };
/** A rack holds every ordinary dumbbell, also the ones he never picked up. @param {string} type */
const _everyDumbbell = (type) => type in OLD_LIGHTEST && isEnabled('dp_dumbbells_from_one_v1');

/** The default list of a station type. @param {string} type @returns {number[]|undefined} */
function _gridOf(type) {
  const list = /** @type {Record<string, number[]>} */ (EQUIPMENT_WEIGHTS)[type];
  return type in OLD_LIGHTEST && !_everyDumbbell(type) ? list?.filter((w) => w >= /** @type {number} */ (OLD_LIGHTEST[type])) : list;
}

/** Bars that are not the 20 kg one: EZ bars and the short fixed bars arm work is done with. */
const LIGHT_BAR = /ez-bar|curl|barbell front raise|triceps extension barbell/i;
/** Lightest of them on an ordinary rack. */
const LIGHT_BAR_KG = 10;

/**
 * The default list of a lift: its station's, from the bar it is really done with
 * (dp_ordinary_gym_lists_v1). A gym list he entered is read before it.
 * @param {string} ex @returns {number[]|undefined}
 */
function _gridFor(ex) {
  const type = getEquipmentType(ex);
  const list = _gridOf(type);
  if (!list || type !== 'barbell_plates' || !LIGHT_BAR.test(ex) || !isEnabled('dp_ordinary_gym_lists_v1')) return list;
  return [...EQUIPMENT_WEIGHTS.dumbbell.filter((w) => w >= LIGHT_BAR_KG && w < (list[0] ?? 0)), ...list];
}

function getList(exerciseName) {
  const equipType = getEquipmentType(exerciseName);
  const hardCoded = _gridFor(exerciseName) || _gridOf('bailib_stack') || [];
  // F4 #10 learned per-gym ladder (dp_learned_ladder_v1, default OFF → hardCoded →
  // byte-identical). When ON + a learned step exists for this exercise, refine the
  // ladder GRANULARITY: keep the hard-coded floor/ceiling (the safe bounds) but
  // walk the rungs at the user's REAL gym increment. With no learned step (the
  // common case + flag off) this is a no-op.
  if (isEnabled('dp_learned_ladder_v1') && hardCoded.length >= 2) {
    const step = learnedStep(exerciseName);
    if (step > 0) {
      const lo = hardCoded[0];
      const hi = hardCoded[hardCoded.length - 1];
      // Only refine when the learned step is FINER than the hard-coded spacing
      // (never coarsen below the equipment table — a coarser learned step would
      // throw away rungs the gym actually has). Span lo→hi at the learned step.
      const hardSpan = _everyDumbbell(equipType) ? hi - hardCoded[hardCoded.length - 2] : (hi - lo) / (hardCoded.length - 1);
      if (step < hardSpan) {
        const ladder = [];
        for (let w = lo + _ladderPhase(exerciseName, lo, step); w <= hi + 1e-9; w += step) ladder.push(Math.round(w * 100) / 100);
        if (ladder.length >= 2) return ladder;
      }
    }
  }
  return hardCoded;
}

/**
 * @param {number} current
 * @param {string} exerciseName
 */
export function getNextWeight(current, exerciseName) {
  return _pastRefused(_nextWeight(current, exerciseName), exerciseName, _nextWeight, 1);
}

/** @param {number} current @param {string} exerciseName */
function _nextWeight(current, exerciseName) {
  const l = _stationLadder(exerciseName);
  if (l) return ladderNext(l, current);
  const own = _loggedStep(current, exerciseName, 1);
  if (own !== null) return own;
  return _towardLogged(current, exerciseName, 1, _genericNext(current, exerciseName));
}

/** @param {number} current @param {string} exerciseName */
function _genericNext(current, exerciseName) {
  const list = getList(exerciseName);
  const idx = list.findIndex((w) => w >= current);
  if (idx === -1) {
    // Above every rung: the old answer was the TOP rung — BELOW current (founder audit
    // 2026-10-09: M Torture 60 → "next" 59, Reverse Pec Deck 59 → 35). Step up by the
    // ladder's top increment instead (mirror of getPrevWeight's above-the-top fix).
    if (isEnabled('dp_steps_follow_logged_v1')) {
      const n = list.length;
      const topStep = n >= 2 ? list[n - 1] - list[n - 2] : 0;
      return topStep > 0 ? current + topStep : current;
    }
    return list[list.length - 1] ?? current;
  }
  // dp_stack_top_v1 — the generic list ends, his machine may not: only an entered stack has a top.
  if (list[idx] === current && idx === list.length - 1 && idx > 0 && isEnabled('dp_stack_top_v1')) return current + (current - list[idx - 1]);
  if (list[idx] === current) return list[Math.min(idx + 1, list.length - 1)] ?? current;
  return list[idx] ?? current;
}

/**
 * @param {number} current
 * @param {string} exerciseName
 */
export function getPrevWeight(current, exerciseName) {
  return _pastRefused(_prevWeight(current, exerciseName), exerciseName, _prevWeight, -1);
}

/** @param {number} current @param {string} exerciseName */
function _prevWeight(current, exerciseName) {
  const l = _stationLadder(exerciseName);
  if (l) return ladderPrev(l, current);
  return _towardLogged(current, exerciseName, -1, _genericPrev(current, exerciseName));
}

/** @param {number} current @param {string} exerciseName */
function _genericPrev(current, exerciseName) {
  const list = getList(exerciseName);
  const idx = list.findIndex((w) => w >= current);
  // ── above-the-top (audit F-1b) ──────────────────────────────────────────────
  // current exceeds EVERY rung → findIndex returns -1. The old code fell into the
  // idx<=0 branch and returned list[0] = the FLOOR, cratering a heavy lift to its
  // minimum (140kg squat eased -> 5kg). Instead step DOWN one ladder-step from the
  // logged load itself (extrapolating the ladder's top increment), so the result is
  // just below current — a sane one-step deload — never the floor.
  if (idx === -1) {
    const n = list.length;
    const topStep = n >= 2 ? list[n - 1] - list[n - 2] : 0;
    if (topStep > 0) return Math.max(list[n - 1] ?? current, current - topStep);
    return list[n - 1] ?? current;
  }
  if (idx <= 0) return list[0] ?? current;
  return list[idx - 1] ?? current;
}

/**
 * dp_station_from_loads_v1 (founder audit 2026-10-09) — his Reverse Pec Deck loads are
 * 32/41/50/54/59, rung for rung the Matrix stack he measured in Sala mea, but the lift
 * is typed as a light generic cable (top 35), so steps and snaps guessed. When the
 * lift's own type has no stack at the active gym and every load he uses on it (>= 3
 * distinct, each set >= 2x in 90 days) sits on exactly ONE of his gym's stacks, that
 * stack is the station. @param {string} ex @returns {number[]|null}
 */
function _inferredGymStack(ex) {
  if (!isEnabled('dp_station_from_loads_v1') || typeof ex !== 'string') return null;
  const g = activeGym();
  if (!g || !g.stacks || typeof g.stacks !== 'object') return null;
  // Only a pin machine or a cable can share a pin stack: his Incline Barbell Bench
  // (45 / 50) read as the cable tower and climbed 50 → 54.
  if (isEnabled('dp_station_ladder_v1')) {
    const eq = getExerciseMetadata(ex)?.equipment_type;
    if ((eq !== 'machine' && eq !== 'cable') || /smith|plate-loaded/i.test(ex)) return null;
  }
  // dp_gym_own_loads_v1 — a second gym's loads do not name the station here.
  const ownOnly = isEnabled('dp_gym_own_loads_v1');
  const gid = ownOnly ? scopedGymId() : null;
  const used = gid ? recentLoads(ex, gid).used : usedLoads(ex);
  // dp_station_two_loads_v1 (2026-11-14): two loads that sit on exactly ONE stack name
  // the station too — his Reverse Pec Deck kept only 41 / 50 in the window and the next
  // step after 50 read 55 (his Matrix pin is 54).
  if (used.length < (isEnabled('dp_station_two_loads_v1') ? 2 : 3)) return null;
  const hits = [];
  for (const type of Object.keys(g.stacks)) {
    if (type === 'leg_extension' || type === 'leg_curl') continue; // one lift's machine, never a shared tower
    if (ownOnly && type === 'dumbbell') continue; // a cable or a pin machine is not the dumbbell rack
    const steps = activeGymStepsForType(type);
    if (steps && used.every((w) => steps.some((r) => Math.abs(r - w) <= 0.25))) hits.push(steps);
  }
  return hits.length === 1 ? hits[0] : null;
}

// dp_gym_light_station_v1 (founder audit 2026-10-09) — the light isolation ladders are
// not stations of their own: a cable lateral raise hangs on the gym's cable pulley, a DB
// lateral raise comes off its dumbbell rack. Sala mea has no light_iso_* station, so a
// new Cable Lateral Raise fell to the generic fine ladder (17.5 — no such pin on his
// Matrix). Gated on the library's equipment so a machine or band never borrows them.
const LIGHT_STATION = { light_iso_cable: ['cable', 'matrix_cable'], light_iso_db: ['dumbbell', 'dumbbell'] };

// dp_leg_stations_v1 (founder photo 2026-12-20) — leg extension and leg curl are two machines
// with two stacks (his: 84 / 93 / 102 against 82 / 91 / 100); one shared list lies on one of them.
/** @type {Record<string, string>} */
const LEG_STATION = {
  'Leg Extension': 'leg_extension', 'Leg Extension Single-Leg': 'leg_extension',
  'Leg Curl': 'leg_curl', 'Seated Leg Curl': 'leg_curl', 'Standing Leg Curl': 'leg_curl',
};
/** @param {string} ex @returns {number[]|null} */
function _legStationSteps(ex) {
  const st = LEG_STATION[ex];
  return st && isEnabled('dp_leg_stations_v1') ? activeGymStepsForType(st) : null;
}

/** The active gym's stack for this lift's station, or null. @param {string} ex @returns {number[]|null} */
function _gymStationSteps(ex) {
  const type = getEquipmentType(ex);
  const own = _legStationSteps(ex) ?? activeGymStepsForType(type) ?? _inferredGymStack(ex);
  if (own || !isEnabled('dp_gym_light_station_v1')) return own;
  const alias = /** @type {Record<string, string[]>} */ (LIGHT_STATION)[type];
  return alias && getExerciseMetadata(ex)?.equipment_type === alias[0] ? activeGymStepsForType(alias[1]) : null;
}

/**
 * dp_steps_follow_logged_v1 — at or above the heaviest load he sets on this exercise a
 * step UP continues his machine's own increment (the generic grid may top out below
 * him: M Torture 60 → "next" 59). Inside his range the ladder decides (a real plate
 * step between two sparse logged loads — 75 between his 60 and 80 — must survive; the
 * snap already prefers his loads where the grid is off by a kilo). Downward steps and
 * lifts without >= 2 rungs → null. @param {number} current @param {string} ex
 * @param {1|-1} dir @returns {number|null}
 */
/**
 * dp_steps_follow_logged_v1 — inside his range, a grid step that lands within the snap
 * tolerance of a load he sets is replaced by that load (M Torture prev(60) = grid 59 →
 * his 57); a real intermediate grid rung farther from his loads is kept (75 between his
 * 60 and 80). Same tolerance as roundToEquipmentWeight. @param {number} current
 * @param {string} ex @param {1|-1} dir @param {number} generic @returns {number}
 */
function _towardLogged(current, ex, dir, generic) {
  if (!isEnabled('dp_steps_follow_logged_v1') || !Number.isFinite(current) || typeof ex !== 'string') return generic;
  const r = loggedRungs(ex);
  if (!r || r.length < 2 || current < r[0] - 1e-9 || current > r[r.length - 1] + 1e-9) return generic;
  const mine = dir > 0 ? r.find((w) => w > current + 1e-9) : [...r].reverse().find((w) => w < current - 1e-9);
  if (mine === undefined) return generic;
  const tol = Math.min(2.5, 0.04 * Math.max(current, mine));
  const genericMoves = dir > 0 ? generic > current + 1e-9 : generic < current - 1e-9;
  if (!genericMoves || Math.abs(generic - mine) <= tol) return mine;
  return Math.abs(generic - current) < Math.abs(mine - current) ? generic : mine;
}

function _loggedStep(current, ex, dir) {
  if (dir < 0 || !isEnabled('dp_steps_follow_logged_v1') || !Number.isFinite(current) || typeof ex !== 'string') return null;
  const r = loggedRungs(ex);
  if (!r || r.length < 2 || current < r[r.length - 1] - 1e-9) return null;
  const st = rungStep(r);
  if (!(st > 0)) return null;
  // A real rung of the station type closer than his increment wins (Flat Chest Press
  // 70 → the 75 plate step, not his 60→70 gap of 10).
  const grid = _typeGrid(ex).find((w) => w > current + 1e-9);
  return grid !== undefined ? Math.min(current + st, grid) : current + st;
}

// ── dp_refused_rungs_v1 (founder 2026-11-17: "pe aparatul de reverse pec deck nu exista
// 45kg cat recomanda andura") — a rung he stepped past is not on his machine
// (dp/loggedRungs refusedRungs). Applied at the OUTPUT of every step + snap, so it holds
// whichever ladder produced the rung (gym stack, logged rungs, a top-of-grid
// extrapolation). The legacy-row inference replays the RAW ease (the guard below keeps
// the lookup from filtering itself).
let _readingRefused = false;
/** @param {string} ex @returns {number[]} */
function _refused(ex) {
  if (_readingRefused || typeof ex !== 'string') return [];
  _readingRefused = true;
  try {
    const ease = (/** @type {number} */ w) => _prevWeightGym(w, ex);
    if (!isEnabled('dp_refused_same_visit_v1')) return refusedRungs(ex, ease);
    // Only this gym's visits; the stack he entered for this lift's own station is a fact.
    const gid = scopedGymId();
    const refused = refusedRungs(ex, ease, gid ?? soleGymId(), !gid);
    if (!refused.length) return refused;
    const type = /** @type {Record<string, string>} */ (EXERCISE_EQUIPMENT_MAP)[ex];
    const entered = _legStationSteps(ex) ?? (type ? activeGymStepsForType(type) : null);
    return entered ? refused.filter((r) => !entered.some((s) => Math.abs(s - r) <= 0.5)) : refused;
  } finally {
    _readingRefused = false;
  }
}
/** @param {number} w @param {string} ex */
function _isRefused(w, ex) {
  if (!Number.isFinite(w)) return false;
  return _refused(ex).some((r) => Math.abs(r - w) <= 0.5);
}
/** Keep stepping the same way while the rung is refused (bounded; a stuck step stops).
 *  @param {number} r @param {string} ex @param {(c:number, e:string)=>number} step @param {1|-1} dir */
function _pastRefused(r, ex, step, dir) {
  for (let i = 0; i < 8 && _isRefused(r, ex); i++) {
    const n = step(r, ex);
    if (dir < 0 ? !(n < r) : !(n > r)) break;
    r = n;
  }
  return r;
}

/**
 * dp_station_ladder_v1 (founder 2026-12-11) — the one ladder the snap AND the steps read
 * (dp/stationLadder.js), without the rungs he refused. Null → the older chain decides.
 * @param {string} ex
 */
function _stationLadder(ex) {
  if (!isEnabled('dp_station_ladder_v1') || typeof ex !== 'string' || !ex) return null;
  if (getEquipmentType(ex) === 'bodyweight_added') return null;
  const exMap = /** @type {Record<string, string>} */ (EXERCISE_EQUIPMENT_MAP);
  const stack = _gymStationSteps(ex);
  // dp_gym_scoped_rungs_v1 — the measured stack joins only the loads logged at THIS gym.
  const gid = stack && isEnabled('dp_gym_scoped_rungs_v1') ? scopedGymId() : null;
  // dp_gym_deleted_rows_v1 (Codex fix-review 12-16 ww #7) — one gym left: not a deleted gym's loads.
  const sole = stack && !gid ? soleGymId() : null;
  // dp_gym_own_loads_v1 — and whether the stack is his station is judged on them too.
  const here = (/** @type {{own: number[], used: number[]}} */ r) => (isEnabled('dp_gym_own_loads_v1') ? r : { used: r.used });
  const l = buildStationLadder({
    ...recentLoads(ex),
    ...(gid ? here(recentLoads(ex, gid)) : {}),
    ...(sole ? here(recentLoads(ex, sole, true)) : {}),
    stack,
    stackIsGuess: !(_legStationSteps(ex) || (exMap[ex] && activeGymStepsForType(exMap[ex]))),
    // The pec-deck list is the pulley's pins cut off at 59, below what both of them press.
    grid: getEquipmentType(ex) === 'pec_deck' ? EQUIPMENT_WEIGHTS.matrix_cable : _typeGrid(ex),
    everyRung: _everyDumbbell(getEquipmentType(ex)),
    plates: getExerciseMetadata(ex)?.equipment_type === 'barbell' || /smith|plate-loaded|leg press/i.test(ex),
  });
  return l && { ...l, rungs: withoutRefused(l.rungs, _refused(ex)) };
}

/** The hard-coded grid of the lift's station type (no learned refinement — that may be
 *  an old gym's). @param {string} ex @returns {number[]} */
function _typeGrid(ex) {
  return _gridFor(ex) || [];
}

/**
 * ACTIVE-GYM ladder for a lift's equipment type — the user's MEASURED "Sala mea"
 * rungs (>= 2) for THIS station on their active gym, when dp_gym_ladder_steps_v1 is
 * ON. Returns the ascending rung array, else null (caller falls back to the generic
 * ladder → byte-identical). The compose path already snaps a rec via
 * roundToEquipmentWeight's active-gym branch, but the IN-SESSION ease-back / override
 * steps (dp.checkInSessionAdjust → getPrev/NextWeightGym) bypassed that choke-point
 * and stepped on the FINE learned/generic ladder → surfaced off-stack loads (Daniel
 * live 2026-07-08: Cable Row 79 rated greu → "78 kg", a weight no real stack has).
 * @param {string} exerciseName
 * @returns {number[] | null}
 */
function _activeGymLadder(exerciseName) {
  if (!isEnabled('dp_gym_ladder_steps_v1') || typeof exerciseName !== 'string' || !exerciseName) return null;
  const steps = _gymStationSteps(exerciseName);
  return Array.isArray(steps) && steps.length >= 2 ? steps : null;
}

/** getNextWeight that steps on the ACTIVE-GYM ladder when one exists, else
 *  byte-identical getNextWeight. Above the top rung clamps to it (no extrapolation —
 *  the machine has no higher pin). @param {number} current @param {string} exerciseName */
export function getNextWeightGym(current, exerciseName) {
  return _pastRefused(_nextWeightGym(current, exerciseName), exerciseName, _nextWeightGym, 1);
}

/** @param {number} current @param {string} exerciseName */
function _nextWeightGym(current, exerciseName) {
  const l = _stationLadder(exerciseName);
  if (l) return ladderNext(l, current);
  const gym = _activeGymLadder(exerciseName);
  if (!gym) return _nextWeight(current, exerciseName);
  const idx = gym.findIndex((w) => w > current);
  return idx === -1 ? (gym[gym.length - 1] ?? current) : gym[idx];
}

/** getPrevWeight that steps on the ACTIVE-GYM ladder when one exists, else
 *  byte-identical getPrevWeight. Largest rung strictly below current; at/under the
 *  floor holds the floor. @param {number} current @param {string} exerciseName */
export function getPrevWeightGym(current, exerciseName) {
  return _pastRefused(_prevWeightGym(current, exerciseName), exerciseName, _prevWeightGym, -1);
}

/** @param {number} current @param {string} exerciseName */
function _prevWeightGym(current, exerciseName) {
  const l = _stationLadder(exerciseName);
  if (l) return ladderPrev(l, current);
  const gym = _activeGymLadder(exerciseName);
  if (!gym) return _prevWeight(current, exerciseName);
  let prev = gym[0];
  for (const w of gym) { if (w < current) prev = w; else break; }
  return prev;
}

/**
 * @param {number} weight
 * @param {string} exerciseName
 * @param {{ladderAware?:boolean, curatedSteps?:ReadonlyArray<number>}} [ctx]
 *   OPTIONAL ladder-aware path. OMITTED → byte-identical legacy (the generic
 *   reduce below) — every existing caller + test is unaffected. When provided AND
 *   the dp_equipment_ladder_v1 flag is on, the weight is snapped to the user's
 *   LEARNED per-machine template (matched from their logged loads) — or a photo-
 *   curated ladder (ctx.curatedSteps, future seam, wins) — with this generic
 *   rounding as the GUARANTEED fallback (curated > matched > generic, never
 *   regresses). With no learned/curated ladder this returns the generic result
 *   too, so it is safe to always pass ctx once wired.
 */
export function roundToEquipmentWeight(weight, exerciseName, ctx) {
  const snapped = _roundToEquipmentWeight(weight, exerciseName, ctx);
  if (!_isRefused(snapped, exerciseName)) return snapped;
  // A refused rung is not on his machine: the nearer real neighbour (a tie → the lighter).
  const lo = getPrevWeightGym(snapped, exerciseName);
  const hi = getNextWeightGym(snapped, exerciseName);
  const okLo = lo < snapped && !_isRefused(lo, exerciseName);
  const okHi = hi > snapped && !_isRefused(hi, exerciseName);
  if (okLo && okHi) return Math.abs(hi - weight) < Math.abs(lo - weight) ? hi : lo;
  return okLo ? lo : okHi ? hi : snapped;
}

/**
 * The loads he set at THIS gym: 2+ gyms → only its rows (dp_gym_scoped_rungs_v1); one gym
 * left → without a deleted gym's rows (dp_gym_deleted_rows_v1); else `used`.
 * @param {string} ex @param {number[]} used @returns {number[]}
 */
function _usedHere(ex, used) {
  const gid = isEnabled('dp_gym_scoped_rungs_v1') ? scopedGymId() : null;
  if (gid) return usedLoads(ex, gid);
  const sole = soleGymId();
  return sole ? usedLoads(ex, sole, true) : used;
}

/**
 * dp_stack_top_v1 — he works at the end of the generic list or past it: the step after it is
 * not snapped back onto its last rung. Null → the list decides.
 * @param {number} weight @param {number[]} list @param {number[]|null} used @returns {number|null}
 */
function _pastListEnd(weight, list, used) {
  const top = list[list.length - 1] ?? 0;
  const step = top - (list[list.length - 2] ?? top);
  if (!(step > 0) || !(weight > top + step / 2) || !used?.some((w) => w >= top) || !isEnabled('dp_stack_top_v1')) return null;
  return top + Math.round((weight - top) / step) * step;
}

/**
 * dp_stack_top_v1 — the heaviest load of this lift's station at the active gym, only when he
 * entered that stack for it; 0 = not known. @param {string} ex @returns {number}
 */
export function enteredStackTop(ex) {
  const type = /** @type {Record<string, string>} */ (EXERCISE_EQUIPMENT_MAP)[ex];
  if (type === 'bodyweight_added') return 0;
  const steps = _legStationSteps(ex) ?? (type ? activeGymStepsForType(type) : null);
  if (!steps || steps.length < 2) return 0;
  return Math.max(...(_stationLadder(ex)?.rungs ?? steps));
}

/** @param {number} weight @param {string} exerciseName @param {{ladderAware?:boolean, curatedSteps?:ReadonlyArray<number>}} [ctx] */
function _roundToEquipmentWeight(weight, exerciseName, ctx) {
  const ladder = Number.isFinite(weight) ? _stationLadder(exerciseName) : null;
  if (ladder) return ladderSnap(ladder, weight);
  // dp_logged_loads_sacred_v1 — a load he set >= 2x on this exercise in 90 days is a
  // real rung of the machine he uses: never snapped away, by any ladder (dp/loggedRungs).
  const used = isEnabled('dp_logged_loads_sacred_v1') && Number.isFinite(weight) && typeof exerciseName === 'string'
    ? usedLoads(exerciseName) : null;
  // dp_gym_deleted_rows_v1 (Codex fix-review 12-16 ww #7) — on a station this gym measured,
  // only the loads logged here are sacred (as in the measured-stack branch below).
  const usedHereSacred = used && isEnabled('dp_gym_deleted_rows_v1') && isEnabled('dp_active_gym_ladder_v1')
    && _gymStationSteps(exerciseName) ? _usedHere(exerciseName, used) : used;
  const sacred = usedHereSacred ? usedHereSacred.find((w) => Math.abs(w - weight) < 1e-9) : undefined;
  if (sacred !== undefined) return sacred;
  const list = getList(exerciseName);
  const past = _pastListEnd(weight, list, used);
  if (past !== null && !_gymStationSteps(exerciseName)) return past;
  const generic = () => list.reduce((prev, curr) =>
    Math.abs(curr - weight) < Math.abs(prev - weight) ? curr : prev
  , list[0] ?? weight);
  // ACTIVE-GYM curated stack (dp_active_gym_ladder_v1, per-gym "Sala mea" 2026-07-02) —
  // the user's MEASURED rungs for THIS station on their ACTIVE gym WIN outright over the
  // learned ladder + founder seed + generic (ground truth, not inference), so a rec snaps
  // to a REAL rung from session ONE at a new gym (no learning lag, no old-gym pollution).
  // No active gym / no stack for this station / flag off / no dp-gyms data / bad input →
  // falls through → byte-identical. Highest precedence — applies to BOTH the ctx + no-ctx
  // paths.
  if (isEnabled('dp_active_gym_ladder_v1') && Number.isFinite(weight)) {
    const gymSteps = _gymStationSteps(exerciseName);
    if (gymSteps) {
      const usedHere = used ? _usedHere(exerciseName, used) : used;
      return _nearestRung(weight, usedHere && usedHere.length
        ? [...new Set([...gymSteps, ...usedHere])].sort((a, b) => a - b) : gymSteps);
    }
  }
  // LOGGED RUNGS (dp_logged_rungs_snap_v1, dp/loggedRungs.js) — no measured stack for
  // this station → the loads the user actually sets on it are the ground truth. Inside
  // his used range: nearest logged rung. Above it: the legacy chain decides, but may
  // never clamp BELOW a load he uses (a stale ladder top). Below it / < 2 distinct
  // loads / flag off → legacy chain (byte-identical).
  const rungs = isEnabled('dp_logged_rungs_snap_v1') && Number.isFinite(weight) && typeof exerciseName === 'string'
    ? loggedRungs(exerciseName) : null;
  const legacy = _legacyRound(weight, exerciseName, ctx, generic);
  if (rungs) {
    const lo = rungs[0];
    const hi = rungs[rungs.length - 1];
    // dp_steps_follow_logged_v1 — outside his range the old chain fell onto a ladder
    // learned at his OLD gym (Machine Shoulder Press 65 → 66, M Torture 65 → 67, RPD
    // 64 → 66): continue HIS machine's increment from his top/bottom rung instead.
    const st = isEnabled('dp_steps_follow_logged_v1') ? rungStep(rungs) : 0;
    if (st > 0 && weight > hi) {
      const ext = [];
      for (let k = 1; hi + (k - 1) * st <= weight + st; k++) ext.push(hi + k * st);
      return _nearestRung(weight, [hi, ...ext, ..._typeGrid(exerciseName).filter((w) => w > hi)].sort((a, b) => a - b));
    }
    if (weight < lo && _everyDumbbell(getEquipmentType(exerciseName))) return _nearestRung(weight, [...list.filter((w) => w < lo), lo]);
    if (st > 0 && weight < lo - st / 2) return Math.max(st, lo - Math.round((lo - weight) / st) * st);
    // Above his range: the chain may go up, never clamp below a load he uses.
    if (weight > hi) return Math.max(legacy, hi);
    // Half the finest gap under his lightest still belongs to it (72.5 → his 75).
    let minGap = Infinity;
    for (let i = 1; i < rungs.length; i++) minGap = Math.min(minGap, rungs[i] - rungs[i - 1]);
    if (weight >= lo - (Number.isFinite(minGap) ? minGap / 2 : 0)) {
      // His logged load wins when it is (almost) as close as the chain's guess — 61 → 60,
      // 42 → 41, a stale 42-clamp → 50 — but a real intermediate step the chain offers
      // (75 between his 60 and 80) is kept, so an ease or a climb never bounces back.
      const near = _nearestRung(weight, rungs);
      const tol = Math.min(2.5, 0.04 * weight);
      return Math.abs(near - weight) <= Math.abs(legacy - weight) + tol ? near : legacy;
    }
  }
  // One recent load only (no rung pair): his load + the type's grid, not an old-gym ladder.
  if (!rungs && used && used.length && isEnabled('dp_steps_follow_logged_v1')) {
    return _nearestRung(weight, [...new Set([...list, ...used])].sort((a, b) => a - b));
  }
  return legacy;
}

/** The pre-logged-rungs snap chain (learned ladder → founder seed → template/generic). */
function _legacyRound(weight, exerciseName, ctx, generic) {
  // Back-compat: no ctx → legacy generic rounding. PRECEDENCE (founder goal 2026-06-12):
  //   per-user learned ladder (_snapToUserLadder, dp_user_ladder_v1) — THIS user's real
  //   rungs from THEIR own logs — wins, THEN the founder's measured stack as a cold-start
  //   SEED (_snapToRealStack, dp_real_ladder_snap_v1). So a different gym snaps to ITS
  //   rungs once it has trusted data; with none, the founder seed / generic is unchanged.
  //   Both flags OFF → byte-identical generic rounding. This is the LIVE compose-path
  //   call site (scheduleAdapterAggregate.compose.ts passes no ctx).
  if (!ctx || !ctx.ladderAware || !isEnabled('dp_equipment_ladder_v1')) {
    return _snapToUserLadder(weight, exerciseName, _snapToRealStack(weight, exerciseName, generic()));
  }
  // Ladder-aware: snapToLadder applies curated > matched-template precedence and
  // falls back to `generic` itself when the user has no learned/curated ladder. The
  // per-user LEARNED-from-logs ladder snaps OVER the matched template + the founder
  // seed; the founder's measured stack stays the seed under it — flag OFF →
  // snapToLadder/real-stack results unchanged (byte-identical).
  return _snapToUserLadder(
    weight,
    exerciseName,
    _snapToRealStack(weight, exerciseName, snapToLadder(exerciseName, weight, generic, ctx.curatedSteps)),
  );
}

/**
 * A leg machine no list names loads like the listed ones of its movement: a 45-degree leg press
 * stopped at the 80 kg of a pulldown stack. The others keep that stack: on the chest machines its
 * end holds back a start that is already too heavy too often.
 * @param {string} ex @returns {string}
 */
function _machineStation(ex) {
  if (/calf raise/i.test(ex)) return 'calf_machine';
  if (/leg press/i.test(ex)) return 'leg_press_plates';
  return /hack squat|belt squat|^smith (?!.*split).*(squat|deadlift|rdl|hip thrust)/i.test(ex) ? 'leg_machine_heavy' : 'bailib_stack';
}

/** @param {string} exerciseName */
export function getEquipmentType(exerciseName) {
  const exMap = /** @type {Record<string, string>} */ (EXERCISE_EQUIPMENT_MAP);
  const mapped = exMap[exerciseName];
  if (mapped) return mapped;
  // A plate on the chest or behind the neck: from 2.5 kg, not the 5 kg pins of a lat stack.
  if (takesPlate(exerciseName) && bodyweightFraction(exerciseName) === 0 && isEnabled('dp_added_plate_v1')) return 'bodyweight_added';
  // dp_unmapped_by_library_v1 (founder audit 2026-10-09: DB Wrist Curl 14 → 11) — an
  // unmapped name fell to 'bailib_stack', so a dumbbell or barbell lift snapped onto the
  // cable stack. Use the library's own equipment tag for those two; the rest unchanged.
  if (isEnabled('dp_unmapped_by_library_v1')) {
    const eq = getExerciseMetadata(exerciseName)?.equipment_type;
    if (eq === 'dumbbell') return 'dumbbell';
    if (eq === 'barbell') return 'barbell_plates';
    // A cable lift that is not a pulldown / row hangs on the pulley tower, not on the
    // lat stack (Cable Triceps Kickback Rope: 27 eased to 18 past the 23 pin).
    if (eq === 'machine' && isEnabled('dp_ordinary_gym_lists_v1')) return _machineStation(exerciseName);
    if (eq === 'cable' && isEnabled('dp_station_ladder_v1') && !/pulldown|row/i.test(exerciseName)) return 'matrix_cable';
  }
  return 'bailib_stack';
}


// Legacy EXERCISE_EQUIPMENT_TYPE alias (used nowhere currently, kept for safety)
export const EXERCISE_EQUIPMENT_TYPE = Object.fromEntries(
  Object.entries(EXERCISE_EQUIPMENT_MAP).map(([ex, t]) => [ex, t])
);
