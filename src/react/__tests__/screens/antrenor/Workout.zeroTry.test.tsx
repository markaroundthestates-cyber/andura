// dp_zero_reps_v1 in the live workout: 0 reps confirmed = the same set again, lighter, at once.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const ex = (id: string, name: string, engineName: string, extra: Record<string, unknown> = {}) =>
  ({ id, name, engineName, sets: 3, targetReps: 10, targetKg: 60, restSec: 90, ...extra });
const PLAN = {
  workoutTitle: 'Pull', exerciseCount: 2, estimatedDuration: 50, intensityMod: 'normal' as const, volumeKg: 5000,
  exercises: [ex('a', 'Lat Pulldown', 'Lat Pulldown'), ex('b', 'Impins inclinat', 'Incline DB Press', { targetKg: 22 })],
};
vi.mock('../../../lib/engineWrappers', async () => ({
  ...(await vi.importActual<typeof import('../../../lib/engineWrappers')>('../../../lib/engineWrappers')),
  getTodayWorkout: vi.fn(async () => PLAN),
}));

import { Workout } from '../../../routes/screens/antrenor/Workout';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { getTodayWorkout } from '../../../lib/engineWrappers';
import { useOnboardingStore } from '../../../stores/onboardingStore';
import { bodyZeroAt, zeroTries } from '../../../../engine/dp/zeroTry.js';
import { getRefusalCounter, isEquipmentMissingExercise } from '../../../../engine/schedule/scheduleAdapter.js';
import { setLocale, _resetI18nCache } from '../../../../i18n/index.js';

const st = () => useWorkoutStore.getState();
async function open(plan: unknown = PLAN) {
  vi.mocked(getTodayWorkout).mockResolvedValue(plan as never);
  useWorkoutStore.setState({ sessionStart: Date.now() - 600_000, phase: 'logging' } as never);
  const view = render(
    <MemoryRouter initialEntries={['/app/antrenor/workout']}>
      <Routes>
        <Route path="/app/antrenor/workout" element={<Workout />} />
        <Route path="*" element={<div data-testid="elsewhere" />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByTestId('set-history');
  await waitFor(() => expect(value('setlog-tinta-reps-input')).toBe(10));
  return view;
}
const tap = (id: string) => fireEvent.click(screen.getByTestId(id));
const value = (id: string) => Number((screen.getByTestId(id) as HTMLInputElement).value);
const type = (id: string, v: string) => fireEvent.change(screen.getByTestId(id), { target: { value: v } });
const cta = () => screen.getByTestId('setlog-tinta-log-btn') as HTMLButtonElement;

beforeEach(() => {
  localStorage.clear();
  useOnboardingStore.getState().setField('equipmentProfile', []);
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState() });
  setLocale('ro'); _resetI18nCache(); setLocale('ro');
});
afterEach(() => { _resetI18nCache(); });

