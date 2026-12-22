// Classes only never saw the injury step: adding the gym in Profil asks it, once, before the
// first gym plan.
import { beforeEach, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SettingsProfile } from '../../../routes/screens/cont/SettingsProfile';
import { useOnboardingStore } from '../../../stores/onboardingStore';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { composePlannedWorkoutToday } from '../../../lib/scheduleAdapterAggregate';
import { recordPainReport, storedPainReports } from '../../../../engine/injuredDayCap.js';
import { setLocale } from '../../../../i18n/index.js';

const HINGE = /deadlift|romanian|\brdl\b|good morning|hyperext|glute.?ham|swing/i;
const data = () => useOnboardingStore.getState().data;
const type = (v: string) => fireEvent.change(screen.getByTestId('profile-training-type-select'), { target: { value: v } });
// The beginner's plan he starts with has no hinge by itself; an advanced one does.
const advanced = () => fireEvent.change(screen.getByTestId('profile-experience-select'), { target: { value: 'avansat' } });
const save = () => fireEvent.click(screen.getByTestId('settings-profile-save'));

beforeEach(() => {
  localStorage.clear();
  setLocale('ro');
  useWorkoutStore.setState({ history: {}, sessionsHistory: [], lastSession: null });
  useOnboardingStore.getState().reset();
  useOnboardingStore.setState((s) => ({
    data: { ...s.data, age: 30, sex: 'm', goal: 'masa', frequency: '4', experience: null, weight: 90, height: 180, trainingType: 'aerobic' },
    completed: true, completedAt: 1,
  }));
  render(<MemoryRouter><SettingsProfile /></MemoryRouter>);
});

async function weekHinges(): Promise<string[]> {
  const names: string[] = [];
  for (let d = 21; d <= 27; d++) {
    const plan = await composePlannedWorkoutToday(new Date(`2026-12-${d}T10:00:00`));
    names.push(...(plan?.exercises ?? []).map((e) => String(e.engineName ?? e.name)));
  }
  expect(names.length).toBeGreaterThan(10);
  return names.filter((n) => HINGE.test(n));
}

it('Save waits for the answer; a lower back keeps hinges out of the first plan', async () => {
  expect(screen.queryByTestId('profile-injury-ask')).toBeNull();
  type('both');
  expect(screen.getByTestId('profile-experience-select')).toHaveValue('incepator');
  advanced();
  save();
  expect(data().trainingType).toBe('aerobic');

  fireEvent.click(screen.getByTestId('onb-injury-lombar'));
  save();
  expect(data()).toMatchObject({ trainingType: 'both', experience: 'avansat', injury: 'lombar', refusedPatterns: ['lumbar'] });
  expect(storedPainReports()).toMatchObject([{ region: 'lombar', source: 'onboarding' }]);
  expect(await weekHinges()).toEqual([]);

  // Asked once, and saving something else does not undo it.
  expect(screen.queryByTestId('profile-injury-ask')).toBeNull();
  save();
  expect(data().refusedPatterns).toEqual(['lumbar']);
  type('aerobic');
  save();
  type('both');
  expect(screen.queryByTestId('profile-injury-ask')).toBeNull();
}, 60_000);

it('"no problems" gives the full plan, hinges included', async () => {
  type('gym');
  advanced();
  fireEvent.click(screen.getByTestId('onb-injury-none'));
  save();
  expect(data().trainingType).toBe('gym');
  expect(storedPainReports()).toEqual([]);
  expect((await weekHinges()).length).toBeGreaterThan(0);
}, 60_000);

it('"no problems" over pain told before asks what happens to it', () => {
  recordPainReport('umar-stang', 2, Date.now() - 1000);
  type('both');
  fireEvent.click(screen.getByTestId('onb-injury-none'));
  save();
  expect(data().trainingType).toBe('aerobic');
  fireEvent.click(screen.getByTestId('onb-stored-pain-delete'));
  save();
  expect(data().trainingType).toBe('both');
  expect(storedPainReports()).toEqual([]);
});
