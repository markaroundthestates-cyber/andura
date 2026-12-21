// dp_resolved_phase_v1: "in a cut?" follows the resolved phase when the caller passes it,
// not the raw phase-override (audit 2026-12-21).
import { it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';
import { DB } from '../../db.js';
import { inCutPhase, explicitCut } from '../dp/phaseCut.js';

const NOW = Date.UTC(2026, 11, 21, 12); // after TARGET_DATE: legacy AUTO is never a cut
const flags = (on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_resolved_phase_v1: on }));
beforeEach(() => { localStorage.clear(); });

it('no override, losing toward a lower target (resolved CUT) → a cut', () => {
  flags(true);
  expect(DP._isInCut('AUTO', NOW, 'CUT')).toBe(true);
  expect(explicitCut(null, 'CUT')).toBe(true);
});

it('a leftover CUT override on a bulk (resolved BULK) → not a cut', () => {
  flags(true);
  DB.set('phase-override', 'CUT');
  expect(DP._isInCut('CUT', NOW, 'BULK')).toBe(false);
  expect(explicitCut('CUT', 'BULK')).toBe(false);
});

it('no resolved phase handed in → the legacy reading', () => {
  flags(true);
  expect(DP._isInCut('CUT', NOW)).toBe(true);
  expect(DP._isInCut('AUTO', NOW, null)).toBe(false);
  expect(explicitCut('CUT', undefined)).toBe(true);
});

it('off: the raw override decides, as before', () => {
  flags(false);
  expect(inCutPhase('AUTO', NOW, 'CUT')).toBe(false);
  expect(inCutPhase('CUT', NOW, 'BULK')).toBe(true);
  expect(explicitCut('CUT', 'BULK')).toBe(true);
});
