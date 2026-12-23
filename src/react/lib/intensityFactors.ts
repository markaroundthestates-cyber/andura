// The kg factors of a lighter / harder day. A leaf: sessionLoad needs them, and the composer
// reaches sessionLoad through restOfLift.

/**
 * F2 #4 — RECONCILE the in-session ±% weight scale FACTORS from the Energy
 * Adjustment engine output, replacing the flat ×0.8 / ×1.15 constants Workout.tsx
 * used. This is NOT a third multiplier and NOT a new trigger: the caller's
 * intensityMod 3-state still GATES whether any scale happens — this only supplies
 * the MAGNITUDE. When the engine emits a DOWN direction with a real magnitude the
 * 'minus' factor becomes (1 − |pct|) (engine |pct| ≤ 0.15, so a SMALLER cut than
 * the old flat 0.8); UP supplies the 'plus' factor (1 + |pct|, ≤ 1.15, never a
 * bigger push). Absent / NONE direction → the legacy constant (byte-identical).
 * Pure.
 *
 * @param energyAdjustment engine direction + tier-gated magnitude, or null
 * @param deloadPctDecrement the ACTIVE deload's own intensity_pct_decrement (e.g.
 *   12.5) from plan.intensityModifier. Live 07-15 root-cause: the 'minus' scale fell
 *   back to the flat legacy ×0.8 even though the deload engine prescribed −12.5% —
 *   every set-1 target during a deload week ran 7.5pp lighter than the engine
 *   intended (60→48 instead of 60→52.5). When provided (>0), the minus factor is
 *   1 − pct/100; the legacy 0.8 remains the fallback for a minus with no modifier.
 * @returns { minus, plus } the multipliers for the intensityMod 'minus'/'plus' scale
 */
export function resolveIntensityFactors(
  energyAdjustment: { direction: 'UP' | 'DOWN' | 'NONE'; magnitudePct: number } | null,
  deloadPctDecrement?: number | null,
): { minus: number; plus: number } {
  const mag =
    energyAdjustment && Number.isFinite(energyAdjustment.magnitudePct)
      ? Math.abs(energyAdjustment.magnitudePct)
      : 0;
  // The deload engine's own prescribed decrement (percent points, e.g. 12.5) wins
  // over the flat legacy 0.8 whenever an active deload supplied one — the energy
  // adjustment (a fresher, per-session signal) still outranks both when DOWN.
  const deloadPct = Number(deloadPctDecrement);
  const minusFallback =
    Number.isFinite(deloadPct) && deloadPct > 0 && deloadPct < 100 ? 1 - deloadPct / 100 : 0.8;
  return {
    minus: energyAdjustment?.direction === 'DOWN' && mag > 0 ? 1 - mag : minusFallback,
    plus: energyAdjustment?.direction === 'UP' && mag > 0 ? 1 + mag : 1.15,
  };
}
