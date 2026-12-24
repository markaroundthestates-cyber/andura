// ══ #81 — HARD movement-pattern EXCLUSION (contraindicated / refused) ════════
//
// DB boundary (contraindicatedGroupsFromPainCdl) reads the append-only Pain CDL
// with an INJECTED clock — the SAME pattern getDailyWorkout's recovery path uses
// (date.getTime()), NOT the React builder's Date.now() injury signal (which is
// stale against a planned/back-dated clock). The pure predicates below take plain
// groups/refusals so they stay testable without I/O.
// Fresh-eyes audit H2: the pain/refusal signal lowers VOLUME on a region but does
// NOT REMOVE the contraindicated MOVEMENT PATTERN from the candidate pool — so a
// disc-herniation user still got Romanian Deadlift + Goblet Squat + Hip Thrust and
// a "refuses squat/deadlift" user still got Hack Squat + RDL.
//
// This module is PURE DATA + PURE PREDICATES (no I/O). It maps an injury region or
// an explicit refusal to the movement tokens (sessionBuilder.movementKey vocabulary)
// that must be HARD-EXCLUDED from selection, plus a name-level allowance for the
// safe variants inside an otherwise-excluded token (landmine/neutral shoulder press).
//
// The EXCLUSION itself is applied in sessionBuilder.poolForGroup, which DROPS the
// contraindicated entry UNLESS it is the muscle's last option (anti-empty-leg-day):
// the same last-option guard the pain-swap / penalty paths already rely on. Because
// the safe same-muscle siblings (Leg Press / Leg Curl / Leg Extension / Lunge /
// Hip Abduction / Cable Kickback / Lateral Raise / Face Pull / Landmine press) are
// already ACTIVE members of each group's pool, removing the contraindicated movement
// is sufficient to route to a safe substitute — the chain alternative is already
// in-pool (no injection needed).
//
// SAFETY fix (NOT an experiment): contraindicated movements must never ship, so the
// caller applies this whenever a real injury/refusal signal exists. A user with NO
// injury + NO refusal yields an EMPTY exclusion set → poolForGroup is byte-identical.

import { DB } from '../db.js';
import { PAIN_REGION_GROUP_MAP } from './muscleRecoveryConstants.js';
import { isEnabled } from '../util/featureFlags.js';
import { openPainEntries } from './injuredDayCap.js';
import { getExerciseMetadata } from './exerciseLibrary.js';
import { BACK_PAIN_SENTINEL, hurtsSorePart, isHipThrust, isKindPress, painMarker, SORE_PRESS_REPS } from './dp/painLifts.js';

const PAIN_CDL_KEY = 'pain-cdl';
const MS_DAY = 86400000;

