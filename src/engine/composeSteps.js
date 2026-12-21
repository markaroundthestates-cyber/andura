// ══ COMPOSE STEPS — a plan compose that lets the UI breathe ══════════════════
// A plan compose is seconds of synchronous engine work on a low-end phone (A13,
// 2026-12-21: 1.8 → 4.4 s of blocked JS after a cold boot; taps and the sync
// callback queued behind it). Awaiting synchronous work never yields to the event
// loop, so the compose is cut into steps (each engine adapter, the plan, each
// exercise): before a step, an installed yield lets pending events run once a time
// slice is spent. Nothing installed (web, tests, sims) → no yield, same work.
//
// A run can also be superseded: a newer compose of the same plan (the stored state
// moved) marks the old run, which stops at its next step with ComposeSuperseded.

import { DB } from '../db.js';

/** @typedef {{ superseded: boolean }} ComposeRun */

/** @type {(() => Promise<void>)|null} */
let _yield = null;
let _sliceMs = 0;
let _sliceStart = 0;

const _now = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());

export class ComposeSuperseded extends Error {
  constructor() {
    super('compose superseded');
    this.name = 'ComposeSuperseded';
  }
}

/** @returns {ComposeRun} */
export function newComposeRun() {
  return { superseded: false };
}

/**
 * Install (or with null remove) the yield run between steps once `sliceMs` of work
 * ran since the last one. The yield must reach the macrotask queue (setTimeout).
 * @param {(() => Promise<void>)|null} fn @param {number} [sliceMs]
 */
export function setComposeYield(fn, sliceMs = 0) {
  _yield = typeof fn === 'function' ? fn : null;
  _sliceMs = sliceMs;
  _sliceStart = _now();
}

/**
 * Yield if the slice is spent, then stop if `run` was superseded.
 * @param {ComposeRun|null|undefined} run
 */
export async function composeYield(run) {
  if (_yield !== null && _now() - _sliceStart >= _sliceMs) {
    await _yield();
    _sliceStart = _now();
  }
  if (run && run.superseded) throw new ComposeSuperseded();
}

/**
 * One compose step: yield (see composeYield), then run SYNCHRONOUS `fn` in one
 * storage read scope.
 * @template T @param {ComposeRun|null|undefined} run @param {string} _name @param {() => T} fn
 * @returns {Promise<T>}
 */
export async function composeStep(run, _name, fn) {
  await composeYield(run);
  return DB.readScope ? DB.readScope(fn) : fn();
}
