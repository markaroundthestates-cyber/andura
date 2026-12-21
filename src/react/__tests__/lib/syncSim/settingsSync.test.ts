// Profile settings changed on one device, mid-week, against the other device's copy (audit 2026-12-21).
import { it, expect, afterEach, vi } from 'vitest';
import { Sim } from './sim';
import { onboard } from './ops';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });
const T0 = Date.parse('2026-12-17T07:00:00Z'); // Thursday
const FOUR = ['training', 'training', 'rest', 'training', 'training', 'rest', 'rest'];
const THREE = ['training', 'rest', 'training', 'rest', 'training', 'rest', 'rest'];

// sync_schedule_reseed_edit_v1: the re-seed went out with editedAt 0 and B's older toggle won.
it('a frequency change on A re-seeds the week on both, even after B toggled a day earlier', async () => {
  sim = new Sim(13, T0); sim.install();
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await sim.on(a, (m) => { m.o.getState().setField('frequency', '4'); m.s.getState().resetWeekly(); });
  await sim.advance(60_000);
  const b = await sim.addDevice('b'); await sim.advance(60_000);
  // B turns Saturday on and back off: same days, a newer edit.
  await sim.on(b, (m) => { const s = m.s.getState(); s.setEditMode(true); s.toggleDay(5); m.s.getState().toggleDay(5); m.s.getState().saveWeekly(); });
  await sim.advance(5 * 60_000);
  expect(await sim.on(a, (m) => m.s.getState().days)).toEqual(FOUR);
  // A: SettingsProfile.handleSave, frequency 4 -> 3 on an unpersonalised week.
  await sim.on(a, (m) => {
    m.o.getState().setField('frequency', '3');
    m.o.setState({ completedAt: Date.now() });
    m.s.getState().resetWeekly(undefined, true);
  });
  await sim.advance(10 * 60_000);
  for (const d of [a, b]) {
    expect(await sim.on(d, (m) => [m.o.getState().data.frequency, m.s.getState().days])).toEqual(['3', THREE]);
  }
  await sim.restart(b); await sim.advance(5 * 60_000);
  await sim.restart(a); await sim.advance(5 * 60_000);
  for (const d of [a, b]) expect(await sim.on(d, (m) => m.s.getState().days)).toEqual(THREE);
});

it('the Monday rollover reset does not beat a real edit made on the other device', async () => {
  sim = new Sim(14, T0); sim.install();
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await sim.on(a, (m) => { m.o.getState().setField('frequency', '4'); m.s.getState().resetWeekly(); });
  await sim.advance(60_000);
  const b = await sim.addDevice('b'); await sim.advance(60_000);
  await sim.on(b, (m) => { const s = m.s.getState(); s.setEditMode(true); s.toggleDay(6); m.s.getState().saveWeekly(); });
  await sim.advance(60_000);
  // A runs the rollover reset (Calendar7Day) for the same week: no user intent, stays 0.
  await sim.on(a, (m) => m.s.getState().resetWeekly(m.s.getState().weekStartISO));
  await sim.advance(10 * 60_000);
  const edited = [...FOUR.slice(0, 6), 'training'];
  for (const d of [a, b]) expect(await sim.on(d, (m) => m.s.getState().days)).toEqual(edited);
});

// sync_onboarding_cleared_fields_v1: RTDB drops [], the cleared list arrived as missing and came back.
for (const field of ['refusedPatterns', 'equipmentProfile'] as const) {
  it(`${field} cleared on A stays cleared when B edits the weight later, both offline`, async () => {
    sim = new Sim(11, T0); sim.install();
    const a = await sim.addDevice('a'); await onboard(sim, a);
    await sim.on(a, (m) => m.o.getState().setField(field, ['squat']));
    await sim.advance(60_000);
    const b = await sim.addDevice('b'); await sim.advance(60_000);
    expect(await sim.on(b, (m) => m.o.getState().data[field])).toEqual(['squat']);
    await sim.setOnline(a, false); await sim.setOnline(b, false);
    await sim.on(a, (m) => m.o.getState().setField(field, []));
    await sim.advance(60_000);
    await sim.on(b, (m) => m.o.getState().setField('weight', 80));
    await sim.advance(60_000);
    await sim.setOnline(a, true); await sim.setOnline(b, true);
    await sim.advance(10 * 60_000);
    for (const d of [a, b]) {
      const x = await sim.on(d, (m) => m.o.getState().data);
      // Absent or [] — both read as "none" (RTDB stores neither).
      expect({ list: x[field] ?? [], weight: x.weight }).toEqual({ list: [], weight: 80 });
    }
  });
}
