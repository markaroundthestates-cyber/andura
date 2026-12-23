// ══ FIREBASE SYNC ═══════════════════════════════════════════
//
// §35-H4 audit note — Andura uses Firebase Realtime Database (RTDB), NOT
// Firestore. Limits: per-node max payload 256MB (RTDB) — NOT Firestore 1MB/doc.
// `users/{uid}` whole-tree PUT in syncToFirebase below stays well under
// realistic per-user volumes (~10-100KB typical SYNC_KEYS payload). Tier 2
// archive (>180d) deferred per ADR 020 + tier2Stub.js — when shipped, archive
// path WILL use Firestore (per ADR 002 REST) — at that point document size
// limit 1MB/doc applies; mitigation via sub-collection chunking per uid.
//
// §25-H3 audit fix — Idempotency keys NA for Firebase RTDB REST architecture.
// Rationale: RTDB PUT to a path is idempotent by design (last-write-wins per
// Firebase docs, the path itself is the unique resource identifier — repeating
// the same PUT does not duplicate writes, only overwrites the same node with
// the same payload). DELETE is similarly path-based + idempotent. POST (push)
// auto-generates push IDs server-side, so client retry could in theory create
// dupes — but Andura sync flow uses PUT exclusively (syncToFirebase writes
// `users/{uid}` as whole-tree update, syncFromFirebase reads only, dataCleanup
// uses DELETE). Identity Toolkit endpoints (signInWithIdp, sendOobCode) accept
// no idempotency-key header per their OpenAPI spec, and any retry produces
// the same outcome (existing token returned OR another magic link mailed —
// throttled separately by lastMagicLinkSent §4-H3). No client-side idempotency
// keys required.
//
import { DB } from './db.js';
import { toast } from './ui/toast.js';
import { logger } from './util/logger.js';
import { ACCOUNT_CHOICE_KEYS, ACCOUNT_CHOICES_EVENT, COACH_RELEVANT_KEYS, DYNAMIC_KEY_PREFIXES } from './util/dataRegistry.js';
import { getAuthState, getIdToken } from './auth.js';
import { isEnabled } from './util/featureFlags.js';
import { recordContradictedBy } from './engine/prEngine.js';
import { laterRow } from './util/correctedRow.js';
import { applyTombstoneFilter, liveTombstones } from './util/tombstones.js';
import { DATA_OWNER_UID_KEY, ownedByAnother } from './util/dataOwner.js';
import { activityLogOn, activityLogOffForAccount, newestActivityChoice, nobodyLoggedSince, OLD_COPY_DELETED_KEY } from './util/activityLog.js';
import { markUnsent, settleUnsent, takeUnsent, unsentNodes } from './util/unsent.js';

// §4-H4 audit fix — env-var (build-time inject via deploy.yml secret
// VITE_FIREBASE_RTDB_URL). The prior hardcoded PROD RTDB fallback was REMOVED:
// any build WITHOUT the env var (dev/preview/local) silently hit PRODUCTION user
// data — zero dev/prod separation, prod-pollution risk. The deploy workflow
// already injects this secret at build time (.github/workflows/deploy.yml), so
// requiring it does not break the live deploy; misconfigured builds now fail
// LOUD instead of silently reading/writing prod.
export const FIREBASE_URL = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_FIREBASE_RTDB_URL) || '';

// §B011-style audit fix — startup assert: fail fast if VITE_FIREBASE_RTDB_URL is
// missing. Mirrors the FIREBASE_API_KEY placeholder guard in auth.js (D040
// lesson: silent fallback masked broken Magic Link for weeks; here a silent PROD
// fallback masked the dev/prod data-separation gap). PROD build missing the var
// throws at boot (deploy must inject the secret); DEV build warns loud so local
// dev knows to set VITE_FIREBASE_RTDB_URL in .env.local before any Firebase op.
if (!FIREBASE_URL) {
  const isProd = typeof import.meta !== 'undefined' && import.meta.env?.PROD === true;
  const msg = '[firebase] VITE_FIREBASE_RTDB_URL is not set — Firebase sync disabled. Set the VITE_FIREBASE_RTDB_URL build env var (deploy.yml secret) or add it to .env.local for local dev. The hardcoded PROD fallback was removed to prevent dev/preview builds silently hitting production data.';
  if (isProd) {
    throw new Error(msg);
  }
  if (typeof console !== 'undefined') console.warn(msg);
}

// Legacy literal — preserved as migration source for Daniel's pre-Beta
// account ONLY. Per §AMENDMENT 2026-05-04.4 + §56.4.1, post-auth Daniel,
// `users/daniel` data migrates one-time → `users/{uid}` via existing
// 2026-05-02-auth-path-migration runner. NEVER returned by getUserPath()
// in Anonymous mode (was BUG 2 root cause — see §56.1.3 below).
export const LEGACY_USER_PATH = 'users/daniel';

// Back-compat alias preserved pentru consumers care inca refera explicit
// the legacy literal pentru migration source. Will be removed cand
// Faza 3 Anonymous sunset complete (post-Beta v1.5 per §56.9.1).
export const USER_PATH = LEGACY_USER_PATH;

/**
 * Resolve the per-user RTDB path. Per §AMENDMENT 2026-05-04.1 + §56.1.3
 * (BUG 2 root cause resolution LOCKED V1):
 *
 *   - Firebase Auth uid present → `users/<uid>`
 *   - Anonymous mode (`getAuthState() === null`) → **null**
 *
 * Anonymous mode = app ruleaza exclusiv local IndexedDB (per §56.1.2
 * Faza 1-2 fallback local-first preserved). Toate apelurile Firebase
 * API blocate cand path null → bucla 401 eliminata mecanic per
 * §36.80 BUG 2 RESOLUTION.
 *
 * Consumers (`fbGet`/`fbSet`/`fbRemove`/`syncToFirebase`/`syncFromFirebase`/
 * `clearFirebaseKeys`) deja short-circuit clean cand userPath null —
 * no-op silent, NU error toast (per §AMENDMENT 2026-05-04.1 graceful).
 *
 * @returns {string|null}
 */
export function getUserPath() {
  const auth = getAuthState();
  if (auth?.uid) return `users/${auth.uid}`;
  return null;
}

/** The account's path, or null while this device still holds another account's data (a switch
 *  whose wipe has not run yet): nothing is read into that data and none of it is sent. */
function _syncPath() {
  const auth = getAuthState();
  return auth?.uid && !ownedByAnother(auth.uid) ? getUserPath() : null;
}

// §25-M2 audit fix — forward-compat schema version stamped on the user-doc
// whole-tree write (syncToFirebase). Read side (syncFromFirebase) treats an
// absent `_schemaVersion` as v1 (legacy docs predate this field). Additive
// only — no migration logic yet; bump + add a transform here when a future
// breaking RTDB shape change ships.
export const USER_DOC_SCHEMA_VERSION = 1;

