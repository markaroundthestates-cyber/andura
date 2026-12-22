// ══ ISTORIC DETAIL — EDIT-LOG inline set correction (founder 2026-07-15) ═════════
// A mis-logged set can be corrected from History: tapping a row's "fix" affordance
// swaps its kg/reps cells for inputs; saving routes through editHistorySet (summary
// + durable DB('logs') row). Metric (seconds) sets expose no edit affordance.

import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { IstoricDetail } from '../../../routes/screens/istoric/IstoricDetail';
import { useWorkoutStore } from '../../../stores/workoutStore';
import type { LastSessionSummary } from '../../../stores/workoutStore';
import { DB } from '../../../../db.js';
import { setLocale, _resetI18nCache } from '../../../../i18n/index.js';

const SESSION_TS = 1784000000000;
const SET1_TS = SESSION_TS + 1000;

function sessionFixture(): LastSessionSummary {
  return {
    title: 'Push',
    meta: '2 seturi · 20 min',
    ts: SESSION_TS,
    exercises: [
      {
        exerciseId: 'msp',
        exerciseName: 'Machine Shoulder Press',
        engineName: 'Machine Shoulder Press',
        sets: [
          { kg: 60, reps: 10, rating: 'potrivit', timestamp: SET1_TS },
          { kg: 40, reps: 0, rating: 'potrivit', timestamp: SET1_TS + 500, durationSec: 45 },
        ],
        totalVolume: 600,
        peakOneRM: 80,
      },
    ],
  } as LastSessionSummary;
}