// Sentinel token (not a real movementKey token) marking a NAME-BASED overhead-press
// exclusion: OHP / Smith OHP key as `name:ohp`, not the `press` token, so a token
// match alone misses them. isExcludedMovement detects the overhead-press by name
// when this sentinel is in the exclusion set.
export const OVERHEAD_PRESS_SENTINEL = '__overhead_press__';
// Overhead vertical-push press by NAME (the aggravator under shoulder impingement).
const OVERHEAD_PRESS_NAME_RE = /\bohp\b|overhead\s*press|shoulder\s*press|military\s*press|push\s*press|arnold\s*press/i;
// Sentinel token marking a NAME-BASED lumbar-hinge / erector-extension exclusion
// for the disc/lower-back ('spate') persona. The deadlift/good-morning/squat/hip-
// thrust tokens already cover the heavy axial-hinge family, but the ERECTOR-EXTENSION
// family escapes a token match: Glute-Ham Raise keys as `raise`, Nordic as `curl`
// (both tokens shared with safe movements, so excluding the token would over-reach),
// and the hyperextension/back-extension variants key as `name:<...>`. These all load
// the lumbar erectors directly → contraindicated for a disc. isExcludedMovement
// detects them by NAME when this sentinel is in the exclusion set (mirrors the
// OVERHEAD_PRESS_SENTINEL). The spine-NEUTRAL leg curl (knee flexion, no axial load)
// is the safe backfill the leg-curl guarantee seats in their place.
export const LUMBAR_HINGE_SENTINEL = '__lumbar_hinge__';
// Erector-extension / GHR / Nordic family by NAME (direct lumbar-erector load).
const LUMBAR_HINGE_NAME_RE = /glute.?ham|nordic|hyperext|back\s*extension|roman\s*chair|\bghd\b|reverse\s*hyper/i;
// dp_deadlift_refusal_lumbar_v1 — the rest of the lumbar family that escapes a token
// match: Cable Pull-Through keys as `pull`, Superman / swings / rack pulls / cleans as `name:<...>`. All load the lumbar spine in a hinge or in extension.
// Codex fix-review 12-16 prog #4: + Wall Hip Hinge (keys `name:<...>`, a lumbar hinge drill).
const LUMBAR_FAMILY_EXTRA_RE = /pull.?through|superman|\bswing\b|rack\s*pull|\bclean\b|hip\s*hinge/i;
// Sentinel token (dp_knee_safe_quads_v1) marking the KNEE-SAFE-QUADS exclusion:
// the loaded Leg Press family (token `leg-press`) PLUS the open-chain / single-leg
// deep-knee-flexion quad patterns that escape the squat/lunge/leg-extension tokens
// (Step-Up keys `name:<...>`, Sissy Squat keys `squat` already, Wall Sit keys
// `name:<...>`). The elite-coach signature for a knee-injury trainee is HIP-DOMINANT
// (RDL / leg curl / hip thrust), NOT a loaded bilateral quad-flexion machine — the
// /10 judge capped Leg Press as "loaded deep knee flexion w/o substitute". When this
// sentinel is in the exclusion set, isExcludedMovement ALSO drops the leg-press token
// and the name-based step-up / wall-sit, and poolForGroup is permitted to EMPTY the
// quads group (the leg day routes to the knee-safe posterior pool — the existing
// hamstring/posterior floors seat the substitute). OFF (flag off) → never added → the
// knee exclusion stays squat/lunge/leg-extension only → byte-identical.
export const KNEE_QUAD_SENTINEL = '__knee_quad__';
// Open-chain / single-leg deep-knee-flexion quad patterns by NAME (Step-Up loads the
// lead knee under deep flexion; Wall Sit is a sustained patellofemoral isometric).
// Sissy Squat already keys as the `squat` token (excluded). Caught only when the
// KNEE_QUAD sentinel is present.
const KNEE_DEEP_FLEXION_NAME_RE = /step.?up|wall\s*sit|sissy/i;
// Sentinel token (dp_shoulder_safe_v1) marking the SHOULDER-IMPINGEMENT escalation: the
// base umeri exclusion (OVERHEAD_PRESS_SENTINEL + `press` + upright-row) misses two
// impingement AGGRAVATORS — the BEHIND-THE-BACK / behind-neck lateral (keys as the
// `lateral-raise` token, which is otherwise a SAFE scapular-plane lateral that the
// lateral-delt guarantee depends on, so the token cannot be blanket-excluded) and a
// BEHIND-NECK press (keys as `name:<...>` or the angle-split, not the bare overhead-press
// name). When this sentinel is in the exclusion set, isExcludedMovement ALSO drops those
// by NAME. The `dip` token (deep dips, anterior-capsule load) is added directly in
// buildExclusionTokens (a real token match). Routes to the in-pool joint-friendly siblings
// (scapular-plane lateral / face pull / rear-delt / neutral-grip / landmine press). OFF
// (flag off) → never added → byte-identical.
export const SHOULDER_IMPINGE_SENTINEL = '__shoulder_impinge__';
// dp_contra_never_restore_v1 (Codex audit 12-15, program #1) — a pain report (or the
// deadlift refusal, D174) never hands back the lifts it excluded: when nothing safe is
// left for a muscle the group goes empty and its slots move elsewhere. Lumbar pain with
// dumbbells only got DB Romanian Deadlift x3 every day as the "last option".
export const NEVER_RESTORE_SENTINEL = '__never_restore__';
// dp_ohp_refusal_scoped_v1 (Codex audit 12-15, program #9) — refusing the overhead press
// refuses OVERHEAD pressing, not every `press` token: the bare token took the chest press,
// close-grip bench, triceps press machine and the Pallof press with it. A refusal has no
// neutral-grip carve-out either (that one is for an injury): a neutral DB shoulder press is
// still overhead. The landmine press (an angled press) stays.
export const OHP_REFUSED_SENTINEL = '__ohp_refused__';
// Codex fix-review 12-16 prog #4: + (Wall-Supported) Handstand Push-up — an overhead press upside down.
const OHP_REFUSED_EXTRA_RE = /pike\s*push|handstand/i;
// dp_lumbar_refusal_v1 (D189, 2026-12-21) — the "spate/lombar" refusal. The library has
// no spinal-load field, so the refusal reads the same movement tokens as the back-pain
// map (deadlift / good-morning / squat + the LUMBAR_HINGE sentinel) plus `lunge`, and this
// sentinel for the one hinge the tokens miss: the unsupported bent-over row (keys `row`,
// shared with the safe cable / chest-supported rows, so the token cannot go).
export const LUMBAR_REFUSED_SENTINEL = '__lumbar_refused__';
const BENT_OVER_ROW_RE = /bent.?over|pendlay|yates|^(paused |snatch.?grip )?barbell row|^(landmine )?t.?bar row$|trap bar row|meadows row/i;
// Behind-the-back / behind-neck lateral + behind-neck press by NAME (the impingement
// aggravators that the `lateral-raise` token / overhead-press name miss). "Behind-the-Back
// Cable Lateral" and any "behind-the-neck" / "behind neck" variant. Caught only when the
// SHOULDER_IMPINGE sentinel is present.
const SHOULDER_IMPINGE_NAME_RE = /behind.?the.?back|behind.?the.?neck|behind.?neck/i;
// dp_shoulder_incline_v1 (founder 2026-12-22) — an incline press works the shoulder in the
// same raised range that hurts, and it keys as a chest press, so the shoulder rules missed
// it (a "my shoulder hurts" beginner opened on Smith Incline Bench 4x8). The flat press stays.
const INCLINE_PRESS_NAME_RE = /incline.*(press|bench)|(press|bench).*incline/i;
// dp_elbow_triceps_v1 (founder 2026-12-22) — an elbow report only pinned the lift it was
// made on, so the next day still pressed close-grip or stretched the triceps overhead, the
// two that load the elbow most. By name: both key as shared tokens (`press`, `extension`).
export const ELBOW_SENTINEL = '__elbow__';
const ELBOW_NAME_RE = /close.?grip.*(bench|press)|(bench|press).*close.?grip|\bjm press|overhead.*(triceps|extension)/i;
// Lookback for a Pain CDL report to count as a CURRENT contraindication. Matches
// INJURY_LOOKBACK_DAYS (scheduleAdapterAggregate.injury.ts) so the exclusion + the
// pipeline injury gate agree on "recent".
const INJURY_LOOKBACK_DAYS = 42;