// NOTE: 'photos' is intentionally excluded — base64 images are too large for Firebase RTDB free tier.
// Photos are stored locally only. Users should be aware they are NOT backed up to the cloud.
export const SYNC_KEYS = ['weights','kcals','prots','waters','wellbeing','logs','session-burns','session-ratings','muted','notif-enabled','suppl-list','early-stops','pr-records','phase-log','closed-days','step-streaks','steps-today','bf-override','phase-override','current-kcal','phase-change-date','readiness','unavailable-equipment','sf.userConfig', // sf.userConfig — bio + targetKg + equipment prefs (per audit night 2026-04-26 + ADR sync drift finding)
  'peak-hours','session-start-hours','auto-recommendations','applied-recommendations','applied-patterns','session-draft','workout-skips','coach-decisions','coach-decisions-aggregate','coach-decisions-archive','cdl-patterns',
  'profile-history', // profile-history — onboarding Q1-Q5 + reconciliation events (per ADR 014 §6)
  'tombstones',      // tombstones — Memory Paradox hotfix (Batch B Task 2): localStorage soft-delete tracking (per ADR_MULTI_TENANT_AUTH_v1 + future T&B Faza 1+2)
  'debug-recent',    // debug-recent — cross-device RECENT debug slice (2026-07-06, flag debug_recent_sync_v1). Object KEYED BY EVENT ID (id -> BehaviorEvent) so the object-merge (Object.assign local-wins) UNIONS ids across devices: a PC you never trained on shows the phone's last-3-session debug events. Written by debugLog.mirrorRecent (bounded to last 3 sessions); the full IDB behavior archive stays local-only, only this bounded slice syncs.
  'dp-cal-factors',  // dp-cal-factors — DP persistent per-exercise machine-calibration factors (object engineName -> {kgFactor,n}); object-merge sync, learned per-UID, durable across sessions/devices
  'dp-strength-posterior', // dp-strength-posterior — F3 #2 per-exercise Kalman strength latent (object engineName -> {mu,sigma,lastObsTs,n}); name-keyed object-merge sync, learned per-UID, durable across sessions/devices
  'dp-recovery-constants', // dp-recovery-constants — F3 #5 per-user learned per-muscle recovery hours (object muscleHead -> {hours,n}); muscle keys are EN underscore tokens (Firebase-safe, NOT name-keyed); object-merge sync, learned per-UID, durable
  'dp-exercise-pain', // dp-exercise-pain — F4 #8 per-exercise pain/skip deprioritize (object engineName -> {skips,lastSkipTs}); name-keyed object-merge sync, learned per-UID, durable across sessions/devices
  'dp-pain-memory', // dp-pain-memory — F7 #64 PERSISTENT pain pin + proactive substitute (object engineName -> {region,intensity,pinnedTs,substitute}); non-decaying, held until cleared; name-keyed object-merge sync (NAME_KEYED_SYNC_KEYS), learned per-UID, durable across sessions/devices
  'dp-log-quarantine', // dp-log-quarantine — F7 #65 reversible log-outlier ledger (object engineName -> [{ts,w,reps,z}]); outlier sets excluded from learning but kept in logs; "asta a fost real" reverts; name-keyed object-merge sync (NAME_KEYED_SYNC_KEYS), per-UID, durable across sessions/devices
  'dp-zero-tries', // dp-zero-tries — dp_zero_reps_v1 loads he could not lift once (object engineName -> [{ts,kg,g?}], dp/zeroTry.js); evidence only, never a logged set; name-keyed (NAME_KEYED_SYNC_KEYS), last-write-wins (LWW_MAP_KEYS), per-UID, durable
  'dp-equipment-ladder', // dp-equipment-ladder — F4 #10 learned per-gym load increment (object engineName -> {step,n}); name-keyed object-merge sync, learned per-UID, durable across sessions/devices
  'dp-equipment-obs', // dp-equipment-obs — F4 #10/E template-match accumulator feeding the learned ladder (object engineName -> {observed loads}); name-keyed object-merge sync (audit 2026-06-12: was device-local while its comment claimed synced → the per-gym learning reset on device-switch; now durable like its sibling dp-equipment-ladder)
  'dp-temperament', // dp-temperament — F4 #3 per-user temperament RIR bias sandbagger vs grinder (object engineName|'global' -> {bias,n}); name-keyed object-merge sync (the reserved 'global' key carries the cross-lift trait), learned per-UID, durable across sessions/devices
  'dp-fatigue-curve', // dp-fatigue-curve — F6a #20 per-user per-exercise reps-drop-off curve (object engineName -> {dropIndex,n}); name-keyed object-merge sync, learned per-UID, durable across sessions/devices
  'dp-learned-volume', // dp-learned-volume — F6b V1 #10 per-user learned per-muscle productive volume band (object ISRAETEL-EN-muscle -> {mev,mav,n}); muscle keys are EN tokens (Firebase-safe, NOT name-keyed, same as dp-recovery-constants); object-merge sync, learned per-UID, durable
  'dp-pivot-prompts', // dp-pivot-prompts — F6b V4 #15 goal-pivot re-prompt anti-spam bookkeeping (fixed-key object {lastRepromptMs,lastConfirmMs,lastGoalShiftMs,repromptCountThisYear}); the goal-shift anchor evaluateReprompt expects (phase-change-date records NUTRITION phase, NOT goal); per-UID, durable
  'dp-nof1-preference', // dp-nof1-preference — F6c #34 per-exercise N-of-1 kept preference (object engineName -> {arm:'volume'|'intensity',decidedTs,slopeA,slopeB}); name-keyed object-merge sync (in NAME_KEYED_SYNC_KEYS), learned per-UID, durable across sessions/devices
  'dp-nof1-experiment', // dp-nof1-experiment — F6c #34 single in-flight experiment state (fixed-key object {exercise,arm,sessionsInArm,slopeArmA}); only ONE lift at a time; exercise NAME lives in a VALUE field (Firebase-safe — NOT a key), so NOT name-keyed; per-UID, durable
  'dp-behavior-tuning', // dp-behavior-tuning — #59 D107 behavioral-log distillation → per-user tuning (fixed-key object {ratingRirOffset:{offset,n}}); a GLOBAL per-user rating-semantic offset (NOT name-keyed, like dp-pivot-prompts); object-merge sync, learned per-UID, durable across sessions/devices
  'wv2-equipment-missing-exercises', // wv2-equipment-missing-exercises — the user's per-exercise exclusions ("Nu pot face asta" in the library / "Aparat lipsa"): string[] of EN canonical names. Was device-local (founder 2026-10-23: lost on a phone switch, and the exclusions set for his friend's back could not reach his phone); last-write-wins sync (LWW_SYNC_KEYS, sync_exclusions_lww_v1), per-UID, durable
  'wv2-exclusion-info', // wv2-exclusion-info — when and from where each exclusion above was made (object engineName -> {ts,src}); name-keyed, last-write-wins (LWW_MAP_KEYS). Apart from the list because older versions read that as string[]
  'dp-gyms', // dp-gyms — per-gym curated equipment stacks ("Sala mea" 2026-07-02): {activeId, gyms:{[id]:{id,name,stacks:{[equipType]:number[]}}}}. Fixed-shape object; ids are gym_<ts> + equipType tokens (Firebase-safe → NOT name-keyed, like dp-pivot-prompts) — except the nested per-gym `equivalents` name map, encoded by _toCloud; last-write-wins sync (LWW_SYNC_KEYS), per-UID, durable across sessions/devices
  'meso-deload-pull', // meso-deload-pull — dp_deload_pull_latch_v1 {meso, pulled}: this mesocycle's W3 deload pull-forward. Was device-local (Codex fix-review 12-16 prog #3): a second device opened first in W4 had no latch and deloaded again; last-write-wins sync (LWW_SYNC_KEYS), per-UID
  'pain-cdl', // pain-cdl — PainButton append-only pain log [{type:'pain'|'pain-cleared', region, intensity?, ts}] read by exclusions / recovery / the injured day cap. Was device-local (probe midweek1221): a pain told on the phone excluded lifts there but not on the PC. Array union by ts (append-only), sync_pain_cdl_v1, per-UID
  // Choices that lived only on the phone, so a reinstall lost them (audit 2026-12-22); see MIRROR_ONLY_KEYS.
  'app-locale', // app-locale — the language the user picked ('en' | 'ro'); i18n reads its own copy, sf.locale
  'andura-skin', // andura-skin — character theme {id, mode}; a build without that pack shows the classic look and keeps the id
  'wv2-partner-myname', // wv2-partner-myname — the name friends see
  'dp-lift-proposals', // dp-lift-proposals — answers to "try X instead of Y?" (engine/liftProposalStorage.js)
  'dp-busy-stations', // dp-busy-stations — when "Ocupat" was pressed, per gym and station (engine/crowdedStations.js)
  'dp-machine-notes', // dp-machine-notes — the user's settings per gym and exercise ("gym|exercise" -> {note}); name-keyed, last-write-wins (LWW_MAP_KEYS), never sent to friends (engine/dp/machineNotes.js)
  'wv2-missing-equipment', // wv2-missing-equipment — equipment types the user has no access to (Aparate lipsa picker)
];

// Last-write-wins keys kept in the account ONLY as their `_lww_` mirror. No older version
// knows them, so a plain copy would serve nobody.
const MIRROR_ONLY_KEYS = Object.freeze(['app-locale', 'andura-skin', 'wv2-partner-myname', 'wv2-missing-equipment', 'dp-lift-proposals', 'dp-busy-stations', 'dp-machine-notes']);

/** sync_pain_cdl_v1 — pain-cdl joins the flat sync only with its flag; the activity log
 *  only while its switch is on. @param {string} k */
const _flatSynced = (k) => (k !== 'pain-cdl' || isEnabled('sync_pain_cdl_v1')) && (k !== 'debug-recent' || activityLogOn())
  && (!MIRROR_ONLY_KEYS.includes(k) || isEnabled('sync_lww_settings_v1'));

