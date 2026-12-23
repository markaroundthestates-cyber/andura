// ══ DATA REGISTRY — Central source of truth for all localStorage keys ════════
// All key names, categories, and reset behavior live here.
// window.__dataRegistryEnabled is set in main.js once the registry is active.

// Stable training/nutrition data — deleted on fullReset, preserved by resetTestData
export const USER_DATA_KEYS = [
  'weights', 'kcals', 'prots', 'logs', 'readiness',
  'phase-override', 'phase-log', 'phase-change-date', 'bf-override',
  'pr-records', 'current-kcal', 'suppl-list', 'waters', 'workout-skips',
  'session-burns', 'wellbeing', 'notif-enabled', 'closed-days', 'muted',
  'onboarding-done', 'onboarding-completed', 'last-recalibration', 'sf.userConfig',
  'profile-history', 'dp-cal-factors',
  // Durable per-UID learned engine state — synced (firebase.js SYNC_KEYS) so they
  // MUST also reset locally (else they survive a fullReset while the cloud clears
  // them = shared-device cross-user bleed once a dp_*_v1 flag flips ON). Same
  // start-over semantic as dp-cal-factors. `tombstones` is the soft-delete ledger
  // (synced) — stale residue after a start-over, cleared for the same parity reason.
  'dp-strength-posterior', 'dp-recovery-constants', 'dp-exercise-pain',
  'dp-pain-memory', 'dp-log-quarantine', 'dp-zero-tries', 'dp-equipment-ladder', 'dp-equipment-obs', 'dp-temperament',
  'dp-fatigue-curve', 'dp-learned-volume', 'dp-pivot-prompts',
  'dp-nof1-preference', 'dp-nof1-experiment', 'dp-behavior-tuning', 'dp-gyms', 'tombstones',
  // the user's per-exercise exclusions ("Nu pot face asta" / "Aparat lipsa"), synced
  // last-write-wins from 2026-10-23 (sync_exclusions_lww_v1).
  'wv2-equipment-missing-exercises', 'wv2-exclusion-info', 'wv2-missing-equipment',
  // dp_lift_proposal_v1 — answers to "try X instead of Y?", synced last-write-wins.
  'dp-lift-proposals',
  // dp_crowded_station_v1 — when "Ocupat" was pressed, per gym and station, last-write-wins.
  'dp-busy-stations',
  // the ones pressed in the workout under way, moved there when it ends (device-local).
  'dp-busy-pending',
  // the user's machine settings per gym and exercise, synced last-write-wins.
  'dp-machine-notes',
  // dp_abs_direct_v1 — the direct-abs deficit gate's last state (device-local hysteresis).
  'abs-gate-open',
  // dp_behavioral_tier_v1 — when the behavioral tier first moved off the self-report, and
  // the tier it moved to (device-local hysteresis). A start-over must not inherit them:
  // the new account's first sessions would sit on the previous life's tier.
  'profileTier_lastChange_ts', 'profileTier_lastChange_tier',
  // dp_deload_pull_latch_v1 — this mesocycle's deload pull-forward, decided on its first W3 day
  // (synced last-write-wins, firebase.js LWW_SYNC_KEYS).
  'meso-deload-pull',
  // pain-cdl — the PainButton pain log, synced from 2026-12-21 (sync_pain_cdl_v1).
  'pain-cdl',
  // dp_meso_anchor_cap_v1 — the first session's ts once the history cap dropped it.
  'training-start-ts',
  // dp_energy_scale_v1 — the effective phase last seen + since when (scale settle window).
  'energy-phase-seen',
  // training-friends local cache (friends, unsent outbox, sent marks, own display name,
  // requests I sent);
  // the cloud copy is authoritative — cleared so a shared device doesn't keep the link.
  'wv2-partner', 'wv2-partner-outbox', 'wv2-partner-sent', 'wv2-partner-myname', 'wv2-partner-asked',
  // sync-lww-ts — per-key write stamps for the last-write-wins settings
  // (firebase.js LWW_SYNC_KEYS); a stale stamp after a start-over would block the
  // fresh cloud value, so it resets with the data it stamps.
  'sync-lww-ts',
  // sync-lww-sent — the stamp each mirror last reached the cloud with (push dirty-only).
  'sync-lww-sent',
  // debug-recent — synced cross-device RECENT debug slice (2026-07-06). Mirrors the
  // per-UID behavior archive's last-3-session slice; synced → must reset locally on a
  // start-over so a prior user's debug events don't bleed on a shared device.
  'debug-recent'
];

