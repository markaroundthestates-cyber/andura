// The engine calendar copy carries a commit timestamp. Re-writing it on a launch
// where the week did not change moved the plan fingerprint: the saved Coach snapshot
// never matched and every cold start composed the plan again.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'wv2-calendar-override';

async function launch(at: string) {
  vi.setSystemTime(new Date(at));
  vi.resetModules();
  const { useScheduleStore } = await import('../../stores/scheduleStore');
  const { planFingerprint } = await import('../../lib/planCache');
  await import('../../../engine/schedule/scheduleAdapter.js');
  await new Promise((r) => setTimeout(r, 20));
  return { useScheduleStore, planFingerprint };
}

describe('relaunch with the same week', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    localStorage.clear();
  });

  it('keeps the plan fingerprint, and a changed day still reaches the engine', async () => {
    const first = await launch('2026-12-16T08:00:00');
    first.useScheduleStore.setState({
      days: ['training', 'rest', 'training', 'rest', 'training', 'rest', 'rest'],
    });
    await vi.waitFor(() => expect(localStorage.getItem(KEY)).toContain('"active":true'));
    await launch('2026-12-16T09:00:00'); // settle boot-time writes
    const raw = localStorage.getItem(KEY);
    const fp = first.planFingerprint();

    const second = await launch('2026-12-16T18:00:00');
    expect(localStorage.getItem(KEY)).toBe(raw);
    expect(second.planFingerprint()).toBe(fp);

    second.useScheduleStore.setState({
      days: ['training', 'rest', 'training', 'training', 'training', 'rest', 'rest'],
    });
    await vi.waitFor(() =>
      expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').selectedDays[3]).toEqual({ day: 'J', active: true }));
  });
});