// RTDB key sanitizer — Firebase Realtime Database forbids `. $ # [ ] /` in node
// keys (any path/PATCH-body key containing one returns 400 Bad Request). The
// localStorage key `sf.userConfig` carries a dot, so EVERY remote op on it
// (PATCH write, GET read, DELETE) 400'd — its bio/targetKg/equipment config
// never synced to the cloud and the reset DELETE threw the visible console
// error. Map the localStorage key → a valid REMOTE node name CONSISTENTLY at
// every push/pull/delete site so it round-trips. The localStorage key itself is
// unchanged (only the cloud node name is sanitized). No migration needed: the
// dotted node never wrote successfully, so there is no prior remote data.
/** @param {string} localKey @returns {string} */
export function fbKey(localKey) {
  return localKey.replace(/[.$#[\]/]/g, '_');
}

// ── Name-keyed value encoding (forbidden-char-safe, REVERSIBLE) ──────────────
// fbKey() above only sanitizes the TOP-LEVEL SYNC_KEYS node names. Some sync
// VALUES are objects keyed by FREE-TEXT exercise names (e.g. `dp-cal-factors` =
// {engineName -> {kgFactor,n}}). Exercise names can carry Firebase-forbidden key
// chars `. $ # [ ] /` (founder live: "Pec Deck / Cable Fly" has a `/`). Because
// syncToFirebase sends ONE atomic PATCH, a single forbidden NESTED key made RTDB
// REST reject the ENTIRE batch with 400 — all sync (weights, logs, kcals…)
// silently stopped persisting to the cloud from that point on. localStorage kept
// working, so one device looked fine while a new browser saw stale/empty data.
//
// A naive replace(/[.$#[\]/]/g,'_') is IRREVERSIBLE — "Pec Deck / Cable Fly" and
// "Pec Deck _ Cable Fly" collide, and the engine reads factors by EXACT name. So
// the at-risk maps are serialized to the cloud as an ARRAY of {name, ...rest}
// entries: array indices become the (numeric, always-valid) RTDB keys and the
// real exercise name lives in a VALUE field. Round-trip is lossless — decode
// rebuilds the exact object so DP._calFactor finds its factor by name. The
// localStorage copy is NEVER touched; only the cloud representation changes.
//
// SYNC_KEYS whose value is a free-text-name-keyed object. Audited 2026-06-06:
// `dp-cal-factors` is the only one (pr-records/coach-decisions/logs are arrays;
// step-streaks/sf.userConfig are fixed-key objects). Listed so any future
// name-keyed map opts in by key name alone.
export const NAME_KEYED_SYNC_KEYS = Object.freeze(['dp-cal-factors', 'dp-strength-posterior', 'dp-exercise-pain', 'dp-pain-memory', 'dp-log-quarantine', 'dp-zero-tries', 'dp-equipment-ladder', 'dp-equipment-obs', 'dp-temperament', 'dp-fatigue-curve', 'dp-nof1-preference', 'wv2-exclusion-info', 'dp-machine-notes']);

// Reserved sentinel key for the scalar/array wrapper (audit 2026-06-07 L-1).
// A non-object value is wrapped under this key instead of the ambiguous `value`
// so decode can ALWAYS round-trip — even a future name-keyed map whose object
// value's only key is literally `value` (the old wrapper collided with that and
// silently decoded the object back to a scalar). The `__` prefix can't collide
// with a real free-text-name-keyed object's own keys (engine maps use plain
// names like kgFactor/n).
const NAME_KEYED_SCALAR_SENTINEL = '__nk_scalar__';

// Encode a free-text-name-keyed object → array of {name, ...rest} for the cloud.
// Non-object input is returned untouched (defensive: never corrupt a scalar).
/** @param {unknown} obj @returns {unknown} */
export function encodeNameKeyed(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj;
  return Object.keys(/** @type {Record<string, unknown>} */ (obj)).map(name => {
    const v = /** @type {Record<string, unknown>} */ (obj)[name];
    return (v && typeof v === 'object' && !Array.isArray(v))
      ? { name, .../** @type {Record<string, unknown>} */ (v) }
      : { name, [NAME_KEYED_SCALAR_SENTINEL]: v };
  });
}

// Decode the cloud array of {name, ...rest} back → exact original object. Tolerant
// of the LEGACY plain-object shape too (a value that already round-tripped before
// this fix, or a valid all-safe-key map): a non-array is returned untouched so the
// existing merge path handles it. Entries missing a string `name` are skipped.
//
// Scalar/array values are recognized ONLY by the reserved sentinel key
// (NAME_KEYED_SCALAR_SENTINEL) — unambiguous, so an object value whose only key
// is literally `value` round-trips as an object (the old `value`-wrapper heuristic
// collided with that and silently collapsed it to a scalar — audit L-1). The sole
// name-keyed SYNC_KEY (`dp-cal-factors`) only ever holds {kgFactor,n} OBJECT values
// (never a bare scalar), so no real pre-sentinel cloud data relied on a `value`
// wrapper — dropping that branch is lossless for existing data and removes the trap.
/** @param {unknown} arr @returns {unknown} */
export function decodeNameKeyed(arr) {
  if (!Array.isArray(arr)) return arr;
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const entry of arr) {
    if (!entry || typeof entry !== 'object' || typeof entry.name !== 'string') continue;
    const { name, ...rest } = entry;
    out[name] = (NAME_KEYED_SCALAR_SENTINEL in entry && Object.keys(rest).length === 1)
      ? rest[NAME_KEYED_SCALAR_SENTINEL] // unambiguous scalar/array unwrap
      : rest; // object value — keep as-is (round-trips exactly)
  }
  return out;
}

// dp-gyms nests a FREE-TEXT-name-keyed map inside each gym: `equivalents`
// ({fromEngineName -> toEngineName}, Sala mea 2026-08-28). The editor offers every
// logged name as a source, so picking "Pec Deck / Cable Fly" put a `/` in a nested
// key → the same whole-PATCH 400 that NAME_KEYED_SYNC_KEYS closed for the learned
// maps. Only the nested name-keyed maps (`equivalents`, `labels`) are encoded (array of {name, ...}); stacks/ids stay as-is.
// A pre-fix client reading the array shape sees no equivalences (gymEquivalentFor
// rejects arrays) — degraded, never broken.
/** @param {unknown} state @param {(m: unknown) => unknown} fn */
function _mapGymEquivalents(state, fn) {
  const s = /** @type {any} */ (state);
  if (!s || typeof s !== 'object' || Array.isArray(s) || !s.gyms || typeof s.gyms !== 'object') return state;
  /** @type {Record<string, unknown>} */
  const gyms = {};
  for (const [id, g] of Object.entries(s.gyms)) {
    if (!g || typeof g !== 'object') { gyms[id] = g; continue; }
    const { equivalents, labels } = /** @type {any} */ (g);
    gyms[id] = {
      .../** @type {any} */ (g),
      ...(equivalents ? { equivalents: fn(equivalents) } : {}),
      ...(labels ? { labels: fn(labels) } : {}),
    };
  }
  return { ...s, gyms };
}

/** Cloud shape of one SYNC_KEY value (forbidden-char-safe). @param {string} k @param {unknown} v */
function _toCloud(k, v) {
  if (NAME_KEYED_SYNC_KEYS.includes(k)) return encodeNameKeyed(v);
  if (k === 'dp-gyms') return _mapGymEquivalents(v, encodeNameKeyed);
  return v;
}

/** Inverse of _toCloud (tolerant of the legacy plain shape). @param {string} k @param {unknown} v */
function _fromCloud(k, v) {
  if (NAME_KEYED_SYNC_KEYS.includes(k)) return decodeNameKeyed(v);
  if (k === 'dp-gyms') return _mapGymEquivalents(v, decodeNameKeyed);
  return v;
}

// ── Last-write-wins for SETTING-shaped keys (founder 2026-10-01) ─────────────
// The pull merge is "local wins": a scalar keeps the local value, an object is a
// SHALLOW Object.assign(remote, local). Right for date-keyed history, wrong for a
// setting: a change made on one device never reaches another that already holds a
// value. Founder live: he switched to CUT on 07-12 (phase-log carries the entry)
// but phase-override stayed STRENGTH for 2.5 months, so every "on a cut" branch
// read STRENGTH; and dp-gyms' whole `gyms` subtree is ONE top-level key, so an
// edit from elsewhere (same-machine equivalences) could never land.
// These keys carry a per-key write time: DB.set stamps it, the push mirrors
// {ts, v} under `_lww_<node>` (a node pre-LWW clients never write, so their stale
// push of the plain key cannot erase a newer edit), and the pull adopts a STRICTLY
// newer remote stamp. No stamp anywhere → the legacy merge, byte-identical.
// The LEARNED engine state joins them (sync_lww_learned_v1, 2026-10-09): object-merged
// local-wins, every device kept its own learned copy and the cloud held whichever
// opened last — a second device of the founder's pushed its old copy over the phone's.
// Learners build on what the device pulled at boot, so the last device to learn is right.
export const LWW_LEARNED_KEYS = Object.freeze(['dp-cal-factors', 'dp-strength-posterior', 'dp-recovery-constants', 'dp-equipment-ladder', 'dp-equipment-obs', 'dp-temperament', 'dp-fatigue-curve', 'dp-learned-volume', 'dp-behavior-tuning']);
// The user's exclusion list is a SETTING (an un-exclude must stick), so it is last-
// write-wins too — but a device's list that predates the sync (never stamped) is
// unioned on the first adopt, not replaced (sync_exclusions_lww_v1, 2026-10-23).
const LWW_UNION_FIRST_KEYS = Object.freeze(['wv2-equipment-missing-exercises']);
// Maps whose entries the user CLEARS (sync_lww_maps_v1, audit 2026-12-21): object-merged
// both ways, a cleared pain pin, a deleted invented readiness score, a dropped N-of-1
// preference or quarantine came straight back from the other device's copy. Last-write-
// wins makes a clear stick; a device's map that predates the sync is unioned on the first
// adopt (like the exclusions), so neither side's pins are lost in the switch.
const LWW_MAP_KEYS = Object.freeze(['dp-pain-memory', 'readiness', 'dp-nof1-preference', 'dp-log-quarantine', 'dp-zero-tries', 'wv2-exclusion-info', 'dp-machine-notes']);
export const LWW_SYNC_KEYS = Object.freeze([...new Set(['phase-override', 'phase-change-date', 'dp-gyms', ...LWW_UNION_FIRST_KEYS, ...LWW_LEARNED_KEYS, 'meso-deload-pull', 'bf-override', ...LWW_MAP_KEYS, ...MIRROR_ONLY_KEYS])]);
// Choices made before they were synced carry no write time. They get this one at the first
// start of a version that syncs them (_claimChoices): sent to an account that has none, beaten
// by any real change. Two such choices tie: each device keeps its own, the account keeps the
// first one sent, and the next real change on any device wins everywhere.
const CLAIMED_KEYS = Object.freeze([...MIRROR_ONLY_KEYS, 'bf-override']);
const BEFORE_SYNC_TS = 1;
// Except the missing equipment: two such lists are joined, so neither phone starts offering what
// its user said is missing. The joined list counts up from BEFORE_SYNC_TS, one per phone, so any
// real change still beats it, also one that takes an item off.
const JOINED_BEFORE_SYNC = 'wv2-missing-equipment';
/** @param {unknown} ts a write time given to choices from before the sync, not by a clock */
const _isBeforeSync = (ts) => typeof ts === 'number' && ts < 1e6;
export const LWW_CLOUD_NODES = Object.freeze(LWW_SYNC_KEYS.map((k) => `_lww_${fbKey(k)}`));
const LWW_TS_KEY = 'sync-lww-ts';
// The stamp each key's mirror last reached the cloud with (Codex audit 12-15, sync #6).
// A push mirrors only keys written HERE since: a phone that had not pulled re-sent its
// old {ts, v} over a newer gym / phase edit made on the PC, until the PC booted again.
const LWW_SENT_KEY = 'sync-lww-sent';
let _lwwPulling = false;

/** @returns {Record<string, number>} */
function _lwwSent() {
  const s = DB.get(LWW_SENT_KEY);
  return (s && typeof s === 'object' && !Array.isArray(s)) ? { .../** @type {Record<string, number>} */ (s) } : {};
}

/** This device has read the account: from here on the later write wins whole. 0 = nothing sent. */
function _markMet() {
  const sent = _lwwSent();
  if (LWW_SYNC_KEYS.every((k) => sent[k] !== undefined)) return;
  _origSet(LWW_SENT_KEY, { ...Object.fromEntries(LWW_SYNC_KEYS.map((k) => [k, 0])), ...sent });
}

/** @param {string} k */
function _lwwActive(k) {
  return LWW_SYNC_KEYS.includes(k)
    && (!LWW_LEARNED_KEYS.includes(k) || isEnabled('sync_lww_learned_v1'))
    && (!LWW_UNION_FIRST_KEYS.includes(k) || isEnabled('sync_exclusions_lww_v1'))
    && (!LWW_MAP_KEYS.includes(k) || isEnabled('sync_lww_maps_v1'));
}

/** Would RTDB keep anything of this value? (null, [] and {} vanish on write.) @param {unknown} v @returns {boolean} */
function _cloudKeeps(v) {
  return v != null && (typeof v !== 'object' || Object.values(v).some(_cloudKeeps));
}

/** @returns {Record<string, number>} */
function _lwwStamps() {
  const s = DB.get(LWW_TS_KEY);
  return (s && typeof s === 'object' && !Array.isArray(s)) ? { .../** @type {Record<string, number>} */ (s) } : {};
}

// Collapse a pr-records array to ONE entry per exercise (`ex`), keeping the higher
// Epley e1RM (kg*(1+reps/30)); tie → newer ts. The cross-device array merge dedups
// by `ts`, so two devices that each set a PR for the same exercise (distinct ts)
// both survive — this restores the store's one-per-exercise curation invariant.
// A record whose set was corrected since (the log row says another load) is dropped first,
// or the other device's stale copy wins the max and comes back for good.
function dedupPrRecordsByEx(records) {
  if (!Array.isArray(records)) return records;
  const contradicted = recordContradictedBy(DB.get('logs') ?? []);
  const byEx = new Map();
  const e1rm = (kg, reps) => (kg > 0 && reps > 0 ? kg * (1 + reps / 30) : 0);
  for (const r of records) {
    if (!r || typeof r.ex !== 'string' || r.ex.length === 0 || contradicted(r)) continue;
    const prev = byEx.get(r.ex);
    if (!prev) { byEx.set(r.ex, r); continue; }
    const a = e1rm(r.kg, r.reps);
    const b = e1rm(prev.kg, prev.reps);
    if (a > b || (a === b && (r.ts || 0) > (prev.ts || 0))) byEx.set(r.ex, r);
  }
  return [...byEx.values()];
}

function getDeviceId() {
  let id = localStorage.getItem('device-id');
  if (!id) { id = 'dev-' + Math.random().toString(36).slice(2,10); localStorage.setItem('device-id', id); }
  return id;
}

// ── Auth-aware URL builder ───────────────────────────────────────────────
// Appends `?auth=<idToken>` when an idToken is provided. Per Firebase docs,
// REST endpoints accept the idToken as query param for per-uid rule
// enforcement. Token is fetched proactively (auto-refresh inside getIdToken).
/** @param {string} fullPath */
async function _buildUrl(fullPath) {
  const token = await getIdToken().catch(() => null);
  const auth = token ? `?auth=${encodeURIComponent(token)}` : '';
  return `${FIREBASE_URL}/${fullPath}.json${auth}`;
}

// §25-H2 + §36-H3 audit fix — Firebase REST fetch wrap cu AbortController
// timeout. Mobile / spotty wifi / 3G partial connectivity → fetch can hang
// indefinitely (no default timeout in browser fetch API). 15s window generous
// pentru RTDB ops (typical < 1s) without blocking UI for users on flaky
// networks. Aborted request rejects fetch promise → existing try/catch in
// fbGet/fbSet/fbRemove returns graceful null/false (no error toast spam, no
// UI lock). Per §36-H3 audit verify: AbortSignal.timeout configured pe TOATE
// fetch paths through _fbFetch wrapper — no direct fetch() bypassing this.
export const FIREBASE_FETCH_TIMEOUT_MS = 15_000;

/** @param {RequestInfo|URL} url @param {RequestInit} [init] */
async function _fbFetch(url, init) {
  // AbortSignal.timeout is supported in Node 20+ + all modern browsers (per
  // baseline `node>=20` in package.json engines + PWA target browsers).
  const signal = AbortSignal.timeout(FIREBASE_FETCH_TIMEOUT_MS);
  return fetch(url, { ...(init || {}), signal });
}

// §36-H2 audit fix — Long offline duration graceful reconnect. After multi-day
// offline period, local Dexie writes accumulate → bulk sync needed on
// reconnect with timeout risk. Helper splits an array of operations into
// chunks (default 25) + sequential await with partial-fail tracking. Callers
// (future BackgroundSync handler per §36-H1 + §36-C1) use this to push
// accumulated writes incremental without single-shot timeout.
//
// Returns { ok, fail, errors } summary — caller decides retry strategy
// (typically exponential backoff per ADR 020 §Open Items 3 — 3 attempts).
export const SYNC_CHUNK_SIZE = 25;

/**
 * Bulk-sync helper: invoke `pushFn` over `items` chunked by SYNC_CHUNK_SIZE.
 * Sequential await per-chunk (NOT parallel — RTDB write contention avoided).
 * Partial fail recovery: failed items recorded în errors[], caller can retry.
 *
 * @template T
 * @param {ReadonlyArray<T>} items
 * @param {(item: T) => Promise<boolean>} pushFn
 * @param {number} [chunkSize]
 * @returns {Promise<{ ok: number, fail: number, errors: T[] }>}
 */
export async function bulkSync(items, pushFn, chunkSize = SYNC_CHUNK_SIZE) {
  let ok = 0;
  let fail = 0;
  /** @type {T[]} */
  const errors = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize);
    const results = await Promise.allSettled(chunk.map(item => pushFn(item)));
    results.forEach((r, idx) => {
      const item = chunk[idx];
      if (item === undefined) return;
      if (r.status === 'fulfilled' && r.value === true) {
        ok += 1;
      } else {
        fail += 1;
        errors.push(item);
      }
    });
  }
  return { ok, fail, errors };
}

