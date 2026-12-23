// ══ EXERCISE DISPLAY — English engine key → user-facing display name + subtitle ═
// Exercise names are English in every language (founder 2026-12-22): what the machines and
// the gym say. The rest of the app stays Romanian, the setup line under the name included.
// The Romanian names live on for two things only: rows saved while the app showed them
// (savedLiftName) and search (liftMatches).
// The engine uses English names as CANONICAL IDs (PR records, alternatives, weight tables):
// the display name is applied at the React boundary and never written back as a key.
// NO_DIACRITICS_RULE (D-LEGACY-064).

import { EXERCISE_METADATA, getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { getCurrentLocale } from '../../i18n/index.js';
import { gymLabelFor } from '../../engine/dp/gymProfile.js';

export interface ExerciseDisplay {
  name: string;
  sub?: string;
}

// ── Display map (Wave C2 i18n) ─────────────────────────────────────────
// The engine canonical key IS the EN name (Bench Press,
// Lat Pulldown, Romanian Deadlift, etc.) — so for most exercises we just
// echo the engine name. The few entries below carry an EN subtitle so the
// row stays visually consistent with the RO display (which had `sub` for
// equipment/setup hints). Industry-standard fitness vocabulary (Fitbod /
// Strong / Hevy) — NO literal RO translations.
const EXERCISE_DISPLAY_EN: Readonly<Record<string, ExerciseDisplay>> = {
  // ── Push ────────────────────────────────────────────────────────────────
  'Incline DB Press': { name: 'Incline DB Press', sub: 'Dumbbells · 30° bench' },
  'Flat DB Press': { name: 'Flat DB Press', sub: 'Dumbbells · flat bench' },
  'DB Shoulder Press': { name: 'DB Shoulder Press', sub: 'Seated, dumbbells' },
  'Lateral Raises': { name: 'Lateral Raises', sub: 'Dumbbells' },
  'Lateral Raises (cable)': { name: 'Lateral Raises', sub: 'Cable' },
  'Incline DB Press pump': { name: 'Incline DB Press', sub: 'Dumbbells · pump sets' },
  'Flat Barbell Bench': { name: 'Bench Press', sub: 'Barbell' },
  'Pec Deck': { name: 'Pec Deck', sub: 'Machine fly' },
  'Pec Deck / Cable Fly': { name: 'Chest Fly', sub: 'Pec deck / cable' },
  'Cable Fly': { name: 'Cable Fly', sub: 'Cable' },
  'Overhead Triceps': { name: 'Overhead Triceps Extension', sub: 'Cable' },
  'Pushdown': { name: 'Triceps Pushdown', sub: 'Cable, close grip' },

  // ── Pull ────────────────────────────────────────────────────────────────
  'Lat Pulldown': { name: 'Lat Pulldown', sub: 'Cable machine' },
  'Cable Row': { name: 'Cable Row', sub: 'Cable machine' },
  'Chest-Supported Row': { name: 'Chest-Supported Row', sub: 'Machine' },
  'Face Pulls': { name: 'Face Pull', sub: 'Cable' },
  'Bayesian Curl': { name: 'Bayesian Curl', sub: 'Cable · behind body' },
  'Incline DB Curl': { name: 'Incline DB Curl', sub: 'Incline bench' },
  'Cable Curl': { name: 'Cable Curl', sub: 'Cable' },
  'Preacher Curl': { name: 'Preacher Curl', sub: 'Preacher bench' },
  'EZ-bar Preacher Curl': { name: 'EZ-Bar Preacher Curl', sub: 'Preacher bench' },
  'DB Preacher Curl': { name: 'DB Preacher Curl', sub: 'Preacher bench' },
  'Machine Preacher Curl': { name: 'Machine Preacher Curl', sub: 'Preacher machine' },
  'Cable Preacher Curl': { name: 'Cable Preacher Curl', sub: 'Cable · preacher bench' },
  'Cheat Curl Barbell': { name: 'Cheat Curl', sub: 'Barbell · momentum allowed' },
  'Hammer Curl': { name: 'Hammer Curl', sub: 'Dumbbells · neutral grip' },
  'Rear Delt Fly': { name: 'Rear Delt Fly', sub: 'Machine fly' },
  'Rear Delt Cable': { name: 'Rear Delt Fly', sub: 'Cable' },

  // ── Legs ──────────────────────────────────────────────────────────────────
  'Leg Press': { name: 'Leg Press', sub: 'Machine' },
  'Leg Extension': { name: 'Leg Extension', sub: 'Machine' },
  'Leg Curl': { name: 'Leg Curl', sub: 'Machine' },
  'Romanian Deadlift': { name: 'Romanian Deadlift', sub: 'Barbell' },
  'Calf Raise': { name: 'Calf Raise', sub: 'Machine' },
  'Calf Raises': { name: 'Calf Raise', sub: 'Machine' },
};

/** The setup line in Romanian; the name above it is the English one. */
const SUB_RO: Readonly<Record<string, string>> = {
  'Incline DB Press': 'Cu gantere · banca 30°',
  'Flat DB Press': 'Cu gantere · banca plana',
  'DB Shoulder Press': 'Cu gantere',
  'Lateral Raises': 'Cu gantere',
  'Lateral Raises (cable)': 'La cablu',
  'Incline DB Press pump': 'Cu gantere · serii pump',
  'Flat Barbell Bench': 'Cu bara',
  'Pec Deck': 'Aparat pec deck',
  'Pec Deck / Cable Fly': 'Pec deck / cablu',
  'Cable Fly': 'Cablu',
  'Overhead Triceps': 'Cablu',
  'Pushdown': 'Cablu, priza ingusta',
  'Lat Pulldown': 'Aparat cu cablu',
  'Cable Row': 'Aparat cu cablu',
  'Chest-Supported Row': 'Aparat',
  'Face Pulls': 'Cablu',
  'Bayesian Curl': 'Cablu · spate',
  'Incline DB Curl': 'Banca inclinata',
  'Cable Curl': 'Cablu',
  'Preacher Curl': 'Banca Scott',
  'EZ-bar Preacher Curl': 'Banca Scott',
  'DB Preacher Curl': 'Banca Scott',
  'Machine Preacher Curl': 'Aparat',
  'Cable Preacher Curl': 'Cablu · banca Scott',
  'Cheat Curl Barbell': 'Cu bara · momentum permis',
  'Hammer Curl': 'Cu gantere · priza neutra',
  'Rear Delt Fly': 'Aparat pec deck',
  'Rear Delt Cable': 'Cablu',
  'Leg Press': 'Aparat',
  'Leg Extension': 'Aparat picioare',
  'Leg Curl': 'Aparat picioare',
  'Romanian Deadlift': 'Cu bara',
  'Calf Raise': 'Aparat gambe',
  'Calf Raises': 'Aparat gambe',
};

/** Hand-tuned Romanian names the app showed until 2026-12-22, beside the library's `nameRo`. */
const PAST_RO_NAMES: Readonly<Record<string, string>> = {
  'Incline DB Press': 'Impins inclinat',
  'Flat DB Press': 'Impins din piept',
  'DB Shoulder Press': 'Impins militar sezand',
  'Lateral Raises': 'Ridicari laterale',
  'Lateral Raises (cable)': 'Ridicari laterale',
  'Incline DB Press pump': 'Impins inclinat',
  'Flat Barbell Bench': 'Impins din piept',
  'Pec Deck / Cable Fly': 'Fluturari',
  'Cable Fly': 'Fluturari la cablu',
  'Overhead Triceps': 'Extensii triceps peste cap',
  'Pushdown': 'Extensii triceps la cablu',
  'Cable Row': 'Ramat la cablu',
  'Chest-Supported Row': 'Ramat cu piept sprijinit',
  'Bayesian Curl': 'Curl la cablu',
  'Incline DB Curl': 'Curl inclinat cu gantere',
  'Cable Curl': 'Curl la cablu',
  'Preacher Curl': 'Curl la pupitru',
  'EZ-bar Preacher Curl': 'Curl la pupitru cu bara EZ',
  'DB Preacher Curl': 'Curl la pupitru cu gantere',
  'Machine Preacher Curl': 'Curl la pupitru la aparat',
  'Cable Preacher Curl': 'Curl la pupitru la cablu',
  'Cheat Curl Barbell': 'Cheat curl cu bara',
  'Rear Delt Fly': 'Fluturari deltoid posterior',
  'Rear Delt Cable': 'Fluturari deltoid posterior',
  'Leg Press': 'Presa de picioare',
  'Leg Extension': 'Extensii cvadriceps',
  'Leg Curl': 'Flexii femurale',
  'Calf Raise': 'Ridicari pe varfuri',
  'Calf Raises': 'Ridicari pe varfuri',
};

/**
 * Map an engine exercise name (English canonical key) to its display form:
 *   1. EXERCISE_DISPLAY_EN — ~30 curated names with a setup line (Romanian under RO);
 *   2. library `nameEn`;
 *   3. the engine name itself — already English, safe to render raw.
 */
export function toExerciseDisplay(engineName: string): ExerciseDisplay {
  const base = libraryDisplay(engineName);
  // The active gym's own name for the machine ("Sala mea"); the library name goes under it.
  const label = gymLabelFor(engineName);
  return label ? { name: label, sub: base.name } : base;
}

/** The library's name, whatever the gym calls the machine. */
export function libraryDisplay(engineName: string): ExerciseDisplay {
  const curated = EXERCISE_DISPLAY_EN[engineName];
  if (curated) return getCurrentLocale() === 'ro' ? { ...curated, sub: SUB_RO[engineName]! } : curated;
  return { name: getExerciseMetadata(engineName).nameEn || engineName };
}

let pastNames: Map<string, string> | null = null;
/** Romanian name → engine key, for every name the app ever showed. */
function pastRomanianNames(): Map<string, string> {
  if (!pastNames) {
    pastNames = new Map();
    for (const [key, meta] of Object.entries(EXERCISE_METADATA)) {
      const ro = (meta as { nameRo?: string }).nameRo;
      if (ro && ro !== key && !(ro in EXERCISE_METADATA) && !pastNames.has(ro)) pastNames.set(ro, key);
    }
    for (const [key, ro] of Object.entries(PAST_RO_NAMES)) if (!pastNames.has(ro)) pastNames.set(ro, key);
  }
  return pastNames;
}

/** The name on a saved session's exercise: a Romanian one, saved before 2026-12-22, comes
 *  back in English; anything else (the gym's own name for the machine included) stays. */
export function savedLiftName(saved: string, engineName?: string | null): string {
  const key = pastRomanianNames().get(saved);
  if (!key) return saved;
  return libraryDisplay(engineName && engineName !== saved ? engineName : key).name;
}

const plain = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Every word typed is in the text: with or without diacritics, in any order, one or many
 *  ("genuflexiune" finds "Genuflexiuni"). */
export function textMatches(text: string, query: string): boolean {
  const words = plain(query).split(/[\s-]+/).filter(Boolean).map((w) => (w.length > 5 ? w.replace(/[aeiu]$/, '') : w));
  return words.every((w) => plain(text).includes(w));
}

/** Search: by the shown name, the engine name or the Romanian one ("flexii" finds the curls). */
export function liftMatches(engineName: string, query: string): boolean {
  return [toExerciseDisplay(engineName).name, engineName, PAST_RO_NAMES[engineName], getExerciseMetadata(engineName).nameRo]
    .some((n) => typeof n === 'string' && textMatches(n, query));
}

// ── Per-hand load labeling (Daniel 2026-06-12, din auditul extern) ──────────
// Dumbbell loads are PER HAND end-to-end (engine seeds, logs, ladder obs all
// use the value the user enters per dumbbell). The UI must SAY so — "25 kg" on
// a DB row reads as total and "the engine looks drunk at dumbbells". Pure
// metadata read; bodyweight rows never call this (no external load to label).
export function isPerHandLoad(engineName: string): boolean {
  return getExerciseMetadata(engineName).equipment_type === 'dumbbell';
}