/**
 * Big-11 RO groups loaded by a CURRENT Pain CDL report — read directly from the
 * append-only `pain-cdl` channel with an INJECTED clock so it stays correct under a
 * planned/back-dated clock (the React builder's Date.now() injury signal does not).
 * Only reports within INJURY_LOOKBACK_DAYS count. Pure but for the DB read.
 *
 * @param {number} now epoch ms reference for the lookback window
 * @returns {string[]} deduped Big-11 RO groups (the injury exclusion keys)
 */
export function contraindicatedGroupsFromPainCdl(now) {
  const raw = openPainEntries(/** @type {any} */ (DB.get(PAIN_CDL_KEY)));
  const entries = Array.isArray(raw) ? raw : [];
  const groups = new Set();
  for (const e of entries) {
    if (!e || e.type !== 'pain' || typeof e.region !== 'string') continue;
    const ts = Number(e.ts);
    if (!Number.isFinite(ts)) continue;
    const daysAgo = Math.floor((now - ts) / MS_DAY);
    if (daysAgo < 0 || daysAgo > INJURY_LOOKBACK_DAYS) continue;
    for (const g of PAIN_REGION_GROUP_MAP[e.region] ?? []) groups.add(g);
  }
  return [...groups];
}

/** dp_pain_safer_lift_v1 — the reps of the angled or neutral press a sore shoulder keeps, whatever the goal; null for any other lift.
 *  @param {string} name @param {number} now @returns {[number, number]|null} */
