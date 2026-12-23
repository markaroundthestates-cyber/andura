// Audit 12-20 sync-2: the profile sync keeps the newest completedAt, so every later edit
// (the goal from Progres or from the program-change screen) has to move it.
import { describe, it, expect, beforeEach } from 'vitest';
import { useOnboardingStore } from '../../stores/onboardingStore';

describe('onboardingStore edit clock', () => {
  beforeEach(() => { useOnboardingStore.getState().reset(); });

  it('a changed field after onboarding moves completedAt, also past a faster clock', () => {
    const ahead = Date.now() + 3_600_000;
    useOnboardingStore.setState({ completed: true, completedAt: ahead });
    useOnboardingStore.getState().setField('goal', 'masa');
    const at = useOnboardingStore.getState().completedAt!;
    expect(at).toBeGreaterThan(ahead);
    expect(at).toBeLessThanOrEqual(ahead + 1000);
  });

  it('the same value again, or the wizard itself, does not', () => {
    useOnboardingStore.getState().setField('goal', 'masa');
    expect(useOnboardingStore.getState().completedAt).toBeNull();
    useOnboardingStore.setState({ completed: true, completedAt: 5 });
    useOnboardingStore.getState().setField('goal', 'masa');
    expect(useOnboardingStore.getState().completedAt).toBe(5);
  });
});
