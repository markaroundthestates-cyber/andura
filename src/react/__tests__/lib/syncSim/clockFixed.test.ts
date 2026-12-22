// Sync review 12-20: after a phone whose clock ran a day ahead is set right, a new choice was
// stamped older than the previous one and the old value came back from the cloud.
import { it, expect, afterEach, vi } from 'vitest';
import { Sim } from './sim';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });

it('a choice made after the clock was set right is the one that stays, on both devices', async () => {
  sim = new Sim(1, Date.parse('2026-12-07T07:00:00Z'));
  sim.install();
  const a = await sim.addDevice('a', 86_400_000);
  const choose = (phase: string, feel: string, minutes: number) => sim.on(a, (m) => {
    m.db.set('phase-override', phase);
    m.a.getState().setSubjectiveReadiness('2026-12-07', feel);
    m.a.getState().setLastDuration(minutes);
  });
  await choose('CUT', 'tired', 30);
  const b = await sim.addDevice('b');
  await sim.advance(120_000);
  a.skew = 0;
  await choose('BULK', 'rested', 60);
  await sim.advance(300_000);
  for (const d of [a, b]) {
    expect(await sim.on(d, (m) => [m.db.get('phase-override'), m.a.getState().subjectiveByDate['2026-12-07'], m.a.getState().lastDuration])).toEqual(['BULK', 'rested', 60]);
  }
});

// Audit 12-22: the same for every other value that is corrected in place. The correction kept
// an earlier stamp than the wrong value, so the other device, and then the cloud, kept that one.
it('a weight, meal, target, set or training day corrected after the clock was set right stays corrected', async () => {
  const day = '2026-12-07';
  const t0 = Date.parse(`${day}T07:00:00Z`);
  const ts = t0 - 86_400_000;
  sim = new Sim(1, t0);
  sim.install();
  const a = await sim.addDevice('a', 8 * 3600_000);
  const enter = (x: number, trainDay: number) => sim.on(a, (m) => {
    m.p.getState().addWeightEntry({ kg: 80 + x, date: day });
    m.p.getState().setTargetObiectiv({ weightKg: 70 + x });
    m.n.getState().setDailyKcal(day, 2000 + x);
    m.n.getState().setDailyProtein(day, 100 + x);
    m.w.getState().editHistorySet(ts, 'x1', 0, { kg: 50 + x, reps: 8 });
    m.s.getState().setEditMode(true);
    m.s.getState().toggleDay(trainDay);
  });
  await sim.on(a, (m) => m.w.getState().finishSession({
    title: 'S', meta: '', sets: 1, volumeKg: 400, durationMin: 40, ts, rating: 'normala',
    exercises: [{ exerciseId: 'x1', exerciseName: 'X', engineName: 'Lat Pulldown', totalVolume: 400, peakOneRM: 50, sets: [{ kg: 50, reps: 8, rating: 'potrivit', timestamp: ts - 1000 }] }],
  }));
  await enter(1, 6);
  const b = await sim.addDevice('b');
  await sim.advance(120_000);
  a.skew = 0;
  await enter(2, 5);
  const days = await sim.on(a, (m) => [...m.s.getState().days]);
  await sim.advance(900_000);
  for (const d of [a, b]) {
    expect(await sim.on(d, (m) => ({
      kg: m.p.getState().weightLog.map((x: { kg: number }) => x.kg),
      target: m.p.getState().targetObiectiv.weightKg,
      meal: m.n.getState().dailyLog.map((x: { kcal: number; protein: number }) => [x.kcal, x.protein]),
      set: m.w.getState().sessionsHistory[0].exercises[0].sets[0].kg,
      row: m.db.get('logs').map((x: { kg: number }) => x.kg),
      days: m.s.getState().days,
    }))).toEqual({ kg: [82], target: 72, meal: [[2002, 102]], set: 52, row: [52], days });
  }
});

it('a declared change removed after the clock was set right stays removed', async () => {
  sim = new Sim(1, Date.parse('2026-12-07T07:00:00Z'));
  sim.install();
  const a = await sim.addDevice('a', 3 * 3600_000);
  await sim.on(a, (m) => m.n.getState().addMetabolicEvent('2026-12-07', 'travel_deload'));
  await sim.advance(60_000);
  const b = await sim.addDevice('b');
  await sim.advance(60_000);
  a.skew = 0;
  await sim.on(a, (m) => m.n.getState().removeMetabolicEvent(m.n.getState().metabolicEvents[0].id));
  await sim.advance(600_000);
  for (const d of [a, b]) expect(await sim.on(d, (m) => m.n.getState().metabolicEvents.filter((e: { deletedAt?: number }) => !e.deletedAt))).toEqual([]);
});