export const sorePressReps = (name, now) => (isKindPress(name) && isEnabled('dp_pain_safer_lift_v1')
  && contraindicatedGroupsFromPainCdl(now).includes('umeri') ? SORE_PRESS_REPS : null);

/** dp_pain_safer_lift_v1 — since when the hip hurts, asked for a hip thrust; null when it does not, and for any other lift. A report
 *  that was never cleared and is told again before it runs out is the same pain: it counts from the first one.
 *  @param {string} name @param {number} now @returns {number|null} */
export function soreHipSince(name, now) {
  if (!isHipThrust(name) || !isEnabled('dp_pain_safer_lift_v1') || !contraindicatedGroupsFromPainCdl(now).includes('fese')) return null;
  const open = /** @type {any[]} */ (openPainEntries(/** @type {any} */ (DB.get(PAIN_CDL_KEY))));
  return open.filter((e) => e?.type === 'pain' && PAIN_REGION_GROUP_MAP[e.region]?.includes('fese') && Number(e.ts) <= now)
    .map((e) => Number(e.ts)).sort((a, b) => b - a)
    .reduce((since, ts) => (Math.floor((since - ts) / MS_DAY) <= INJURY_LOOKBACK_DAYS ? ts : since), now);
}

/**
 * Injury region (Big-11 RO group surfaced by the Pain CDL) → the movement tokens
 * that loading pattern contraindicates. Tokens are the sessionBuilder.movementKey
 * second-segment vocabulary (`<group>::<token>`).
 *
 *  - 'spate' (lombar / lower-back / disc): no heavy AXIAL HINGE (deadlift / RDL /
 *    good-morning) and no heavy AXIAL SQUAT (back/front/goblet) and no loaded
 *    hip-thrust (a loaded bar across the hips still compresses the lumbar spine —
 *    the audit flagged Hip Thrust 160kg). → routes to back-supported machines that
 *    stay in-pool: Leg Press (quads), Leg Curl / Leg Extension (no spinal load),
 *    Cable Glute Kickback / Hip Abduction (glutes, no axial load).
 *  - 'umeri' (shoulder impingement): no OVERHEAD press (the bare `press` token on
 *    umeri, EXCEPT the neutral/landmine variants — see SHOULDER_PRESS_ALLOW) and no
 *    upright row. → routes to lateral raise / rear delt / face pull / landmine.
 *
 * @type {Readonly<Record<string, ReadonlyArray<string>>>}
 */
