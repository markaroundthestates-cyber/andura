// Founder 2026-12-22: the onboarding redone with "Nu am nicio problema" asks what happens to
// the pain told before; it is neither deleted nor kept silently.
import { beforeEach, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Onboarding } from '../../routes/screens/Onboarding';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { recordPainReport, storedPainReports, injuredCapApplies } from '../../../engine/injuredDayCap.js';
import { getPainPins, pinPain } from '../../../engine/dp/painMemory.js';
import { recordExerciseSkip, exercisePenaltyMap } from '../../../engine/dp/exercisePain.js';
import { setLocale } from '../../../i18n/index.js';

const DAY = 86_400_000;
const refused = () => useOnboardingStore.getState().data.refusedPatterns ?? [];
function open() {
  render(<MemoryRouter initialEntries={['/onboarding/9']}><Routes><Route path="/onboarding/:step" element={<Onboarding />} /></Routes></MemoryRouter>);
}

beforeEach(() => {
  localStorage.clear();
  setLocale('ro');
  useOnboardingStore.getState().reset();
});

it('nothing stored: no question, Continue goes on', () => {
  open();
  expect(screen.queryByTestId('onb-stored-pain')).toBeNull();
  fireEvent.click(screen.getByTestId('onb-next'));
  expect(screen.getByTestId('onboarding-step-10')).toBeInTheDocument();
});

it('Continue waits for the answer; delete closes the reports and the pins, not the skips', () => {
  const ago = Date.now() - DAY;
  recordPainReport('genunchi-drept', 2, ago, 'onboarding');
  recordPainReport('umar-stang', 3, ago + 1);
  pinPain('Barbell Bench Press', { region: 'umar-stang', intensity: 3, nowMs: ago });
  recordExerciseSkip('Leg Press', ago);
  open();
  expect(screen.getByTestId('onb-stored-pain')).toHaveTextContent('Umar stang, Genunchi.');
  fireEvent.click(screen.getByTestId('onb-next'));
  expect(screen.getByTestId('onboarding-step-9')).toBeInTheDocument();
  expect(storedPainReports()).toHaveLength(2);

  fireEvent.click(screen.getByTestId('onb-stored-pain-delete'));
  expect(screen.getByTestId('onboarding-step-10')).toBeInTheDocument();
  expect(storedPainReports()).toEqual([]);
  expect(getPainPins()).toEqual({});
  expect(injuredCapApplies(Date.now())).toBe(false);
  expect(exercisePenaltyMap()).toHaveProperty('Leg Press');
  // A pain told later counts again.
  recordPainReport('sold', 2, Date.now() + 1000);
  expect(storedPainReports()).toMatchObject([{ region: 'sold' }]);
});

it('keep leaves the pain, and the lower back refusal the reset had wiped', () => {
  // The report itself no longer excludes anything after 42 days; its refusal did.
  recordPainReport('lombar', 2, Date.now() - 90 * DAY, 'onboarding');
  open();
  expect(screen.getByTestId('onb-stored-pain')).toHaveTextContent('Spate / zona lombara');
  fireEvent.click(screen.getByTestId('onb-stored-pain-keep'));
  expect(screen.getByTestId('onboarding-step-10')).toBeInTheDocument();
  expect(storedPainReports()).toHaveLength(1);
  expect(refused()).toEqual(['lumbar']);
});

it('declaring a problem asks nothing', () => {
  recordPainReport('sold', 2, Date.now() - DAY);
  open();
  fireEvent.click(screen.getByTestId('onb-injury-umar'));
  expect(screen.queryByTestId('onb-stored-pain')).toBeNull();
});
