// "reluam usor, cu o sesiune ajustata" is only true from the gap where the engine eases the
// comeback (3 weeks); the card shows from 14 days.

import { beforeEach, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { ReactivateCard } from '../../../components/Antrenor/ReactivateCard';
import { DP } from '../../../../engine/dp.js';
import { DB } from '../../../../db.js';

const DAY = 86_400_000;
const EX = 'Cable Row';

function afterBreak(days: number): { eased: boolean; text: string } {
  const now = Date.now();
  DB.set('logs', [0, 3, 6, 9].map((d) => {
    const ts = now - (days + d) * DAY - 3_600_000;
    return { ex: EX, w: 60, reps: 10, rpe: 7.5, set: 1, ts, date: new Date(ts).toISOString().slice(0, 10) };
  }));
  const rec = DP.getSmartRecommendation(EX, 80, null) as { status: string };
  const { container, unmount } = render(
    <ReactivateCard lastSession={{ title: 'Pull', meta: '', ts: now - days * DAY - 3_600_000 }} onStart={() => {}} onDismiss={() => {}} />,
  );
  const text = container.textContent ?? '';
  unmount();
  return { eased: rec.status === 'RETURN DELOAD', text };
}

beforeEach(() => localStorage.clear());

describe('ReactivateCard', () => {
  it.each([15, 18, 20, 22, 30, 60])('%i days: promises an adjusted session only when the engine eases it', (days) => {
    const r = afterBreak(days);
    expect(/adjusted session/.test(r.text)).toBe(r.eased);
  });
});