/** @param {string} path */
/** @param {string} path @param {unknown} [failed] returned when the read fails (default null = same as a missing node) */
async function fbGet(path, failed = null) {
  try {
    const url = await _buildUrl(path);
    const r = await _fbFetch(url, { cache: 'no-store' });
    if (!r.ok) return failed;
    return await r.json();
  } catch { return failed; }
}

/** Writes on their way, any channel. @type {Set<Promise<unknown>>} */
const _onWire = new Set();

/** Waits for every write on its way; true when there was one. */
export async function writesSettled() {
  const had = _onWire.size > 0;
  while (_onWire.size > 0) await Promise.all([..._onWire]);
  return had;
}

/** @param {string} path @param {Record<string, unknown>} data @returns {Promise<boolean>} */
function fbPatch(path, data) {
  const sent = _fbPatch(path, data).finally(() => { _onWire.delete(sent); });
  _onWire.add(sent);
  return sent;
}

// FCM-sync audit fix — RTDB REST PATCH (multi-path update). Unlike PUT (which
// REPLACES the whole node, deleting any child not in the payload), PATCH updates
// ONLY the provided child keys and leaves sibling subtrees intact. Used by
// syncToFirebase so the user-tree sync no longer clobbers the FCM nodes
// (`fcmTokens` + `notificationPrefs`) written as siblings by pushNotifications.ts
// + notificationPrefsSync.ts. Per Firebase RTDB REST docs, PATCH on a path merges
// the JSON body at that location (shallow, key-by-key) without touching unlisted
// children. Mirror fbSet error contract (graceful false on any failure).
/** @param {string} path @param {Record<string, unknown>} data */
async function _fbPatch(path, data) {
  try {
    const url = await _buildUrl(path);
    const r = await _fbFetch(url, {
      method: 'PATCH',
      body: JSON.stringify(data),
      headers: { 'Content-Type': 'application/json' }
    });
    return r.ok;
  } catch { return false; }
}

