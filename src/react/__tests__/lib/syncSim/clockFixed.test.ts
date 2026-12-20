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
