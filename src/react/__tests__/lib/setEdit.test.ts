// What a corrected set may hold, per kind of exercise (live session + Istoric).
import { describe, it, expect, beforeEach } from 'vitest';
import { readSetEdit } from '../../lib/setEdit';
import { t } from '../../../i18n/index.js';
import { DB } from '../../../db.js';

const loaded = { exercise: 'Leg Press', loggedKg: 100, loggedReps: 8 };
const pullUp = { exercise: 'Pull-up', loggedKg: 60, loggedReps: 8 };

beforeEach(() => localStorage.clear());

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
    expect(readSetEdit('0', '9', { exercise: 'Leg Press', loggedKg: 0, loggedReps: 8 })).toEqual({ kg: 0, reps: 9 });
  });

  describe('a typo is asked about, as when a set is logged (audit R5-095)', () => {
    const curl = { exercise: 'Cable Curl', loggedKg: 22.5, loggedReps: 10 };
    beforeEach(() => {
      DB.set('logs', [{ ex: 'Cable Curl', w: 22.5, kg: 22.5, reps: '10', set: 1, rpe: 7.5, ts: Date.now() - 3 * 86400000, session: 1 }]);
    });

    it('225 for 22.5: a question first, kept when saved again', () => {
      const first = readSetEdit('225', '10', curl);
      expect(first.error).toContain('225');
      expect(first.error).toContain(t('setLog.saveAgain'));
      expect(readSetEdit('225', '10', curl, first.error ?? null)).toEqual({ kg: 225, reps: 10 });
      // Another number is another question.
      expect(readSetEdit('250', '10', curl, first.error ?? null).error).toContain('250');
    });

    it('80 reps for 8 too; an ordinary correction passes at once', () => {
      expect(readSetEdit('22.5', '80', curl).error).toContain('80');
      expect(readSetEdit('25', '12', curl)).toEqual({ kg: 25, reps: 12 });
    });

    it('a number he did not touch is not asked about again', () => {
      expect(readSetEdit('225', '9', { ...curl, loggedKg: 225 })).toEqual({ kg: 225, reps: 9 });
      expect(readSetEdit('25', '60', { ...curl, loggedReps: 60 })).toEqual({ kg: 25, reps: 60 });
    });
  });
});