/** @param {string} path */
async function fbRemove(path) {
  try {
    const url = await _buildUrl(path);
    const r = await _fbFetch(url, { method: 'DELETE' });
    return r.ok;
  } catch { return false; }
}

// Exposed so dataCleanup.js + auth migration runner can issue auth-aware
// raw requests without re-implementing the URL builder.
/** @param {string} fullPath */
export async function buildAuthUrl(fullPath) {
  return _buildUrl(fullPath);
}

// ── wv2 store-sync helpers (08.050/051) ──────────────────────────────────────
// The Zustand wv2-* stores (weight/session history, onboarding profile, goals,
// nutrition) live ONLY in localStorage — they never reached RTDB, so a logged-in
// user lost everything on reinstall / cache-clear / new device. These two thin
// wrappers expose the existing auth-aware GET/PATCH primitives so storeSync.ts
// can push + restore those stores WITHOUT touching the flat SYNC_KEYS path above
// (Tier-0 contract is unchanged). PATCH (not PUT) so each store writes only its
// own child node under `users/{uid}/wv2/<store>` and never clobbers siblings
// (SYNC_KEYS, fcmTokens, notificationPrefs). Both honor the suppress flag +
// graceful null/false return contract (no throw, no toast spam).
/**
 * @param {string} relPath child path under `users/{uid}` (e.g. 'wv2/workout')
 * @param {unknown} [failed] returned when there is no user or the read fails, so a caller
 *   can tell a failed read from a node that does not exist (null)
 */
export async function fbGetUserChild(relPath, failed = null) {
  const userPath = _syncPath();
  if (!userPath) return failed;
  return fbGet(`${userPath}/${relPath}`, failed);
}

/** @param {string} relPath @param {Record<string, unknown>} data */
export async function fbPatchUserChild(relPath, data) {
  if (window._suppressFirebaseSync) return false;
  const userPath = _syncPath();
  if (!userPath) return false;
  return fbPatch(`${userPath}/${relPath}`, data);
}

/**
 * @param {ReadonlyArray<string>|null|undefined} keys
 * @returns {Promise<{ succeeded: number, total: number }>} per-key DELETE outcome
 *   so the caller can detect a PARTIAL failure (succeeded < total) instead of a
 *   swallowed `fbRemove` false → silent cloud resurrection. No-op paths report a
 *   fully-succeeded zero-key result.
 */
export async function clearFirebaseKeys(keys) {
  if (!keys || keys.length === 0) return { succeeded: 0, total: 0 };
  const userPath = getUserPath();
  if (!userPath) return { succeeded: 0, total: 0 };
  const results = await Promise.allSettled(
    keys.map(async (/** @type {string} */ key) => {
      // Sanitize per segment so the remote node name matches the push/pull side
      // (e.g. `sf.userConfig` → `sf_userConfig`, fixing the reset DELETE 400)
      // while preserving legitimate `/` separators in wv2 child paths
      // (`wv2/workout` stays a real subtree path, never collapsed to `wv2_workout`).
      // EXCEPT dynamic-prefix keys (audit 2026-06-10 DATA-MED): a free-text
      // exercise name with `/` (e.g. `ex-extra-sets-Pec Deck / Cable Fly`) is
      // ONE node on the push side (`payload[fbKey(k)]` sanitizes whole-key), so
      // the delete must whole-key sanitize too — per-segment split would target
      // a 2-level path that never existed, leaving an undeletable fossil node.
      const remoteKey = DYNAMIC_KEY_PREFIXES.some((p) => key.startsWith(p))
        ? fbKey(key)
        : key.split('/').map(fbKey).join('/');
      const ok = await fbRemove(`${userPath}/${remoteKey}`);
      if (ok) logger.debug(`[Firebase] Removed key: ${key}`);
      else logger.warn(`[Firebase] Failed to remove key: ${key}`);
      return ok;
    })
  );
  const succeeded = results.filter(r => r.status === 'fulfilled' && r.value).length;
  logger.debug(`[Firebase] clearFirebaseKeys: ${succeeded}/${keys.length} removed`);
  return { succeeded, total: keys.length };
}

// sync_push_retry_v1 (founder 2026-10-10: "am terminat sesiunea de mai bine de 1 ora"
// and nothing reached the cloud) — a push fires once, 3 s after a write; when that one
// request fails (gym signal, a suspended PWA) nothing retries until the next local
// write or a cold start, and resuming the app only PULLS. Writes bump a version; a
// successful push records the version it carried; liveSync flushes what is pending.
let _dirtyVersion = 0;
const FLAT_NODE = 'flat';
let _pushedVersion = 0;

// The account whose document was read since it opened here. A push replaces whole keys, so it
// waits for that read: on a new phone whose first read failed, one logged set replaced the
// whole log in the cloud (sync-review 12-20). What waits stays pending.
/** @type {string | null} */
let _readPath = null;
// That read is out of date (a later one failed, or the device went offline): another device may
// have written since, so a push reads again first (review 12-20).
let _readStale = false;
// Moves on when an answer still on its way stops being usable: the user reset the data or
// signed out. A read is used only in the epoch it was asked in.
let _epoch = 0;
/** This account's flat document (the log rows among it) was read and is not out of date. */
export const flatCopyRead = () => _readPath !== null && _readPath === getUserPath() && !_readStale;
export const syncEpoch = () => _epoch;
// Moves on when the signal drops: an older answer is still merged, but is no proof of what the
// cloud holds now.
let _line = 0;
export const syncLine = () => _line;
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('andura:signedout', () => { _readPath = null; _epoch++; });
  window.addEventListener('offline', () => { _readStale = true; _line++; });
}

/** The user wiped the data: the cloud copy is not news to merge back before the next push. */
export function forgetStaleRead() { _readStale = false; _epoch++; }

/** True when a local write has not reached the cloud yet. */
export function hasPendingPush() { return _dirtyVersion > _pushedVersion || unsentNodes(getUserPath()).includes(FLAT_NODE); }

/** Push again when a local write has not reached the cloud yet.
 *  @param {boolean} [leaving] the app is about to be frozen: do not queue behind a slow push.
 *  That copy may still land after this one, so nothing is settled and the next flush confirms. */
export async function flushPendingPush(leaving = false) {
  if (!hasPendingPush()) return true;
  return leaving && _pushing ? _pushDoc(true) : syncToFirebase();
}

/** @type {Promise<boolean> | null} */
let _pushing = null;
/** @type {Promise<boolean> | null} */
let _nextPush = null;

/** One push at a time: an older document must never land over a newer one. Calls made
 *  meanwhile share the one that follows. */
export function syncToFirebase() {
  if (_nextPush) return _nextPush;
  if (_pushing) {
    _nextPush = _pushing.then(() => { _nextPush = null; return syncToFirebase(); });
    return _nextPush;
  }
  const run = _pushDoc().finally(() => { _pushing = null; });
  _pushing = run;
  return run;
}

