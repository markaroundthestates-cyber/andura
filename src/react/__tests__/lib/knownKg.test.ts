// The kg on a row of the swap list: his own last one, or nothing.
import { beforeEach, describe, expect, it } from 'vitest';
import { knownKgText } from '../../lib/knownKg';
import { DB } from '../../../db.js';
import { setLocale } from '../../../i18n/index.js';

const DAY = 86_400_000;
/** One session: its sets in kg, `days` ago. */
const day = (ex: string, days: number, kgs: number[]) => {
  const session = Date.now() - days * DAY;
  return kgs.map((w, i) => ({ ex, w, reps: 10, rpe: 7.5, ts: session + i * 180_000, session, set: i + 1 }));
};

describe('knownKgText', () => {
  beforeEach(() => { localStorage.clear(); setLocale('ro'); });

  it('the heaviest set of the last day, not an older record', () => {
    DB.set('logs', [...day('Leg Press', 9, [140, 150]), ...day('Leg Press', 3, [120, 130, 125])]);
    expect(knownKgText('Leg Press')).toBe('Ultima data 130 kg');
    setLocale('en');
    expect(knownKgText('Leg Press')).toBe('Last time 130 kg');
  });
  it('dumbbells per hand; on an assisted lift the least help', () => {
    DB.set('logs', [...day('Incline DB Press', 3, [22.5, 24]), ...day('Assisted Dip Machine', 3, [40, 35])]);
    expect(knownKgText('Incline DB Press')).toBe('Ultima data 24 kg/mana');
    expect(knownKgText('Assisted Dip Machine')).toBe('Ultima data 35 kg ajutor');
  });
  it('nothing on a lift he never did, even next to a similar one, nor on a bodyweight lift', () => {
    DB.set('logs', [...day('Incline DB Press', 3, [24]), ...day('Push-up', 3, [52])]);
    expect(knownKgText('Flat DB Press')).toBeNull();
    expect(knownKgText('Push-up')).toBeNull();
  });
});
