// 48 made-up histories of ordinary training: one lift, 3-7 sessions four days apart, some with an
// entered stack whose top is far away. No break, no assisted lift, nobody at the top.
import { upsertGym, setGymStack } from '../../dp/gymProfile.js';

const DAY = 86400000;
const T0 = new Date('2026-06-01T18:00:00').getTime();
const LIFTS = /** @type {Array<[string, number]>} */ ([['Cable Row', 40], ['Lat Pulldown', 45], ['Leg Extension', 50], ['Leg Curl', 40], ['Flat DB Press', 22.5], ['Pec Deck', 35], ['Barbell Back Squat (High Bar)', 80], ['Cable Curl', 20]]);
const STACK = Array.from({ length: 19 }, (_, i) => 10 + 5 * i); // 10..100

/** @typedef {[kg: number, reps: number[], rpe: number]} Session */
/** @returns {Array<{ ex: string, sessions: Session[], rows: any[], now: number, setup: () => void }>} rows newest-first; now = four days after the last session */
export function ordinaryHistories() {
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  return Array.from({ length: 48 }, (_, n) => {
    const [ex, base] = /** @type {[string, number]} */ (LIFTS[n % LIFTS.length]);
    const sessions = Array.from({ length: 3 + (n % 5) }, () => {
      const reps = 7 + Math.floor(rnd() * 7);
      return /** @type {Session} */ ([base + (rnd() < 0.3 ? 5 : 0), [reps, reps, reps - 1], [6.5, 7.5, 7.5, 8.5, 9.5][Math.floor(rnd() * 5)]]);
    });
    const rows = sessions.flatMap(([w, reps, rpe], s) => reps.map((r, i) => ({ ex, w, reps: r, rpe, ts: T0 + s * 4 * DAY + i * 180000, session: s + 1 }))).reverse();
    return {
      ex, sessions, rows, now: T0 + sessions.length * 4 * DAY,
      setup: () => {
        localStorage.clear();
        if (n % 2) { upsertGym({ id: 'g', name: 'g', stacks: {} }); setGymStack('g', 'bailib_stack', STACK); }
      },
    };
  });
}
