// Holding +/- on the set numbers: the same steps as single taps, up to the last one.
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { SetLogInput } from '../../../components/Workout/SetLogInput';
import { getNextWeightGym, getPrevWeightGym } from '../../../../config/weights.js';
import { ladderNext, ladderPrev } from '../../../../engine/dp/stationLadder.js';

const LIFT = 'Lat Pulldown';
const step = (cur: number, dir: 1 | -1): number => Number(dir > 0 ? getNextWeightGym(cur, LIFT) : getPrevWeightGym(cur, LIFT));
/** The rungs single taps walk through from `kg`. */
const taps = (kg: number, dir: 1 | -1, n: number): number => Array.from({ length: n }).reduce<number>((k) => step(k, dir), kg);
let now = { kg: 0, reps: 0 };
/** A stack with pins from 5 to 95 kg, the last ones closer together. */
const STACK = { rungs: [5, 12, 19, 26, 33, 40, 47, 54, 61, 68, 75, 82, 89, 95], own: [], minMove: 0 };
const onStack = (cur: number, dir: 1 | -1): number => (dir > 0 ? ladderNext(STACK, cur) : ladderPrev(STACK, cur));

function Dock({ kg: k0, reps: r0, by = step }: { kg: number; reps: number; by?: typeof step }) {
  const [kg, setKg] = useState(k0);
  const [reps, setReps] = useState(r0);
  now = { kg, reps };
  return <SetLogInput kg={kg} reps={reps} onKgChange={setKg} onRepsChange={setReps} mode="tinta" kgStep={by} />;
}
/** Time passes a little at a time, so each step is on the screen before the next. */
const wait = (ms: number): void => { for (let t = 0; t < ms; t += 10) act(() => { vi.advanceTimersByTime(10); }); };
const down = (id: string): void => { fireEvent.pointerDown(screen.getByTestId(id)); wait(420); };
const up = (id: string): void => { fireEvent.pointerUp(screen.getByTestId(id)); fireEvent.click(screen.getByTestId(id)); };
const tap = (id: string): void => { fireEvent.pointerDown(screen.getByTestId(id)); up(id); };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('holding + or -', () => {
  it('walks the rungs of the machine one by one and stops when he lets go; a tap is one step', () => {
    render(<Dock kg={40} reps={10} />);
    tap('setlog-tinta-kg-plus');
    expect(now.kg).toBe(taps(40, 1, 1));
    down('setlog-tinta-kg-plus');
    wait(3 * 130);
    up('setlog-tinta-kg-plus');
    expect(now.kg).toBe(taps(40, 1, 5));
    wait(2000);
    expect(now.kg).toBe(taps(40, 1, 5));
    down('setlog-tinta-reps-minus');
    wait(2 * 130);
    up('setlog-tinta-reps-minus');
    expect(now.reps).toBe(7);
  });

  it('stops at the last rung, both ways, and reps at 1', () => {
    render(<Dock kg={40} reps={4} by={onStack} />);
    down('setlog-tinta-kg-minus');
    wait(4000);
    up('setlog-tinta-kg-minus');
    expect(now.kg).toBe(5);
    down('setlog-tinta-kg-plus');
    wait(4000);
    up('setlog-tinta-kg-plus');
    expect(now.kg).toBe(95);
    down('setlog-tinta-reps-minus');
    wait(5000);
    up('setlog-tinta-reps-minus');
    expect(now.reps).toBe(1);
  });
});