async function _pushDoc(overlapping = false) {
  // C3-S-01 audit fix (REAUDIT3 LOW) — gate the push on the suppress flag, mirroring
  // syncFromFirebase below. The DB.set override (firebase.js:359) only blocks
  // scheduling NEW timers when suppressed; an _syncTimer already armed before the
  // flag was set still fires its callback. On the SPA delete path (no page reload to
  // nuke the timer) that armed push could re-PUT users/{uid} during the awaited cloud
  // wipe window — the exact resurrection RE-S-01 closed. Early-return here neutralizes
  // any in-flight armed push (delete path + fullReset defense-in-depth) without
  // touching normal sync behavior (flag falsy in normal operation).
  if (window._suppressFirebaseSync) {
    logger.debug('[Firebase] Sync suppressed, skipping push');
    return false;
  }
  try {
    const userPath = _syncPath();
    if (!userPath) {
      logger.debug('[Firebase] syncToFirebase: no auth + no fallback, skipping');
      return false;
    }
    if (_readPath !== userPath) return false;
    if (_readStale) await syncFromFirebase();
    if (_readStale || _syncPath() !== userPath) return false;
    const receipts = takeUnsent(userPath, FLAT_NODE, true);
    /** @type {Record<string, unknown>} */
    const payload = {};
    SYNC_KEYS.filter(_flatSynced).forEach(k => {
      const v = MIRROR_ONLY_KEYS.includes(k) ? null : DB.get(k);
      if (v == null) return;
      // Remote node name must be a valid RTDB key (sanitize forbidden chars,
      // e.g. the dot in `sf.userConfig`). localStorage key `k` stays as-is.
      // Name-keyed maps (dp-cal-factors) → array-of-entries so a free-text
      // exercise name with a forbidden char (`/` etc.) can't 400 the whole PATCH.
      payload[fbKey(k)] = _toCloud(k, v);
    });
    /** @type {Record<string, number>} */
    const mirrored = {};
    if (isEnabled('sync_lww_settings_v1')) {
      const stamps = _lwwStamps();
      const sent = _lwwSent();
      LWW_SYNC_KEYS.forEach((k, i) => {
        if (typeof stamps[k] !== 'number' || !_lwwActive(k)) return;
        if (stamps[k] <= (sent[k] ?? -1)) return; // the cloud already holds this write
        payload[LWW_CLOUD_NODES[i]] = { ts: stamps[k], v: _toCloud(k, DB.get(k) ?? null) };
        mirrored[k] = stamps[k];
      });
    }
    payload['_device'] = getDeviceId();
    payload['_ts'] = Date.now();
    payload['_schemaVersion'] = USER_DOC_SCHEMA_VERSION;
    // FCM-sync audit fix — PATCH (not whole-tree PUT) so this sync updates only
    // the SYNC_KEYS paths + metadata, leaving sibling nodes (fcmTokens,
    // notificationPrefs — written by pushNotifications.ts / notificationPrefsSync.ts)
    // intact. A PUT here carried only SYNC_KEYS and DELETED those siblings on the
    // next ordinary log, killing push delivery; PATCH preserves them.
    const carried = _dirtyVersion;
    const ok = await fbPatch(userPath, payload);
    if (getUserPath() !== userPath) return false; // the answer is the previous account's
    if (!ok) _readStale = true; // no signal: others may write before the retry
    if (overlapping) return ok;
    if (ok && carried > _pushedVersion) _pushedVersion = carried;
    if (ok) settleUnsent(userPath, receipts);
    if (ok && Object.keys(mirrored).length > 0) _origSet(LWW_SENT_KEY, { ..._lwwSent(), ...mirrored });
    return ok;
  } catch (e) { logger.warn('Firebase sync failed:', e); return false; }
}

const _FB_READ_FAILED = Symbol('fb_read_failed');

// Lists the app reads as arrays. RTDB returns one with gaps as {"0":…,"9":…} or with nulls;
// restored as it came on an empty phone, the log refused every later workout (review 12-20).
const LIST_KEYS = ['logs', 'pr-records', 'coach-decisions', 'phase-log', 'pain-cdl'];
/** @param {any} v */
const _isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** What two devices that never met hold together, for lists and maps the user fills; null for
 *  the rest. An entry on both sides stays as it is here. @param {string} k @param {any} mine @param {any} theirs */
function _joined(k, mine, theirs) {
  if (k === JOINED_BEFORE_SYNC || LWW_UNION_FIRST_KEYS.includes(k)) {
    return Array.isArray(mine) && Array.isArray(theirs) ? [...new Set([...theirs, ...mine])] : null;
  }
  if (!(LWW_MAP_KEYS.includes(k) || k === 'dp-gyms') || !_isMap(mine) || !_isMap(theirs)) return null;
  const both = { ...theirs, ...mine };
  return k === 'dp-gyms' ? { ...both, gyms: { ...theirs.gyms, ...mine.gyms } } : both;
}
/** @param {string} k @param {any} v */
function _asList(k, v) {
  if (!LIST_KEYS.includes(k) || v === null || typeof v !== 'object') return v;
  return (Array.isArray(v) ? v : Object.values(v)).filter((e) => e !== null && typeof e === 'object');
}

/**
 * Mobile-resilient fallback when whole-tree `GET /users/<uid>.json` times out or
 * fails due to heavy sibling subtrees (`wv2/*`, `healthConnect`, `debug`).
 * Uses RTDB `?shallow=true` to list top-level keys (~300B) and fetches ONLY the
 * `SYNC_KEYS` + `LWW_CLOUD_NODES` actually present, in bounded parallel batches.
 * Aborts cleanly (`_FB_READ_FAILED`) if any child read fails so a partial doc is never merged.
 *
 * @param {string} userPath
 * @returns {Promise<any>} the assembled doc, null when the account has none, _FB_READ_FAILED
 */
async function _fbGetSyncKeysShallow(userPath) {
  try {
    const baseUrl = await _buildUrl(userPath);
    const sep = baseUrl.includes('?') ? '&' : '?';
    const shallowRes = await _fbFetch(`${baseUrl}${sep}shallow=true`, { cache: 'no-store' });
    if (!shallowRes.ok) return _FB_READ_FAILED;
    const shallow = await shallowRes.json();
    if (shallow === null) return null;
    if (typeof shallow !== 'object' || Array.isArray(shallow)) return _FB_READ_FAILED;

    const wanted = new Set([...SYNC_KEYS.map(fbKey), ...LWW_CLOUD_NODES, '_schemaVersion']);
    const presentKeys = Object.keys(shallow).filter((k) => wanted.has(k));
    /** @type {Record<string, unknown>} */
    const assembled = {};
    const BATCH = 8;
    for (let i = 0; i < presentKeys.length; i += BATCH) {
      const slice = presentKeys.slice(i, i + BATCH);
      const values = await Promise.all(
        slice.map((rk) => fbGet(`${userPath}/${rk}`, _FB_READ_FAILED)),
      );
      for (let j = 0; j < slice.length; j++) {
        if (values[j] === _FB_READ_FAILED) return _FB_READ_FAILED;
        assembled[slice[j]] = values[j];
      }
    }
    return assembled;
  } catch {
    return _FB_READ_FAILED;
  }
}

/**
 * The activity log is switched off and its copy is still in the account: the delete did not
 * land (offline), a device on an older version sent it again, or it was switched off before
 * "off" deleted the copy. The newest choice decides, read from the cloud in the same pull: an
 * old "off" on this phone must not delete the log of an account that has it on.
 * @param {string} userPath @param {any} remote
 */
async function _dropActivityCopy(userPath, remote) {
  const copy = remote['debug-recent'];
  const on = () => activityLogOn() && !activityLogOffForAccount();
  if (copy == null || on()) return;
  const node = remote.wv2?.settings ?? await fbGet(`${userPath}/wv2/settings`, _FB_READ_FAILED);
  if (node === _FB_READ_FAILED) return;
  const choice = newestActivityChoice(node?.data);
  if (choice === true) return;
  if (choice === null && (localStorage.getItem(OLD_COPY_DELETED_KEY) === userPath || !(await nobodyLoggedSince(copy)))) return;
  if (getUserPath() !== userPath || on()) return;
  const { succeeded } = await clearFirebaseKeys(['debug-recent']);
  if (choice !== null || succeeded === 0) return;
  localStorage.setItem(OLD_COPY_DELETED_KEY, userPath);
  localStorage.removeItem('debug-recent');
}