describe('live workout — 0 reps', () => {
  it('60 kg x 0: no set, no rest, no "how was it"; the same set opens lighter, also after a reload', async () => {
    const view = await open();
    type('setlog-tinta-reps-input', '0');
    expect(cta().textContent).toContain('Nu am reusit nicio repetare');
    tap('setlog-tinta-log-btn');
    const kg = value('setlog-tinta-kg-input');
    expect(kg).toBeGreaterThanOrEqual(35);
    expect(kg).toBeLessThanOrEqual(45);
    expect(value('setlog-tinta-reps-input')).toBe(10);
    expect(screen.getByTestId('setlog-tinta-target-display').textContent).toContain(`${kg} kg`);
    expect(screen.getByTestId('insession-adjust-notice').textContent).toContain(`60 kg a fost prea greu. Incearca acum ${kg} kg.`);
    expect(st().phase).toBe('logging');
    expect(st().history[0] ?? []).toEqual([]);
    expect(screen.queryByTestId('rating-greu')).toBeNull();
    expect(zeroTries('Lat Pulldown').map((z) => z.kg)).toEqual([60]);
    const kept = st().sessionStart;
    view.unmount();
    render(<MemoryRouter><Workout /></MemoryRouter>);
    await screen.findByTestId('set-history');
    await waitFor(() => expect(value('setlog-tinta-reps-input')).toBe(10));
    expect(st().sessionStart).toBe(kept);
    expect(value('setlog-tinta-kg-input')).toBe(kg);
  });

  it('assisted dip, 40 kg of help x 0: the same set opens with MORE help', async () => {
    await open({ ...PLAN, exercises: [ex('a', 'Assisted Dip Machine', 'Assisted Dip Machine', { targetKg: 40 })] });
    type('setlog-tinta-reps-input', '0');
    tap('setlog-tinta-log-btn');
    const kg = value('setlog-tinta-kg-input');
    expect(kg).toBeGreaterThan(40);
    expect(screen.getByTestId('insession-adjust-notice').textContent).toContain(`Cu 40 kg ajutor a fost prea greu. Incearca acum cu ${kg} kg ajutor.`);
    tap('insession-adjust-notice-undo');
    expect(value('setlog-tinta-kg-input')).toBe(40);
  });

  it('no equipment, a knee push-up x 0: no set, an easier version one tap away; at the gym 0 stays closed', async () => {
    const plan = { ...PLAN, exercises: [ex('a', 'Knee Push-up', 'Knee Push-up', { targetKg: 0, isBodyweight: true, bwFraction: 0.65 })] };
    const gym = await open(plan);
    type('setlog-tinta-reps-input', '0');
    expect(cta().disabled).toBe(true);
    gym.unmount();
    useOnboardingStore.getState().setField('equipmentProfile', ['bodyweight']);
    await open(plan);
    type('setlog-tinta-reps-input', '0');
    expect(cta().textContent).toContain('Nu am reusit nicio repetare');
    tap('setlog-tinta-log-btn');
    expect(st().history[0] ?? []).toEqual([]);
    expect(bodyZeroAt('Knee Push-up')).toBeGreaterThan(0);
    expect(screen.getByTestId('insession-adjust-notice').textContent).toContain('Inca nu iese nicio repetare. Alege o varianta mai usoara.');
    tap('insession-adjust-notice-undo');
    expect(bodyZeroAt('Knee Push-up')).toBe(0);
  });

  it('a mistyped 0 is one tap to undo', async () => {
    await open();
    type('setlog-tinta-reps-input', '0');
    tap('setlog-tinta-log-btn');
    tap('insession-adjust-notice-undo');
    expect(value('setlog-tinta-kg-input')).toBe(60);
    expect(value('setlog-tinta-reps-input')).toBe(10);
    expect(screen.queryByTestId('insession-adjust-notice')).toBeNull();
    expect(zeroTries('Lat Pulldown')).toEqual([]);
  });

  it('an emptied field is not a zero', async () => {
    await open();
    type('setlog-tinta-reps-input', '');
    expect(cta().disabled).toBe(true);
    expect(cta().textContent).toContain('Confirma setul');
  });

  it('a planned climb does not bring the failed load back this session', async () => {
    const shape = [{ kg: 50, reps: 10 }, { kg: 60, reps: 10 }, { kg: 60, reps: 10 }];
    await open({ ...PLAN, exercises: [{ ...PLAN.exercises[0], setTargets: shape }, PLAN.exercises[1]] });
    type('setlog-tinta-reps-input', '0');
    tap('setlog-tinta-log-btn');
    const kg = value('setlog-tinta-kg-input');
    tap('setlog-tinta-log-btn');
    fireEvent.click(document.querySelector('[data-rating="potrivit"]')!);
    expect(st().history[0]).toHaveLength(1);
    expect(st().liveRec).toMatchObject({ setIdx: 1, kg });
  });

  it('0 on the lightest load: easier lifts first in the replacement list, now and next time; the lift stays', async () => {
    const plan = { ...PLAN, exercises: [ex('o', 'Impins militar', 'OHP', { targetKg: 20 }), PLAN.exercises[1]] };
    const view = await open(plan);
    expect(screen.queryByTestId('insession-adjust-notice')).toBeNull();
    type('setlog-tinta-reps-input', '0');
    tap('setlog-tinta-log-btn');
    const says = '20 kg e cea mai mica greutate de aici si a fost prea grea. Poti face alt exercitiu.';
    expect(screen.getByTestId('insession-adjust-notice').textContent).toContain(says);
    expect(screen.getByTestId('insession-adjust-notice-undo')).toBeTruthy();
    view.unmount();

    // The next session: the same 20 kg, and the way out said again.
    useWorkoutStore.setState({ ...useWorkoutStore.getInitialState() });
    await open(plan);
    expect(value('setlog-tinta-kg-input')).toBe(20);
    expect(screen.getByTestId('insession-adjust-notice').textContent).toContain(says);
    expect(screen.queryByTestId('insession-adjust-notice-undo')).toBeNull();
    tap('insession-adjust-notice-easier');
    const first = document.querySelector('[data-testid^="swap-pick-row"]')!;
    expect(first.textContent).toContain('Machine Shoulder Press');
    fireEvent.click(first);
    expect(screen.getByTestId('wv2-exname').textContent).toContain('Machine Shoulder Press');
    expect(getRefusalCounter()['OHP'] ?? 0).toBe(0);
    expect(isEquipmentMissingExercise('OHP')).toBe(false);
  });

  it('bodyweight lifts and the flag off keep the minimum of 1', async () => {
    const view = await open({ ...PLAN, exercises: [ex('p', 'Flotari', 'Push-Up', { isBodyweight: true, targetKg: 0 }), PLAN.exercises[1]] });
    type('setlog-tinta-reps-input', '0');
    expect(cta().disabled).toBe(true);
    view.unmount();
    localStorage.setItem('_devFlags', JSON.stringify({ dp_zero_reps_v1: false }));
    useWorkoutStore.setState({ ...useWorkoutStore.getInitialState() });
    await open();
    type('setlog-tinta-reps-input', '0');
    expect(cta().disabled).toBe(true);
  });
});
