// Beginner month 2026-12-23: words a 65-year-old does not know, or an internal name, on screen.
import { describe, it, expect } from 'vitest';
import ro from '../ro.json';
import en from '../en.json';

const get = (o: unknown, path: string): string => String(path.split('.').reduce<unknown>((a, k) => (a as Record<string, unknown> | undefined)?.[k], o));
const PLAIN = [
  'onboarding.steps.2.desc', 'onboarding.steps.6.desc', 'onboarding.steps.7.desc', 'onboarding.steps.8.desc',
  'energyCheck.levels.normalHint', 'workout.preview.intensityBanner.normal', 'workout.preview.intensityBanner.deload',
  'workout.preview.emptyPlan.manual', 'coachRest.readinessSuffix', 'coachToday.decisionTrace.factor.readiness',
  'coachToday.decisionTrace.factor.deload', 'coachToday.decisionTrace.factor.focusPolicy', 'stats.streak', 'stats.ariaLabel',
  'readinessVerdictWidget.ariaLabel', 'deloadNotice.title', 'deloadNotice.bodyScheduled', 'deloadNotice.bodyReactive',
  'why.load.deload', 'coachInsight.clause.deload', 'workout.tempoCue.persona.marius', 'workout.tempoCue.cues.front_squat',
  'workout.tempoCue.cues.romanian_deadlift', 'postSummary.mariusDetail.heading', 'postSummary.mariusDetail.tonnage',
  'postSummary.mariusDetail.density', 'postSummary.mariusDetail.oneRMLabel', 'postSummary.prOneRMEstimate',
];
const JARGON = /TDEE|BMR|1RM|tonaj|tonnage|baseline|readiness|streak|deload|\blight\b|hamstring|marius|calibr|execute/i;

describe('texts in plain words', () => {
  it.each(PLAIN)('%s', (key) => {
    for (const bundle of [ro, en]) {
      expect(get(bundle, key)).not.toBe('undefined');
      expect(get(bundle, key)).not.toMatch(JARGON);
    }
  });
});
