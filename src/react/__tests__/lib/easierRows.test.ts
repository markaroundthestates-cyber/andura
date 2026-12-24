// 0 reps on the lightest load: the easier lifts put first never include one that hurts him
// or one he excluded.
import { beforeEach, describe, expect, it } from 'vitest';
import { easierFirst } from '../../lib/easierRows';
import { recordZeroTry } from '../../../engine/dp/zeroTry.js';
import { pinPain } from '../../../engine/dp/painMemory.js';
import { DB } from '../../../db.js';
import { useOnboardingStore } from '../../stores/onboardingStore';

const names = (): string[] => easierFirst([], 'OHP', 0, ['OHP'], 3).map((r) => r.engineName);

describe('easierFirst', () => {
  beforeEach(() => {
    localStorage.clear();
    useOnboardingStore.setState((s) => ({ data: { ...s.data, equipmentProfile: [] } }));
    recordZeroTry('OHP', 20, Date.now());
  });

  it('puts the easier lift of the same movement first', () => {
    expect(names()).toContain('Machine Shoulder Press');
  });

  it('leaves out a lift marked as painful', () => {
    pinPain('Machine Shoulder Press', { region: 'shoulder' });
    expect(names()).not.toContain('Machine Shoulder Press');
  });

  it('leaves out an excluded lift', () => {
    DB.set('wv2-equipment-missing-exercises', ['Machine Shoulder Press']);
    expect(names()).not.toContain('Machine Shoulder Press');
  });

  it('leaves out a machine at a home with only a bar', () => {
    useOnboardingStore.setState((s) => ({ data: { ...s.data, equipmentProfile: ['barbell', 'bodyweight'] } }));
    expect(names()).not.toContain('Machine Shoulder Press');
  });
});
