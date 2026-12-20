// ══ Forecast ledger while the app is open (the closed-app half: backgroundHealth.ts) ══
import { isLedgerDue, runMetabolicLedger } from '../../src/react/lib/metabolicLedger';
import { syncHealthConnect } from './healthConnect';

/** After each cloud pull, and only on the days something is due: import yesterday first. */
export function installMetabolicLedger(): void {
  window.addEventListener('andura:synced', () => {
    if (!isLedgerDue()) return;
    void syncHealthConnect({ requestIfMissing: false })
      .catch(() => null)
      .then(() => { runMetabolicLedger(); })
      .catch((e) => console.warn('[metabolicLedger] failed:', String(e)));
  });
}
