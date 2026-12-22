import { DB, tod, todDate } from '../db.js';
import { KCAL_TARGET, PROT_TARGET } from '../constants.js';
import { nowDate as clockNowDate } from './clock.js';
import { isEnabled } from '../util/featureFlags.js';
import { computeACWR, acwrReadinessPenalty } from './muscleRecovery.js';

export const READINESS_PR   = 85;
export const READINESS_HIGH = 70;
export const READINESS_MED  = 55;
export const READINESS_LOW  = 40;

export const READINESS_LABELS = {
  1: { emoji: '😴', label: 'Epuizat', sub: 'Somn prost, energie zero' },
  2: { emoji: '😕', label: 'Obosit',  sub: 'Sub forma normala' },
  3: { emoji: '😐', label: 'Normal',  sub: 'Ok, standard' },
  4: { emoji: '😊', label: 'Bine',    sub: 'Somn bun, energie buna' },
  5: { emoji: '🔥', label: 'Excelent', sub: 'Ready to crush it' },
};

/**
 * @param {number | null | undefined} readinessInput
 * @param {number | null | undefined} kcalYesterday
 * @param {number | null | undefined} protYesterday
 * @param {number | null | undefined} targetKcal
 * @param {number | null | undefined} targetProt
 * @param {number} [nowMs] Injected epoch ms for the F6a #5 ACWR term; defaults to
 *   the real clock. Only read when dp_acwr_readiness_v1 is ON (else byte-identical).
 */
export function getReadinessScore(readinessInput, kcalYesterday, protYesterday, targetKcal, protTarget, nowMs) {
  // NOTE: the 5th positional param historically named `targetProt`; renamed to
  // `protTarget` here is a no-op (callers pass positionally) — keep the read below.
  const targetProt = protTarget;
  if (readinessInput == null) return null;
  /** @type {Record<number, number>} */
  const readinessPoints = { 5: 40, 4: 35, 3: 25, 2: 15, 1: 0 };
  let score = 60 + (readinessPoints[readinessInput] ?? 0);

  if (kcalYesterday != null && targetKcal) {
    const ratio = kcalYesterday / targetKcal;
    if (ratio < 0.70) score -= 20;
    else if (ratio < 0.85) score -= 10;
    else if (ratio < 0.95) score -= 5;
  }
  if (protYesterday != null && targetProt) {
    const ratio = protYesterday / targetProt;
    if (ratio < 0.70) score -= 10;
    else if (ratio < 0.85) score -= 5;
  }

  // F6a #5 — ACWR readiness penalty (flag-gated, ADDITIVE before the clamp). A
  // systemic acute:chronic workload SPIKE subtracts from the score so it can cross
  // the existing <60 hold EVEN on a good energy-check day ("you feel fine but
  // you've been piling on volume, hold today"). OFF → no read, no term → the score
  // is byte-identical. The penalty is bounded (acwrReadinessPenalty caps at 25) and
  // one-way (only ever LOWERS toward the existing hold; never raises) → the [10,100]
  // clamp + the one-way effect mean it can never crater the prescribed kg.
  if (isEnabled('dp_acwr_readiness_v1')) {
    // Read-only (computeACWR only loops): the shared parse, not a fresh 0.25 MB one per call.
    const logs = /** @type {any} */ (DB.getShared ? DB.getShared('logs') : DB.get('logs')) || [];
    const acwr = computeACWR(logs, nowMs == null ? Date.now() : nowMs);
    score -= acwrReadinessPenalty(acwr);
  }

  return Math.max(10, Math.min(100, Math.round(score)));
}

/**
 * @param {number | null | undefined} score
 * @param {{ isInCut?: boolean, hasHistory?: boolean }} [opts]
 *
 * `hasHistory` (default true pentru backward-compat engine callers) —
 * cand false (user fresh care NU a antrenat niciodata) NU promovam 'Zi de PR':
 * un PR-day claim e necinstit fara istoric de antrenament (nimic de batut).
 * Mirror semantics fatigue.js 'DATE INSUFICIENTE' gate (last4.length < 2).
 */