// Coach/session transient state — deleted by both resetTestData and fullReset
export const TEST_RESIDUE_KEYS = [
  'auto-recommendations', 'applied-recommendations',
  'early-stops', 'session-draft', 'peak-hours', 'step-streaks',
  'session-start-hours', 'session-ratings', 'dev-mode',
  'unavailable-equipment', 'equipment-occupied-session',
  'pattern-learning-cache', 'detected-patterns',
  'weak-group-cache', 'response-profile', 'steps-today',
  // typed_set_kept_v1 — the numbers typed for the set under way (device-local).
  'typed-set',
  // hold_timer_v1 — when the hold under way began (device-local).
  'hold-timer',
  // move_set_v1 — the engine's set notes as they were when this workout began (device-local).
  'set-learning-base',
];

// Subset of keys that trigger director cache invalidation when written (mirrored in firebase.js)
export const COACH_RELEVANT_KEYS = [
  'logs', 'readiness', 'phase-override', 'current-kcal', 'weights',
  'unavailable-equipment', 'equipment-occupied-session', 'applied-patterns',
  'session-burns', 'early-stops', 'workout-skips'
];

// Prefixes for keys generated at runtime with template literals
export const DYNAMIC_KEY_PREFIXES = [
  'ex-extra-sets-',  // dp.js: per-exercise extra sets
  'muscle-extra-',   // renderIdle.js: per-muscle extra sets
  'aa-cooldown-',    // aa.js: auto-adjustment cooldowns
  'backup-',         // autoBackup.js / dataCleanup.js: timestamped backups
];

// Keys that survive fullReset: device identity + UI preferences + last backup for undo.
// `data-owner-uid` (H1 shared-device fix) is the marker recording which uid the
// local Tier-0 data belongs to; it must survive a reset so the SAME user is not
// needlessly re-wiped on their next login, while a DIFFERENT uid still triggers
// the account-switch wipe (see util/dataReset.js enforceDataOwner).
export const PRESERVE_ON_RESET_KEYS = ['device-id', 'active-theme', 'last-backup', 'data-owner-uid', 'app-locale', 'andura-skin'];

// The account's look: app language + character theme, synced from 2026-12-22. "Reset all
// data" keeps them (PRESERVE_ON_RESET_KEYS); a sign-out or another account clears them
// (dataReset.js clearAccountChoices). After either of them changed other than by a tap
// (a pull, a sign-out), ACCOUNT_CHOICES_EVENT tells i18n and the theme store to read again.
export const ACCOUNT_CHOICE_KEYS = ['app-locale', 'andura-skin'];
export const ACCOUNT_CHOICES_EVENT = 'andura:choices';

// Coach Decision Log + derived behavioral state (ADR 011, 013, 014).
// Semantic: derived behavioral history, not raw input.
// resetTestData: PRESERVE (real history, not test residue).
// fullReset: WIPE (start-over semantic — fresh history for clean coaching).
export const CDL_KEYS = [
  'coach-decisions',
  'coach-decisions-aggregate',
  'coach-decisions-archive',
  'cdl-patterns',
  'applied-patterns',
];