export const INJURY_PATTERN_EXCLUSIONS = Object.freeze({
  // Disc / lower-back: kill the spinal-loading patterns across the leg/glute groups.
  // The deadlift/good-morning/squat/hip-thrust tokens cover the heavy AXIAL HINGE +
  // SQUAT + loaded hip-thrust. The LUMBAR_HINGE sentinel (name-based) ALSO kills the
  // erector-EXTENSION family (Glute-Ham Raise / Nordic / hyperextension / back-
  // extension / Roman chair / GHD / reverse hyper) — they load the lumbar erectors
  // directly, contraindicated for a disc, but escape a token match (GHR keys `raise`,
  // Nordic `curl`, the hypers `name:<...>`). Excluding them is SAFE only because the
  // leg-curl guarantee (sessionBuilder #R6b) backfills a spine-neutral Leg Curl in
  // their place — without the backfill, removing GHR would orphan hamstrings.
  spate: Object.freeze([LUMBAR_HINGE_SENTINEL, 'deadlift', 'good-morning', 'squat', 'hip-thrust']),
  // Shoulder impingement: the OVERHEAD_PRESS sentinel (name-based, since OHP/Smith
  // OHP key as `name:ohp` not the `press` token) + the bare `press` token + upright
  // row. The landmine/neutral carve-out keeps a safe vertical-push option.
  umeri: Object.freeze([OVERHEAD_PRESS_SENTINEL, 'press', 'upright-row']),
  // Knee (genunchi → picioare-quads + picioare-hamstrings, PAIN_REGION_GROUP_MAP):
  // kill the deep-flexion / high-patellofemoral-shear leg patterns — loaded SQUAT
  // (back/front/hack/goblet AND split-squat, which all key as the `squat` token),
  // walking LUNGE, and open-chain LEG-EXTENSION (terminal-range shear). Routes to
  // the knee-safe same-muscle siblings already ACTIVE in each pool: Leg Press
  // (closed-chain, controlled ROM — the spate path already proves it stays in-pool),
  // Leg Curl / Seated Leg Curl (hamstrings, no knee shear), Hip Thrust / Glute Drive
  // / Hip Abduction (glutes, no knee load), Romanian Deadlift (hip hinge). The
  // #81 audit + the /10 eval (Gigica-knee 84% capped) flagged the knee persona
  // STILL getting Hack Squat + Bulgarian Split Squat + Walking Lunge + Leg Extension
  // on every leg day — the contraindication map covered spate/umeri but NOT knee.
  'picioare-quads': Object.freeze(['squat', 'lunge', 'leg-extension']),
  'picioare-hamstrings': Object.freeze(['squat', 'lunge', 'leg-extension']),
});

/**
 * Explicit user-refused movement family key → excluded movement tokens. The user
 * says "I don't squat / don't deadlift" → that PATTERN never appears (distinct from
 * the in-session one-tap skip #15: this is a PERSISTED hard exclusion).
 *
 * @type {Readonly<Record<string, ReadonlyArray<string>>>}
 */
export const REFUSAL_PATTERN_TOKENS = Object.freeze({
  squat: Object.freeze(['squat']),
  deadlift: Object.freeze(['deadlift', 'good-morning']),
  hinge: Object.freeze(['deadlift', 'good-morning']),
  lunge: Object.freeze(['lunge']),
  'hip-thrust': Object.freeze(['hip-thrust']),
  'overhead-press': Object.freeze(['press']),
  // dp_lumbar_refusal_v1 — lower back: no axial squat, no hinge, no lunge. The hip thrust
  // stays (it has its own refusal; the machine one is the safe glute option here).
  lumbar: Object.freeze([LUMBAR_HINGE_SENTINEL, LUMBAR_REFUSED_SENTINEL, 'deadlift', 'good-morning', 'squat', 'lunge']),
});

// Shoulder-press variants that are SAFE under impingement (neutral-grip / landmine /
// machine-guided arc) and therefore NOT excluded even though their movementKey is
// `umeri::press`. Matched as a case-insensitive substring of the exercise name.
const SHOULDER_PRESS_ALLOW = Object.freeze(['landmine', 'neutral']);

/** Tokens too coarse for a sore part: its own list (dp/painLifts.js) reads them by name. A bare `press` also took the
 *  chest machines out, a bare `squat` also the squat without load. @type {Readonly<Record<string, string>>} */
const BY_NAME = Object.freeze({ umeri: 'press', spate: 'squat' });

