// dp_note_matches_reps_v1 (2026-12-22, probe edge1222) — "tintim 12 reps" over a target of 4.
import { describe, it, expect } from 'vitest';
import { noteRepsStale } from '../dp/ladderReconcile.js';
import { DEV_FLAGS_KEY } from '../../util/featureFlags.js';
import { DP } from '../dp.js';
import { DB } from '../../db.js';
import { upsertGym, setActiveGym } from '../dp/gymProfile.js';

describe('dp_note_matches_reps_v1', () => {
  it('spots a note that names another rep target', () => {
    expect(noteRepsStale('A fost greu · ramanem la 2 kg dar tintim 12 reps.', 4)).toBe(true);
    expect(noteRepsStale('Ultima data: 9 kg × 9 reps · tintim 10 astazi.', 10)).toBe(false);
    expect(noteRepsStale('Greutate de pornire.', 8)).toBe(false);
  });
  it('the note says the target it is shown with', () => {
    const NOW = Date.parse('2026-12-20T18:00:00Z');
    const seed = () => DB.set('logs', [2, 5, 8].flatMap((d) => [0, 1, 2].map((k) => ({
      ex: 'Cable Lateral Raise', w: 5, kg: 5, reps: '3', g: 'home', rpe: 8.5, set: k + 1, ts: NOW - d * 86400000 + k * 60000, session: NOW - d * 86400000 }))));
    const rec = () => DP.getSmartRecommendation('Cable Lateral Raise', 85, null, NOW, 'normala', [], { sex: 'f' });
    localStorage.clear(); seed();
    upsertGym({ id: 'home', name: 'home', stacks: { matrix_cable: [5, 9.5, 14, 18.5] } });
    setActiveGym('home');
    const on = rec();
    expect(on.progressionNote).toContain(`tintim ${on.repsTarget}`);
    localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({ dp_note_matches_reps_v1: false }));
    const off = rec();
    expect(off.repsTarget).toBe(on.repsTarget);
    expect(noteRepsStale(off.progressionNote, off.repsTarget)).toBe(true);
  });
});