// ══ SYNC CLASSIFICATION — how each synced key behaves under sync + delete ════
// SSOT (Hardening A5): every key in firebase.js SYNC_KEYS is classified into one
// of three sync-behavior categories. This is the single explicit answer to
// "what happens to key X when it syncs and when the user deletes from it":
//
//   'append-only'  — a CDL-style log: entries are appended + (rarely) superseded
//                    in place, NEVER reordered or overwritten by sync. The merge
//                    is a UNION by entry id/ts (firebase.js array branch) so a
//                    remote append and a local append both survive. Resetting
//                    these is a deliberate start-over (CDL_KEYS wiped on fullReset),
//                    NOT a per-entry user delete.
//   'mutable'      — profile / settings / per-day rollups (objects + scalars):
//                    last-write-wins. firebase.js merges objects as
//                    Object.assign(remote, local) (LOCAL wins on key collision)
//                    and keeps the local scalar. No per-entry delete semantics.
//   'deletable'    — a ts-indexed history array the user can delete entries from.
//                    Deletion writes a tombstone (util/tombstones.js) that the
//                    post-merge filter re-applies so a remote copy can't resurrect
//                    a deleted entry. These are exactly tombstones.js TS_INDEXED_KEYS.
//
// `coach-decisions` is BOTH append-only (its CDL semantic) AND ts-indexed, so the
// tombstone filter can scrub a resurrected CDL row — but the user does not delete
// individual CDL entries from the UI, so it is classified by its primary
// append-only semantic. `tombstones` itself is the delete-ledger (mutable map).
/** @typedef {'append-only'|'mutable'|'deletable'} SyncCategory */
/** @type {Readonly<Record<string, SyncCategory>>} */
export const SYNC_CLASSIFICATION = Object.freeze({
  // ── deletable — ts-indexed history, user-deletable, tombstone-protected ──
  'logs': 'deletable',
  'pr-records': 'deletable',

  // ── append-only — CDL log + derived behavioral history (union on sync) ──
  'coach-decisions': 'append-only',
  'coach-decisions-aggregate': 'append-only',
  'coach-decisions-archive': 'append-only',
  'cdl-patterns': 'append-only',
  'applied-patterns': 'append-only',
  'profile-history': 'append-only',
  'pain-cdl': 'append-only', // PainButton pain log + pain-cleared markers (union by ts)

  // ── mutable — objects/scalars, last-write-wins on sync ──────────────────
  'weights': 'mutable',
  'kcals': 'mutable',
  'prots': 'mutable',
  'waters': 'mutable',
  'wellbeing': 'mutable',
  'session-burns': 'mutable',
  'session-ratings': 'mutable',
  'muted': 'mutable',
  'notif-enabled': 'mutable',
  'suppl-list': 'mutable',
  'early-stops': 'mutable',
  'phase-log': 'mutable',
  'closed-days': 'mutable',
  'step-streaks': 'mutable',
  'steps-today': 'mutable',
  'bf-override': 'mutable',
  'phase-override': 'mutable',
  'current-kcal': 'mutable',
  'phase-change-date': 'mutable',
  'readiness': 'mutable',
  'unavailable-equipment': 'mutable',
  'sf.userConfig': 'mutable',
  'peak-hours': 'mutable',
  'session-start-hours': 'mutable',
  'auto-recommendations': 'mutable',
  'applied-recommendations': 'mutable',
  'session-draft': 'mutable',
  'workout-skips': 'mutable',
  'tombstones': 'mutable', // the soft-delete ledger itself (a merged map)
  'debug-recent': 'mutable', // cross-device RECENT debug slice (object keyed by event id, unioned via object-merge)

  // ── mutable — DP learned per-UID engine state (object-merge LWW on sync) ──
  // All are name-keyed or fixed-key OBJECT maps that the engine learns over time
  // and merges (remote ∪ local, local wins on collision). They are never
  // per-entry user-deleted (deletion = full reset, which CDL_KEYS-style wipes
  // them) and never an ordered append-log, so each is 'mutable'. Name-keyed maps
  // (firebase.js NAME_KEYED_SYNC_KEYS) round-trip via encode/decodeNameKeyed.
  'dp-cal-factors': 'mutable',
  'dp-strength-posterior': 'mutable',
  'dp-recovery-constants': 'mutable',
  'dp-exercise-pain': 'mutable',
  'dp-pain-memory': 'mutable',
  'dp-log-quarantine': 'mutable',
  'dp-zero-tries': 'mutable',
  'dp-equipment-ladder': 'mutable',
  'dp-equipment-obs': 'mutable',
  'dp-temperament': 'mutable',
  'dp-fatigue-curve': 'mutable',
  'dp-learned-volume': 'mutable',
  'dp-pivot-prompts': 'mutable',
  'dp-nof1-preference': 'mutable',
  'dp-nof1-experiment': 'mutable',
  'dp-behavior-tuning': 'mutable',
  'dp-gyms': 'mutable',
  'wv2-equipment-missing-exercises': 'mutable',
  'wv2-exclusion-info': 'mutable', // when and from where each exclusion was made (LWW)
  'meso-deload-pull': 'mutable', // the mesocycle's deload pull-forward latch (LWW)
  'app-locale': 'mutable', // app language (LWW)
  'andura-skin': 'mutable', // character theme {id, mode} (LWW)
  'wv2-partner-myname': 'mutable', // the name friends see (LWW)
  'wv2-missing-equipment': 'mutable', // missing equipment types (LWW)
  'dp-lift-proposals': 'mutable', // answers to lift proposals (LWW)
  'dp-busy-stations': 'mutable', // busy stations (LWW)
  'dp-machine-notes': 'mutable', // machine settings per gym and exercise (LWW)
});

// Returns all currently-stored keys that match a DYNAMIC_KEY_PREFIXES entry
export function getAllDynamicKeys() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && DYNAMIC_KEY_PREFIXES.some(p => k.startsWith(p))) keys.push(k);
  }
  return keys;
}