export async function syncFromFirebase() {
  if (window._suppressFirebaseSync) {
    logger.debug('[Firebase] Sync suppressed, skipping restore');
    return false;
  }
  const suppressUntil = localStorage.getItem('__suppressFirebaseSyncUntil');
  if (suppressUntil && Date.now() < Number(suppressUntil)) {
    logger.debug('[Firebase] Sync suppressed post-reset until', new Date(Number(suppressUntil)).toISOString());
    return false;
  }
  try {
    const userPath = _syncPath();
    if (!userPath) {
      logger.debug('[Firebase] syncFromFirebase: no auth + no fallback, skipping');
      return false;
    }
    const epoch = _epoch;
    const line = _line;
    let remote = await fbGet(userPath, _FB_READ_FAILED);
    if (remote === _FB_READ_FAILED) {
      remote = await _fbGetSyncKeysShallow(userPath);
    }
    // Signed out / switched while the GET was in flight → not this account's data.
    if (getUserPath() !== userPath || epoch !== _epoch) return false;
    if (remote === _FB_READ_FAILED) { _readStale = true; return false; }
    if (remote === null) { _markMet(); _readPath = userPath; _readStale = line !== _line; return false; }

    // Defensive: a well-formed user-doc is a plain object keyed by SYNC_KEYS +
    // metadata. A corrupted/hostile remote scalar or array must NOT reach the
    // merge below (Object.keys / remote[k] on a string would silently poison
    // local state). Reject non-plain-object payloads and bail out cleanly.
    if (typeof remote !== 'object' || Array.isArray(remote)) {
      logger.warn('[Firebase] malformed remote doc (not a plain object) — skipping restore:', typeof remote);
      return false;
    }

    // §25-M2 — tolerant schema-version read: absent → treat as v1 (legacy doc
    // predating the field). Newer-than-client = forward-compat warn only (we
    // still merge known SYNC_KEYS; unknown keys handled by drift warn below).
    const remoteSchema = typeof remote['_schemaVersion'] === 'number' ? remote['_schemaVersion'] : 1;
    if (remoteSchema > USER_DOC_SCHEMA_VERSION) {
      logger.warn(`[Firebase] remote doc schema v${remoteSchema} newer than client v${USER_DOC_SCHEMA_VERSION} — merging known keys only`);
    }

    void _dropActivityCopy(userPath, remote);

    const lwwOn = isEnabled('sync_lww_settings_v1');
    const stamps = lwwOn ? _lwwStamps() : {};
    let prMerged = false;
    let choicesMoved = false;
    // Does this device hold something the cloud lacks? Only then is a push owed: the merge
    // used to count as a local write, so every pull re-sent the whole flat document, twice,
    // and two open devices did it to each other every 45 s (audit 12-20 sync-4).
    let owes = false;
    _lwwPulling = true;
    try { suppressInvalidations(() => {
      // Repair a damaged list on this device first: compared as it is, it looks different from
      // the cloud on every pull and is sent again each time.
      LIST_KEYS.forEach((k) => {
        const raw = DB.get(k);
        const list = _asList(k, raw);
        if (list !== raw && (!Array.isArray(raw) || list.length !== raw.length)) DB.set(k, list);
      });
      SYNC_KEYS.filter(_flatSynced).forEach(k => {
        // Read from the sanitized remote node name (matches the push side), but
        // keep writing to the original localStorage key `k`.
        const rk = fbKey(k);
        const li = lwwOn && _lwwActive(k) ? LWW_SYNC_KEYS.indexOf(k) : -1;
        if (li >= 0) {
          const r = remote[LWW_CLOUD_NODES[li]];
          if (k === JOINED_BEFORE_SYNC && _isBeforeSync(stamps[k]) && _isBeforeSync(r?.ts)) {
            const own = /** @type {string[]} */ (DB.get(k) || []);
            const theirs = Array.isArray(r.v) ? r.v : [];
            const both = [...new Set([...theirs, ...own])];
            if (both.length > own.length) DB.set(k, both);
            const grew = both.length > theirs.length;
            stamps[k] = grew ? Math.max(r.ts, stamps[k]) + 1 : r.ts;
            if (grew) owes = true;
            return;
          }
          // Written on a reinstalled phone before its first read (audit 12-22): one new pain pin, gym
          // or missing machine replaced all of the account's. Joined that once.
          if (typeof stamps[k] === 'number' && !_isBeforeSync(stamps[k]) && typeof r?.ts === 'number' && _lwwSent()[k] === undefined) {
            const both = _joined(k, DB.get(k), _fromCloud(k, r.v));
            if (both) {
              DB.set(k, both);
              stamps[k] = Math.max(Date.now(), stamps[k] + 1, r.ts + 1);
              return;
            }
          }
          if (r && typeof r === 'object' && typeof r.ts === 'number' && r.ts > (stamps[k] || 0)) {
            let v = r.v == null ? null : _fromCloud(k, r.v);
            const own = DB.get(k);
            let grew = false;
            if (LWW_UNION_FIRST_KEYS.includes(k) && typeof stamps[k] !== 'number' && Array.isArray(own) && Array.isArray(v)) {
              const theirs = new Set(v).size;
              v = [...new Set([...own, ...v])];
              grew = v.length > theirs;
            } else if (LWW_MAP_KEYS.includes(k) && typeof stamps[k] !== 'number' && own && v && typeof own === 'object' && typeof v === 'object' && !Array.isArray(own) && !Array.isArray(v)) {
              grew = Object.keys(own).some((x) => !(x in v));
              v = { ...v, ...own };
            }
            DB.set(k, v);
            if (ACCOUNT_CHOICE_KEYS.includes(k)) choicesMoved = true;
            // A union that added this device's entries is a new write: stamped now, it is
            // not marked sent below and the next push mirrors it (Codex fix-review 12-16 sync #5b).
            stamps[k] = grew ? Date.now() : r.ts;
            return;
          }
          // This device learned last: keep its copy whole — a stale device's extra
          // entries in the plain node must not be unioned back in.
          if (typeof stamps[k] === 'number' && LWW_LEARNED_KEYS.includes(k) && DB.get(k) != null) {
            // Unless it never met the account's copy: a reinstalled phone whose first read failed
            // learned from one session, and that replaced everything learned before (audit 12-22).
            const mine = DB.get(k);
            const theirs = r && typeof r === 'object' && typeof r.ts === 'number' ? _fromCloud(k, r.v) : null;
            if (_lwwSent()[k] === undefined && _isMap(mine) && _isMap(theirs)) {
              const both = { ...mine };
              for (const x of Object.keys(theirs)) if (!((mine[x]?.n ?? 0) > (theirs[x]?.n ?? 0))) both[x] = theirs[x];
              DB.set(k, both);
              stamps[k] = Math.max(Date.now(), stamps[k] + 1);
            }
            return;
          }
          // The mirror is no newer than this device's own write: its value stands.
          // Falling through to the legacy merge resurrected a cleared setting from
          // the plain node the null push never touches (CUT -> AUTO -> CUT in 45 s).
          if (typeof stamps[k] === 'number' && r && typeof r === 'object' && typeof r.ts === 'number') return;
        }
        // Deletion marks past their use leave here and are not taken back from the cloud.
        if (k === 'tombstones') {
          const mine = _isMap(DB.get(k)) ? DB.get(k) : {};
          const theirs = _isMap(remote[rk]) ? remote[rk] : {};
          const live = liveTombstones({ ...theirs, ...mine });
          const ids = Object.keys(live);
          if (ids.length !== Object.keys(mine).length || ids.some((x) => !(x in mine))) DB.set(k, live);
          if (Object.keys(live).some((x) => !(x in theirs))) owes = true;
          return;
        }
        if (remote[rk] == null) { if (li < 0 && _cloudKeeps(DB.get(k))) owes = true; return; }
        // Name-keyed maps were pushed as an array-of-{name,...} (forbidden-char
        // safe). Decode back to the exact {name -> value} object BEFORE the merge
        // so DP reads its per-exercise factor by the original name. Tolerant of the
        // legacy plain-object shape (decode returns non-arrays untouched).
        let remoteVal = _asList(k, _fromCloud(k, remote[rk]));
        const local = DB.get(k);
        if (local == null) { DB.set(k, remoteVal); return; }
        // A sparse array comes back from RTDB as {"0":…,"7":…}: merged as an object it
        // would turn the whole log into one.
        if (Array.isArray(local) && typeof remoteVal === 'object' && !Array.isArray(remoteVal)) remoteVal = Object.values(remoteVal);

        // Merge objects (weights, kcals, prots, etc.).
        // Strategy: union of remote + local, with local taking priority on conflicts.
        // KNOWN LIMITATION: if the same date was edited on two devices, local always wins
        // regardless of which edit was more recent. Proper last-write-wins requires
        // per-entry timestamps — deferred until multi-device use becomes a real concern.
        if (typeof remoteVal === 'object' && !Array.isArray(remoteVal)) {
          if (typeof local !== 'object') { DB.set(k, remoteVal); return; }
          if (Object.keys(remoteVal).some(x => !(x in local))) DB.set(k, Object.assign({}, remoteVal, local));
          if (Object.keys(local).some(x => _cloudKeeps(local[x]) && !(x in remoteVal))) owes = true;
        } else if (Array.isArray(remoteVal)) {
          // For arrays (logs), merge by timestamp uniqueness
          // A hole in an RTDB array reads back as null; one null stopped every later pull.
          const localArr = (Array.isArray(local) ? local : []).filter(e => e != null);
          const remoteArr = remoteVal.filter(e => e != null);
          const byTs = new Map(localArr.map((e, i) => [e.ts, i]));
          const merged = [...localArr];
          remoteArr.forEach(e => {
            const i = byTs.get(e.ts);
            if (i === undefined) { merged.push(e); return; }
            // A set corrected on another device (Codex audit 12-15, sync #8): the later edit wins.
            merged[i] = laterRow(merged[i], e);
          });
          merged.sort((a, b) => (b.ts || 0) - (a.ts || 0));
          // pr-records is curated as ONE entry per exercise; the ts-uniqueness
          // merge above can keep two entries for the same `ex` (each device pushed
          // its own PR at a distinct ts). Collapse by `ex` keeping the higher Epley
          // e1RM so the stored curation invariant survives cross-device sync. (The
          // display read also dedups defensively — this keeps the store itself clean.)
          // Done after the tombstone filter below (Codex fix-review 12-16 sync #1):
          // deduping first kept a deleted session's record, the filter then dropped
          // it, and the exercise was left with no record at all.
          if (k === 'pr-records') prMerged = true;
          const next = merged.slice(0, 5000);
          if (!Array.isArray(local) || next.length !== local.length || next.some((e, i) => e !== local[i])) DB.set(k, next);
        } else {
          // Scalar — keep local
        }
      });
    }); } finally { _lwwPulling = false; }
    _readPath = userPath;
    _readStale = line !== _line;
    if (lwwOn) _origSet(LWW_TS_KEY, stamps);
    if (choicesMoved) window.dispatchEvent(new CustomEvent(ACCOUNT_CHOICES_EVENT));
    if (lwwOn) {
      // A mirror at or past this device's stamp: the cloud holds that write, nothing to re-send.
      const sent = _lwwSent();
      LWW_SYNC_KEYS.forEach((k, i) => {
        const r = remote[LWW_CLOUD_NODES[i]];
        if (!(r && typeof r === 'object' && typeof r.ts === 'number' && typeof stamps[k] === 'number')) return;
        if (r.ts >= stamps[k]) sent[k] = stamps[k];
        // The cloud holds an OLDER write than this device's (another device's unsent
        // write landed over it): re-send ours on the next push (Codex fix-review 12-16 sync #5a).
        // 0, not absent: absent = never exchanged with this account (see the learned keys above).
        else sent[k] = 0;
      });
      _origSet(LWW_SENT_KEY, sent);
      _markMet();
    }

    // Apply tombstone filter (Memory Paradox hotfix — Batch B Task 2).
    // Done AFTER merge so any deleted entries can't reappear from remote.
    try {
      const { applyTombstoneFilterToAll } = await import('./util/tombstones.js');
      applyTombstoneFilterToAll();
    } catch (e) {
      // Tombstones module is optional during transition — non-fatal.
      logger.warn('[Firebase] tombstone filter skipped:', e instanceof Error ? e.message : e);
    }
    // A phone on an older version takes an exercise off the exclusion list and leaves its record.
    try {
      const { pruneExclusionInfo } = await import('./engine/schedule/scheduleAdapter/equipmentMemoryStorage.js');
      if (getUserPath() === userPath) pruneExclusionInfo();
    } catch (e) {
      logger.warn('[Firebase] exclusion records not pruned:', e instanceof Error ? e.message : e);
    }
    // One record per exercise, chosen among the records that survived the filter
    // (tombstones pulled from the other device included).
    if (prMerged) {
      const pr = DB.get('pr-records');
      const one = Array.isArray(pr) ? dedupPrRecordsByEx(pr) : pr;
      if (Array.isArray(pr) && one.length !== pr.length) DB.set('pr-records', one);
    }
    SYNC_KEYS.filter(_flatSynced).forEach((k) => {
      if (owes) return;
      const li = lwwOn && _lwwActive(k) ? LWW_SYNC_KEYS.indexOf(k) : -1;
      if (li >= 0 && typeof stamps[k] === 'number') {
        // Written here and not in the cloud yet (its push was lost, then the app closed).
        const r = remote[LWW_CLOUD_NODES[li]];
        if (stamps[k] > (_lwwSent()[k] ?? -1) && !(typeof r?.ts === 'number' && r.ts >= stamps[k])) owes = true;
        return;
      }
      const theirs = remote[fbKey(k)];
      const mine = Array.isArray(theirs) && !NAME_KEYED_SYNC_KEYS.includes(k) ? DB.get(k) : null;
      if (!Array.isArray(mine)) return;
      const cloudBy = new Map(theirs.filter(e => e != null).map(e => [e.ts, e]));
      const mineTs = new Set(mine.map(e => e?.ts));
      // A row deleted here that an older client keeps sending back is not answered.
      const alive = applyTombstoneFilter([...cloudBy.values()]);
      owes = mine.some(e => !cloudBy.has(e?.ts) || (Number(e?.editedAt) || 0) > (Number(cloudBy.get(e?.ts)?.editedAt) || 0))
        || alive.some(e => !mineTs.has(e.ts));
    });
    if (owes) _schedulePush();

    // Warn about unknown remote keys so schema drift is visible
    const remoteKeys = Object.keys(remote).filter(k => !k.startsWith('_'));
    // Compare against sanitized SYNC_KEYS — remote node names use fbKey() (e.g.
    // `sf_userConfig`), so a raw SYNC_KEYS membership check would mis-flag them.
    const syncRemoteKeys = SYNC_KEYS.map(fbKey);
    const unknownKeys = remoteKeys.filter(k => !syncRemoteKeys.includes(k));
    if (unknownKeys.length) logger.warn('[Firebase] unknown remote keys (schema drift?):', unknownKeys);
    return true;
  } catch (e) { logger.warn('Firebase load failed:', e); return false; }
}

