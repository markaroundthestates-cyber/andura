// Plan composes yield to the event loop on the phone (see src/engine/composeSteps.js):
// a compose is seconds of synchronous engine work on the A13, during which taps and
// the sync callback waited. A setTimeout(0) between steps lets the native event batches
// in, at most once per slice so the yields do not stretch the compose much (on RN a
// timer fires on a later frame). Jest keeps composes unsliced: fake timers would stall.
import { setComposeYield } from '../../src/engine/composeSteps.js';

const SLICE_MS = 40;

export function installComposeYield(): void {
  if (typeof process !== 'undefined' && process.env?.JEST_WORKER_ID) return;
  setComposeYield(() => new Promise<void>((resolve) => setTimeout(resolve, 0)), SLICE_MS);
}