/**
 * Build the exclusion descriptor consumed by poolForGroup: a set of excluded
 * `<group>::<token>` movement-keys is too coarse (token + group), so instead we
 * return a PREDICATE-friendly shape: a map of excluded TOKENS plus the allow-list
 * for the shoulder-press carve-out. poolForGroup tests each candidate's movementKey
 * token against this set.
 *
 * @param {Iterable<string>} injuryGroups - Big-11 RO groups from the Pain CDL signal
 * @param {Iterable<string>} refusedPatterns - explicit refusal keys (REFUSAL_PATTERN_TOKENS)
 * @param {{ kneeSafeQuads?: boolean, shoulderSafe?: boolean, beginner?: boolean, patternsOnly?: boolean }} [opts] -
 *   dp_knee_safe_quads_v1: when true AND a knee injury group is present, ALSO exclude the
 *   loaded Leg Press family + the open-chain step-up / wall-sit (the KNEE_QUAD sentinel) so
 *   the knee leg day is hip-dominant (RDL / leg curl / hip thrust). Default false →
 *   byte-identical (the knee exclusion stays squat/lunge/leg-extension only, Leg Press kept
 *   as today). dp_shoulder_safe_v1: when true AND a shoulder injury group (umeri) is
 *   present, ALSO exclude the `dip` token (deep dips) + the NAME-based behind-the-back /
 *   behind-neck lateral + behind-neck press (the SHOULDER_IMPINGE sentinel). Default false
 *   → the umeri exclusion stays OHP/press/upright-row only, Dip + BTB-lateral kept as today.
 *   dp_beginner_level_v1: `beginner` (he said so) with a sore back leaves out the rows bent over
 *   too, as the lower-back refusal does, until the pain is over: not until his loads rise.
 *   patternsOnly: the movement patterns without the lists by name (dp/painLifts.js); liftBack.js asks it of people
 *   who have no pain.
 * @returns {{ tokens: Set<string>, pressAllow: ReadonlyArray<string> }}
 *   tokens = movement tokens to hard-exclude; pressAllow = name substrings that
 *   re-permit an otherwise-excluded `press` (landmine/neutral).
 */