/** @type {ReturnType<typeof setTimeout> | null} */
let _syncTimer = null;
const _origSet = DB.set.bind(DB);

// Coalesce cache invalidations triggered by DB.set. Two mechanisms:
// 1. suppressInvalidations(fn) — batch-mode: all invalidations during fn are folded into one flush at the end.
// 2. Debounce 250ms — outside batch mode, rapid successive DB.set calls produce one invalidate per window.
// Direct calls to window._directorCache.invalidate() from other modules bypass both (intentional).
let _suppressed = false;
let _pendingInvalidation = false;
/** @type {ReturnType<typeof setTimeout> | null} */
let _invalidateTimer = null;
const INVALIDATE_DEBOUNCE_MS = 250;

export function scheduleInvalidation() {
  if (!window._directorCache) return;
  if (_suppressed) { _pendingInvalidation = true; return; }
  if (_invalidateTimer) clearTimeout(_invalidateTimer);
  _invalidateTimer = setTimeout(() => {
    _invalidateTimer = null;
    if (window._directorCache) window._directorCache.invalidate();
  }, INVALIDATE_DEBOUNCE_MS);
}

/** @param {() => any} fn */
export function suppressInvalidations(fn) {
  const wasSuppressed = _suppressed;
  _suppressed = true;
  try { return fn(); }
  finally {
    _suppressed = wasSuppressed;
    if (!_suppressed && _pendingInvalidation) {
      _pendingInvalidation = false;
      if (window._directorCache) window._directorCache.invalidate();
    }
  }
}

DB.set = function(key, val) {
  // Saving a form or tapping the option already on is not a change: stamped, it would beat
  // a real one made on another device.
  if (!_lwwPulling && CLAIMED_KEYS.includes(key) && _lwwStamps()[key] !== undefined
    && JSON.stringify(DB.get(key)) === JSON.stringify(val ?? null)) return { ok: true };
  // The storage result goes back to the caller (audit 12-21: a full store failed with no
  // signal); a write that did not land is neither stamped nor pushed.
  const res = _origSet(key, val);
  if (res && res.ok === false) return res;
  if (!_lwwPulling && _lwwActive(key) && isEnabled('sync_lww_settings_v1')) {
    // Never older than the write it replaces (a clock set back after running ahead).
    const stamps = _lwwStamps();
    _origSet(LWW_TS_KEY, { ...stamps, [key]: Math.max(Date.now(), (stamps[key] ?? 0) + 1) });
  }
  if (COACH_RELEVANT_KEYS.includes(key)) {
    scheduleInvalidation();
  }
  if (SYNC_KEYS.includes(key) && !_lwwPulling && !window._suppressFirebaseSync) _schedulePush();
  return res;
};

function _schedulePush() {
  _dirtyVersion++;
  markUnsent(getUserPath(), FLAT_NODE);
  if (_syncTimer) clearTimeout(_syncTimer);
  // Already sent meanwhile (a pull flushed it)? Then nothing is left to send.
  _syncTimer = setTimeout(flushPendingPush, 3000);
}

/** Does the data on this device belong to someone who still uses it (an account, or a profile
 *  made without one)? After a sign-out nothing does. */
function _dataHasOwner() {
  const uid = getAuthState()?.uid;
  if (uid) return !ownedByAnother(uid);
  if (localStorage.getItem(DATA_OWNER_UID_KEY) !== null) return true;
  return /** @type {any} */ (DB.get('wv2-onboarding-store'))?.state?.completed === true;
}

/** Once per start, before any pull: see CLAIMED_KEYS. */
function _claimChoices() {
  if (!isEnabled('sync_lww_settings_v1') || !_dataHasOwner()) return;
  // Versions before the sync kept the language only as i18n's own plain-text copy.
  const lang = localStorage.getItem('sf.locale');
  if (DB.get('app-locale') == null && (lang === 'en' || lang === 'ro')) _origSet('app-locale', lang);
  const stamps = _lwwStamps();
  const found = CLAIMED_KEYS.filter((k) => stamps[k] === undefined && DB.get(k) != null);
  if (found.length === 0) return;
  for (const k of found) stamps[k] = BEFORE_SYNC_TS;
  _origSet(LWW_TS_KEY, stamps);
  _schedulePush();
}
try { _claimChoices(); } catch { /* storage unavailable: nothing to claim */ }

// Expose suppressInvalidations on DB for call-site convenience.
/** @type {any} */ (DB).suppressInvalidations = suppressInvalidations;

export async function initFirebaseSync() {
  const synced = await syncFromFirebase();
  if (synced) {
    // Push merged local state back so any locally-saved data that missed a previous
    // sync (e.g. app closed before the 3s debounce fired) is written to Firebase now.
    await syncToFirebase();
    toast('☁ Date sincronizate', 'var(--green)');
  }
  return synced;
}