export function getReadinessVerdict(score, { isInCut = false, hasHistory = true } = {}) {
  if (score == null) return { key: null, label: null, color: 'var(--text3)', volumeMultiplier: 1.0, canPR: false };
  // Wave E4 — semantic `key` lets the React boundary translate the verdict
  // via i18n (coachEngine.readiness.labels.*). `label` keeps the canonical
  // RO string for backward-compat with engine tests + non-React callers.
  if (isInCut) {
    // In CUT, PR-urile sunt rare — nu promovam 'Zi de PR'
    if (score >= READINESS_PR)   return { key: 'SOLID',    label: 'Sesiune solida',    color: 'var(--green)',    volumeMultiplier: 1.0,  canPR: false };
    if (score >= READINESS_HIGH) return { key: 'NORMAL',   label: 'Sesiune normala',   color: 'var(--accent)',   volumeMultiplier: 1.0,  canPR: false };
    if (score >= READINESS_MED)  return { key: 'MODERATE', label: 'Sesiune moderata',  color: 'var(--accent2)',  volumeMultiplier: 0.85, canPR: false };
    if (score >= READINESS_LOW)  return { key: 'LIGHT',    label: 'Sesiune usoara',    color: 'var(--accent3)',  volumeMultiplier: 0.7,  canPR: false };
    return { key: 'REST',           label: 'Odihna',             color: 'var(--red)',      volumeMultiplier: 0,    canPR: false };
  } else {
    // Phase normala / BULK — logica originala. PR-day DOAR cand exista istoric:
    // user fresh (hasHistory=false) primeste 'Sesiune normala', NU 'Zi de PR'.
    if (score >= READINESS_PR && hasHistory) return { key: 'PR_DAY', label: 'Zi de PR',          color: 'var(--green)',    volumeMultiplier: isEnabled('dp_pr_day_normal_sets_v1') ? 1.0 : 1.1, canPR: true };
    if (score >= READINESS_HIGH) return { key: 'NORMAL',   label: 'Sesiune normala',   color: 'var(--accent)',   volumeMultiplier: 1.0,  canPR: false };
    if (score >= READINESS_MED)  return { key: 'MODERATE', label: 'Sesiune moderata',  color: 'var(--accent2)',  volumeMultiplier: 0.85, canPR: false };
    if (score >= READINESS_LOW)  return { key: 'LIGHT',    label: 'Sesiune usoara',    color: 'var(--accent3)',  volumeMultiplier: 0.7,  canPR: false };
    return { key: 'REST_RECOVER',   label: 'Odihneste-te',       color: 'var(--red)',      volumeMultiplier: 0,    canPR: false };
  }
}

/** @param {number} value */
export function saveReadiness(value) {
  /** @type {Record<string, number>} */
  const all = /** @type {any} */ (DB.get('readiness')) || {};
  all[tod()] = Number(value);
  DB.set('readiness', all);
}

export function getTodayReadiness() {
  /** @type {Record<string, number>} */
  const all = /** @type {any} */ (DB.get('readiness')) || {};
  return all[tod()] ?? null;
}

/**
 * Sterge raspunsul de readiness (energy-check) de AZI.
 *
 * Necesar pentru calea de anulare a unei sesiuni (start workout -> energy-check
 * scrie readiness via saveReadiness -> user RENUNTA). Un workout pornit-apoi-
 * anulat NU trebuie sa lase date: fara asta, getComputedReadinessScore citea in
 * continuare raspunsul efemer si Coach-ul afisa un scor fabricat (ex. "normal"
 * = 3 -> 85) desi user-ul nu are nicio sesiune reala. Doar o sesiune COMPLETATA
 * (finishSession) trebuie sa lase semnal de readiness. No-op cand nu exista azi.
 */
export function clearTodayReadiness() {
  /** @type {Record<string, number>} */
  const all = /** @type {any} */ (DB.get('readiness')) || {};
  if (!(tod() in all)) return;
  delete all[tod()];
  DB.set('readiness', all);
}

/**
 * @param {number | null} [targetKcal] tinta de kcal per-user (mentenanta reala) —
 *   threaded de la React boundary (readUserMaintenanceTDEE). Cand absent/null
 *   cade pe KCAL_TARGET flat (engine isolation + cold-start fara onboarding).
 * @param {number | null} [targetProt] tinta de proteine per-user (g/kg × greutate)
 *   — threaded de la React. Cand absent/null cade pe PROT_TARGET flat.
 * @param {number} [nowMs] Injected epoch ms; defaults to real clock.
 * @param {(dateISO: string) => { kcal?: number | null, protein?: number | null } | undefined} [food] what he ate that day.
 *
 * Audit HIGH: tinta flat 2000/180 penaliza nedrept un user mic care mananca
 * corect (Maria tinta 1400, mananca 1400 → ratio 0.7 vs flat 2000 → -20 puncte
 * gresit). Acum ratio-ul de adecvare nutritionala se calculeaza fata de tinta
 * REALA per-user (aceeasi sursa pe care o foloseste wrapper-ul de nutritie).
 */
export function getComputedReadinessScore(targetKcal, targetProt, nowMs, food) {
  const r = getTodayReadiness();
  if (r == null) return null;
  // §07.198-204: nowMs defaults to real clock → production byte-identical.
  const yesterday = nowMs == null ? clockNowDate() : new Date(nowMs); yesterday.setDate(yesterday.getDate()-1);
  const yDate = todDate(yesterday);
  /** @type {Record<string, number>} */
  const kcals = /** @type {any} */ (DB.get('kcals')) || {};
  /** @type {Record<string, number>} */
  const prots = /** @type {any} */ (DB.get('prots')) || {};
  // Per-user targets cand threaded (React boundary); altfel flat din constants.js.
  const kcalTarget = targetKcal != null && Number.isFinite(targetKcal) && targetKcal > 0 ? targetKcal : KCAL_TARGET;
  const protTarget = targetProt != null && Number.isFinite(targetProt) && targetProt > 0 ? targetProt : PROT_TARGET;
  // dp_readiness_food_v1 — the food log moved to the nutrition store; `kcals` / `prots`
  // have no writer any more, so yesterday's food never reached the score.
  const ate = isEnabled('dp_readiness_food_v1') ? food?.(yDate) : null;
  return getReadinessScore(r, ate?.kcal ?? kcals[yDate], ate?.protein ?? prots[yDate], kcalTarget, protTarget, nowMs);
}