export function buildExclusionTokens(injuryGroups, refusedPatterns, opts) {
  const tokens = new Set();
  let hasKnee = false;
  let hasShoulder = false;
  let hadInjury = false;
  let hadRefusal = false;
  const safer = opts?.patternsOnly !== true && isEnabled('dp_pain_safer_lift_v1');
  for (const g of injuryGroups || []) {
    const list = INJURY_PATTERN_EXCLUSIONS[g];
    if (list) for (const t of list) if (!(safer && BY_NAME[g] === t)) tokens.add(t);
    const marker = safer ? painMarker(g) : null;
    if (marker) {
      tokens.add(marker);
      hadInjury = true;
    }
    if (list) hadInjury = true;
    if (g === 'picioare-quads' || g === 'picioare-hamstrings') hasKnee = true;
    if (g === 'umeri') hasShoulder = true;
    // Only the elbow regions map to the triceps (PAIN_REGION_GROUP_MAP).
    if (g === 'triceps' && isEnabled('dp_elbow_triceps_v1')) {
      tokens.add(ELBOW_SENTINEL);
      hadInjury = true;
    }
  }
  for (const r of refusedPatterns || []) {
    if (r === 'lumbar' && !isEnabled('dp_lumbar_refusal_v1')) continue;
    if (REFUSAL_PATTERN_TOKENS[r]) hadRefusal = true;
    if (r === 'overhead-press' && isEnabled('dp_ohp_refusal_scoped_v1')) {
      tokens.add(OVERHEAD_PRESS_SENTINEL);
      tokens.add(OHP_REFUSED_SENTINEL);
      continue;
    }
    const list = REFUSAL_PATTERN_TOKENS[r];
    if (list) for (const t of list) if (!(safer && r === 'lumbar' && t === BY_NAME.spate)) tokens.add(t);
    if (r === 'lumbar' && safer) tokens.add(BACK_PAIN_SENTINEL);
    // dp_deadlift_refusal_lumbar_v1 (founder 2026-12-15, "A") — refusing the deadlift
    // refuses the whole lumbar family (hyperextensions, reverse hyper, GHR, pull-through,
    // Superman...), not just the bar: his friend's L5-S1 had only the manual "Nu pot face
    // asta" list between him and a Reverse Hyper.
    if ((r === 'deadlift' || r === 'hinge') && isEnabled('dp_deadlift_refusal_lumbar_v1')) tokens.add(LUMBAR_HINGE_SENTINEL);
  }
  // dp_knee_safe_quads_v1 — escalate the knee exclusion to a HIP-DOMINANT leg day:
  // drop the loaded Leg Press family + the open-chain deep-flexion patterns and signal
  // poolForGroup that quads may go empty (the knee-safe posterior pool carries the day).
  if (opts && opts.kneeSafeQuads && hasKnee) {
    tokens.add('leg-press');
    tokens.add(KNEE_QUAD_SENTINEL);
  }
  // dp_shoulder_safe_v1 — escalate the shoulder-impingement exclusion: drop deep DIPs (a
  // real `dip` token match) + signal isExcludedMovement to NAME-drop the behind-the-back /
  // behind-neck lateral + behind-neck press (the SHOULDER_IMPINGE sentinel). The safe
  // scapular-plane lateral / face pull / rear-delt / neutral-grip / landmine press are
  // already in-pool, so removing the aggravators routes to a joint-friendly substitute.
  if (opts && opts.shoulderSafe && hasShoulder) {
    tokens.add('dip');
    tokens.add(SHOULDER_IMPINGE_SENTINEL);
  }
  if (opts?.beginner && [...(injuryGroups || [])].includes('spate') && isEnabled('dp_beginner_level_v1')) tokens.add(LUMBAR_REFUSED_SENTINEL);
  if ((hadInjury || tokens.has(LUMBAR_HINGE_SENTINEL)) && isEnabled('dp_contra_never_restore_v1')) {
    tokens.add(NEVER_RESTORE_SENTINEL);
  }
  // dp_refusal_never_restore_v1 (Codex fix-review 12-16 prog #2) — a plain refusal (squat,
  // hip thrust) was handed back as a muscle's last option (barbell only → Back Squat every
  // lower day). A refusal is never restored; dp_leg_day_bodyweight_fill_v1 keeps the day full.
  if (hadRefusal && isEnabled('dp_refusal_never_restore_v1')) tokens.add(NEVER_RESTORE_SENTINEL);
  return { tokens, pressAllow: SHOULDER_PRESS_ALLOW };
}

/**
 * Is this exercise a HARD-EXCLUDED (contraindicated / refused) movement?
 * `movementToken` = the second segment of sessionBuilder.movementKey
 * (`<group>::<token>` → token). The shoulder-press carve-out: a `press` token is
 * NOT excluded when the name is a neutral-grip / landmine variant (safe under
 * impingement). A name keyed as `name:<...>` (no recognized token) is never
 * excluded — conservative, only known patterns are gated.
 *
 * @param {string} name - exercise name
 * @param {string} movementToken - movementKey token (post `::`)
 * @param {{ tokens: Set<string>, pressAllow: ReadonlyArray<string> }} excl
 * @returns {boolean}
 */