function renderDetail() {
  return render(
    <MemoryRouter initialEntries={[`/app/istoric/${SESSION_TS}`]}>
      <Routes>
        <Route path="/app/istoric/:sessionId" element={<IstoricDetail />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  setLocale('en');
  _resetI18nCache();
  setLocale('en');
  useWorkoutStore.setState({
    exIdx: 0, setIdx: 0, phase: 'idle', prHit: false, history: {},
    sessionStart: null, lastRating: null, pausedSnapshot: null,
    lastSession: null, streak: 0, sessionsHistory: [sessionFixture()], deletedSessionTs: [],
  });
  DB.set('logs', [
    { date: '2026-07-14', ex: 'Machine Shoulder Press', w: 60, kg: 60, set: 1, sets: 1, reps: '10', ts: SET1_TS, session: SESSION_TS },
  ]);
});

describe('IstoricDetail — edit a logged set', () => {
  it('fix → change kg/reps → save updates the summary + the durable logs row', () => {
    renderDetail();
    fireEvent.click(screen.getByTestId('detail-set-editbtn-msp-0'));
    fireEvent.change(screen.getByTestId('detail-set-edit-kg'), { target: { value: '50' } });
    fireEvent.change(screen.getByTestId('detail-set-edit-reps'), { target: { value: '12' } });
    fireEvent.click(screen.getByTestId('detail-set-edit-save'));

    const st = useWorkoutStore.getState();
    expect(st.sessionsHistory[0]!.exercises![0]!.sets[0]).toMatchObject({ kg: 50, reps: 12 });
    const logs = DB.get('logs') as Array<{ w: number; reps: string; ts: number }>;
    expect(logs[0]).toMatchObject({ w: 50, reps: '12', ts: SET1_TS });
    // The editor closed; the corrected row renders the new values.
    expect(screen.queryByTestId('detail-set-edit-kg')).toBeNull();
    expect(screen.getByTestId('detail-set-msp-0').textContent).toContain('50');
  });

  // Founder 2026-11-22: "la History cand dau fix as vrea sa mearga sa repar si Just right".
  it('fix → change only the rating → summary rating + logs rpe follow, the PR stays', () => {
    const s = sessionFixture();
    (s.exercises![0]!.sets[0] as { isPR?: boolean }).isPR = true;
    useWorkoutStore.setState({ sessionsHistory: [s] });
    renderDetail();
    fireEvent.click(screen.getByTestId('detail-set-editbtn-msp-0'));
    expect((screen.getByTestId('detail-set-edit-rating') as HTMLSelectElement).value).toBe('potrivit');
    fireEvent.change(screen.getByTestId('detail-set-edit-rating'), { target: { value: 'greu' } });
    fireEvent.click(screen.getByTestId('detail-set-edit-save'));

    const set0 = useWorkoutStore.getState().sessionsHistory[0]!.exercises![0]!.sets[0] as { kg: number; reps: number; rating: string; isPR?: boolean };
    expect(set0).toMatchObject({ kg: 60, reps: 10, rating: 'greu', isPR: true });
    const logs = DB.get('logs') as Array<{ w: number; reps: string; rpe?: number }>;
    expect(logs[0]).toMatchObject({ w: 60, reps: '10', rpe: 8.5 });
    expect(screen.getByTestId('detail-set-msp-0').textContent).toContain('Hard');
  });

  it('400 typed for 40 is asked about once, then saved (audit R5-095)', () => {
    renderDetail();
    fireEvent.click(screen.getByTestId('detail-set-editbtn-msp-0'));
    fireEvent.change(screen.getByTestId('detail-set-edit-kg'), { target: { value: '400' } });
    fireEvent.click(screen.getByTestId('detail-set-edit-save'));
    expect(screen.getByRole('alert').textContent).toMatch(/400.*Save again/);
    expect(useWorkoutStore.getState().sessionsHistory[0]!.exercises![0]!.sets[0]!.kg).toBe(60);
    fireEvent.click(screen.getByTestId('detail-set-edit-save'));
    expect(useWorkoutStore.getState().sessionsHistory[0]!.exercises![0]!.sets[0]!.kg).toBe(400);
  });

  it('0 kg on a loaded lift or empty reps: says why, stays open, saves nothing; the next try works', () => {
    renderDetail();
    fireEvent.click(screen.getByTestId('detail-set-editbtn-msp-0'));
    const type = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });
    type('detail-set-edit-kg', '0');
    fireEvent.click(screen.getByTestId('detail-set-edit-save'));
    expect(screen.getByRole('alert').textContent).toBe('Kg between 1 and 500.');
    type('detail-set-edit-kg', '55');
    expect(screen.queryByRole('alert')).toBeNull();
    type('detail-set-edit-reps', '');
    fireEvent.click(screen.getByTestId('detail-set-edit-save'));
    expect(screen.getByRole('alert').textContent).toBe('Reps between 1 and 100.');
    expect(useWorkoutStore.getState().sessionsHistory[0]!.exercises![0]!.sets[0]).toMatchObject({ kg: 60, reps: 10 });
    expect((DB.get('logs') as Array<{ w: number }>)[0]!.w).toBe(60);
    type('detail-set-edit-reps', '9');
    fireEvent.click(screen.getByTestId('detail-set-edit-save'));
    expect(useWorkoutStore.getState().sessionsHistory[0]!.exercises![0]!.sets[0]).toMatchObject({ kg: 55, reps: 9 });
  });

  it('cancel leaves everything untouched', () => {
    renderDetail();
    fireEvent.click(screen.getByTestId('detail-set-editbtn-msp-0'));
    fireEvent.change(screen.getByTestId('detail-set-edit-kg'), { target: { value: '99' } });
    fireEvent.click(screen.getByTestId('detail-set-edit-cancel'));
    expect(useWorkoutStore.getState().sessionsHistory[0]!.exercises![0]!.sets[0]).toMatchObject({ kg: 60, reps: 10 });
  });

  it('delete: asks first, then the set leaves the summary and the engine log', () => {
    renderDetail();
    fireEvent.click(screen.getByTestId('detail-set-editbtn-msp-0'));
    fireEvent.click(screen.getByTestId('set-delete-cta'));
    expect(screen.getByTestId('set-delete-question').textContent).toBe("Delete set 1? This can't be undone.");
    expect(useWorkoutStore.getState().sessionsHistory[0]!.exercises![0]!.sets).toHaveLength(2);
    fireEvent.click(screen.getByTestId('set-delete-accept'));
    expect(useWorkoutStore.getState().sessionsHistory[0]!.exercises![0]!.sets.map((s) => s.durationSec)).toEqual([45]);
    expect(DB.get('logs')).toEqual([]);
    expect(screen.queryByTestId('detail-set-msp-1')).toBeNull();
  });

  it('delete the only set: says the whole session goes, then returns to History', () => {
    const s = sessionFixture();
    s.exercises![0]!.sets.pop();
    useWorkoutStore.setState({ sessionsHistory: [s] });
    renderDetail();
    fireEvent.click(screen.getByTestId('detail-set-editbtn-msp-0'));
    fireEvent.click(screen.getByTestId('set-delete-cta'));
    expect(screen.getByTestId('set-delete-question').textContent).toContain('Delete the whole session?');
    fireEvent.click(screen.getByTestId('set-delete-accept'));
    expect(useWorkoutStore.getState()).toMatchObject({ sessionsHistory: [], deletedSessionTs: [SESSION_TS] });
    expect(screen.queryByTestId('istoric-detail')).toBeNull();
    expect(screen.queryByTestId('istoric-detail-missing')).toBeNull();
  });

  it('a metric (seconds) set can be deleted, not edited', () => {
    renderDetail();
    fireEvent.click(screen.getByTestId('detail-set-deletebtn-msp-1'));
    expect(screen.queryByTestId('detail-set-edit-kg')).toBeNull();
    fireEvent.click(screen.getByTestId('set-delete-accept'));
    expect(useWorkoutStore.getState().sessionsHistory[0]!.exercises![0]!.sets).toHaveLength(1);
  });

  it('a metric (seconds) set has no edit affordance', () => {
    renderDetail();
    expect(screen.queryByTestId('detail-set-editbtn-msp-1')).toBeNull();
  });
});
