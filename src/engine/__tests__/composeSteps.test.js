// A plan compose yields between steps on the phone (A13 2026-12-21: 2.6 s of blocked
// JS after a cold boot) and a newer compose supersedes a running one.
import { describe, it, expect, afterEach } from 'vitest';
import { DB } from '../../db.js';
import { composeStep, composeYield, newComposeRun, setComposeYield, ComposeSuperseded } from '../composeSteps.js';

afterEach(() => setComposeYield(null));

describe('composeSteps', () => {
  it('nothing installed (web, tests, sims): steps run without a yield', async () => {
    const order = [];
    await composeStep(null, 'a', () => order.push('a'));
    await composeStep(null, 'b', () => order.push('b'));
    expect(order).toEqual(['a', 'b']);
  });

  it('installed: a macrotask runs between steps, so a tap queued mid-compose is handled', async () => {
    setComposeYield(() => new Promise((r) => setTimeout(r, 0)), 0);
    const order = [];
    const compose = (async () => {
      await composeStep(null, 'engine1', () => { order.push('engine1'); setTimeout(() => order.push('tap'), 0); });
      await composeStep(null, 'engine2', () => order.push('engine2'));
    })();
    await compose;
    expect(order).toEqual(['engine1', 'tap', 'engine2']);
  });

  it('the yield waits for the slice: short steps run back to back', async () => {
    let yields = 0;
    setComposeYield(() => { yields++; return new Promise((r) => setTimeout(r, 0)); }, 60_000);
    for (let i = 0; i < 5; i++) await composeStep(null, 's', () => i);
    expect(yields).toBe(0);
  });

  it('a superseded run stops at its next step', async () => {
    const run = newComposeRun();
    let ran = 0;
    await composeStep(run, 'a', () => ran++);
    run.superseded = true;
    await expect(composeStep(run, 'b', () => ran++)).rejects.toBeInstanceOf(ComposeSuperseded);
    await expect(composeYield(run)).rejects.toBeInstanceOf(ComposeSuperseded);
    expect(ran).toBe(1);
  });

  it('each step runs in one storage read scope', async () => {
    expect(DB.scopeGen()).toBe(0);
    expect(await composeStep(null, 'scoped', () => DB.scopeGen())).not.toBe(0);
  });
});