export function isExcludedMovement(name, movementToken, excl) {
  if (!excl || !excl.tokens || excl.tokens.size === 0) return false;
  const lower = typeof name === 'string' ? name.toLowerCase() : '';
  const allowed = (excl.pressAllow || []).some((s) => lower.includes(s));
  // NAME-BASED overhead-press (OHP / Smith OHP / Arnold / Push Press) — caught even
  // though its token is `name:ohp`. Honors the landmine/neutral carve-out.
  if (excl.tokens.has(OVERHEAD_PRESS_SENTINEL) && OVERHEAD_PRESS_NAME_RE.test(lower) && !allowed) {
    return true;
  }
  // NAME-BASED lumbar erector-extension (GHR / Nordic / hyperextension / back-
  // extension / Roman chair / GHD / reverse hyper) — caught even though its token is
  // `raise` / `curl` / `name:<...>` (token-excluding those would over-reach onto safe
  // movements). Disc-contraindicated; the leg-curl guarantee seats a safe substitute.
  if (excl.tokens.has(LUMBAR_HINGE_SENTINEL) && LUMBAR_HINGE_NAME_RE.test(lower)) {
    return true;
  }
  if (excl.tokens.has(LUMBAR_HINGE_SENTINEL) && LUMBAR_FAMILY_EXTRA_RE.test(lower) && isEnabled('dp_deadlift_refusal_lumbar_v1')) {
    return true;
  }
  // NAME-BASED knee deep-flexion (Step-Up / Wall Sit / Sissy) — caught even though
  // Step-Up / Wall Sit key as `name:<...>`. The loaded Leg Press is the bare `leg-press`
  // token (caught below). Only when the KNEE_QUAD sentinel is present (dp_knee_safe_quads_v1).
  if (excl.tokens.has(KNEE_QUAD_SENTINEL) && KNEE_DEEP_FLEXION_NAME_RE.test(lower)) {
    return true;
  }
  // NAME-BASED shoulder-impingement aggravators (Behind-the-Back Cable Lateral / behind-
  // neck lateral / behind-neck press) — caught even though the BTB lateral keys as the
  // SAFE `lateral-raise` token (a scapular-plane lateral the lateral-delt guarantee needs,
  // so the token can't be blanket-excluded) and a behind-neck press keys as `name:<...>`.
  // The `dip` token is the bare token (caught below). Only when the SHOULDER_IMPINGE
  // sentinel is present (dp_shoulder_safe_v1).
  if (excl.tokens.has(SHOULDER_IMPINGE_SENTINEL) && SHOULDER_IMPINGE_NAME_RE.test(lower)) {
    return true;
  }
  if (excl.tokens.has(SHOULDER_IMPINGE_SENTINEL) && INCLINE_PRESS_NAME_RE.test(lower) && isEnabled('dp_shoulder_incline_v1')) {
    return true;
  }
  if (excl.tokens.has(ELBOW_SENTINEL) && ELBOW_NAME_RE.test(lower)) return true;
  // dp_glute_drive_hip_thrust_v1 — the Glute Drive machine IS a hip thrust under a
  // brand name (keys `name:glute drive machine`), so a hip-thrust refusal / back injury
  // missed it (founder 2026-10-23: his friend refuses hip thrust; the plan gave Glute Drive).
  if (excl.tokens.has('hip-thrust') && /glute drive/.test(lower) && isEnabled('dp_glute_drive_hip_thrust_v1')) {
    return true;
  }
  if (excl.tokens.has(OHP_REFUSED_SENTINEL) && !lower.includes('landmine') && (
    OVERHEAD_PRESS_NAME_RE.test(lower) || OHP_REFUSED_EXTRA_RE.test(lower)
    || (movementToken === 'press' && getExerciseMetadata(name)?.muscle_target_primary === 'umeri'))) {
    return true;
  }
  // dp_pike_careful_v1 — with a painful shoulder too, not only refused.
  if (excl.tokens.has(OVERHEAD_PRESS_SENTINEL) && OHP_REFUSED_EXTRA_RE.test(lower) && isEnabled('dp_pike_careful_v1')) {
    return true;
  }
  if (excl.tokens.has(LUMBAR_REFUSED_SENTINEL) && BENT_OVER_ROW_RE.test(lower) && !/chest.?supported/.test(lower)) {
    return true;
  }
  if (hurtsSorePart(name, movementToken, getExerciseMetadata(name), excl.tokens)) return true;
  if (!excl.tokens.has(movementToken)) return false;
  // The `press` token (DB/Machine/Seated shoulder press) — landmine/neutral allowed.
  if (movementToken === 'press' && allowed) return false;
  return true;
}

/** A row bent over the bar with nothing under the chest or the hand. @param {string} name @returns {boolean} */
export const isUnsupportedRow = (name) => BENT_OVER_ROW_RE.test(name) && !/chest.?supported/i.test(name);
