// What a corrected set may hold, per kind of exercise (live session + Istoric).
import { describe, it, expect } from 'vitest';
import { readSetEdit } from '../../lib/setEdit';
import { t } from '../../../i18n/index.js';

const loaded = { exercise: 'Leg Press', loggedKg: 100 };
const pullUp = { exercise: 'Pull-up', loggedKg: 60 };

describe('readSetEdit', () => {
  it('a loaded lift needs a weight; an emptied field is not a zero', () => {
    for (const kg of ['0', '', ' ', '-5', '501', 'abc']) expect(readSetEdit(kg, '8', loaded)).toEqual({ error: t('setLog.kgError') });
    expect(readSetEdit('102,5', '8', loaded)).toEqual({ kg: 102.5, reps: 8 });
  });

  it('a bodyweight lift may hold 0 kg, but not an empty weight', () => {
    expect(readSetEdit('0', '8', pullUp)).toEqual({ kg: 0, reps: 8 });
    expect(readSetEdit('', '8', pullUp)).toEqual({ error: t('setLog.kgErrorBodyweight') });
  });

  it('0, empty, fractional or absurd reps are refused on both', () => {
    for (const set of [loaded, pullUp]) {
      for (const reps of ['0', '', '7.5', '101']) expect(readSetEdit('20', reps, set)).toEqual({ error: t('setLog.repsError') });
    }
  });

  it('a weight left as it was logged passes, so the reps of an old 0 kg row can be fixed', () => {
    expect(readSetEdit('0', '9', { exercise: 'Leg Press', loggedKg: 0 })).toEqual({ kg: 0, reps: 9 });
  });
});
