// Founder 2026-12-22: exercise names are English in every language ("flexii ciocan" and
// "trageri la frunte" are gone). The guarantee: every lift, on the one path all screens use.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EXERCISE_METADATA } from '../../../engine/exerciseLibrary.js';
import { setLocale } from '../../../i18n/index.js';
import ro from '../../../i18n/ro.json';
import { libraryDisplay, liftMatches, savedLiftName, toExerciseDisplay } from '../../lib/exerciseDisplay';

const LIFTS = Object.keys(EXERCISE_METADATA);
const ROMANIAN = /\b(flexi[ie]|impins|trager[ie]|ramat|fluturar[ie]|genuflexiun[ie]|indreptar[ie]|fandar[ie]|extensi[ie]|ridicar[ie]|tractiun[ie]|presa|abdomene|flotar[ie]|plansa|cu|la|si|pe|din|bara|gantere|cablu|aparat|priza|sezand|culcat|inclinat|ciocan|pupitru)\b/i;

describe('exercise names under Romanian', () => {
  beforeEach(() => setLocale('ro'));
  afterEach(() => setLocale('en'));

  it('every lift of the library has the same English name as under English', () => {
    const shown = LIFTS.map((l) => libraryDisplay(l).name);
    setLocale('en');
    expect(shown).toEqual(LIFTS.map((l) => libraryDisplay(l).name));
  });

  it('no name carries a Romanian word', () => {
    expect(LIFTS.map((l) => toExerciseDisplay(l).name).filter((n) => ROMANIAN.test(n))).toEqual([]);
    expect(Object.values(ro.workout.preview.fallbackExercises).filter((n) => ROMANIAN.test(n))).toEqual([]);
  });

  it('the setup line stays Romanian', () => {
    expect(toExerciseDisplay('Hammer Curl')).toEqual({ name: 'Hammer Curl', sub: 'Cu gantere · priza neutra' });
  });

  it('a session saved with the Romanian name shows the English one', () => {
    expect(savedLiftName('Ramat la cablu', 'Cable Row')).toBe('Cable Row');
    expect(savedLiftName('Flexii femurale')).toBe('Leg Curl');
    for (const l of LIFTS) {
      const past = (EXERCISE_METADATA as Record<string, { nameRo?: string }>)[l]?.nameRo;
      if (past) expect(ROMANIAN.test(savedLiftName(past, l))).toBe(false);
    }
  });

  it("the gym's own name for a machine stays as saved", () => {
    expect(savedLiftName('M-Torture Pec Deck', 'Pec Deck / Cable Fly')).toBe('M-Torture Pec Deck');
  });

  it('the Romanian words still find the lift', () => {
    expect(LIFTS.filter((l) => liftMatches(l, 'ciocan')).length).toBeGreaterThan(0);
    expect(liftMatches('Leg Press', 'presa')).toBe(true);
    expect(liftMatches('Leg Press', 'ciocan')).toBe(false);
  });
});
