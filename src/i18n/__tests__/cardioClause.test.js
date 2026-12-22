import { describe, it, expect } from 'vitest';
import en from '../en.json';

// The clause is used for every group a class touches, the core included.
describe('recent class clause', () => {
  it('does not name the legs, the group is already in the sentence', () => {
    expect(en.coachInsight.clause.recoveryCutAerobic).toContain('{group}');
    expect(en.coachInsight.clause.recoveryCutAerobic).not.toMatch(/legs/);
  });
});
