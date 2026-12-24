// ══ CALIBRATION-SIM — config + engine bridge (ported into _wt_p3 for CI) ════
// Ported from salafull/scripts/admin/_SIM_config.mjs. The vault version used a
// node localStorage shim + vite-node --root; under vitest+jsdom localStorage
// already exists, so we import the REAL engine modules with relative paths and
// only reset the store between profiles. Deterministic — no clock, no API.

import { DP } from '../../../src/engine/dp.js';
import { suggestStartWeight } from '../../../src/engine/coldStartGuidelines.js';
import { roundToEquipmentWeight } from '../../../src/config/weights.js';
import { getExerciseMetadata } from '../../../src/engine/exerciseLibrary.js';
import { COMPOUND_EX, EX_SETS } from '../../../src/constants.js';
import { persistSessionLogs } from '../../../src/react/stores/workoutStore.logic.ts';
import { DB } from '../../../src/db.js';

export const N_PROFILES = 50;
export const N_SESSIONS = 50;
export const SESS_MIN = 30;
export const SESS_MAX = 50;
export const CONVERGE_BAND = 0.1;
export const SEED = 0xa9d04a;

/** Per-profile isolation: clear localStorage so one Gigel's logs/cal/bias never
 *  leak into the next (mirrors the vault resetStore). */
export function resetStore() {
  try {
    localStorage.clear();
    // dp_rep_class_v1 defaults ON (THE FLIP 2026-06-10) and re-points isolation
    // rep ranges (un-caps them in CUT), which shifts the rMin the demonstrated-
    // working-load floor back-solves at → it moves this sim's frozen prescription
    // hash. This sim drives getSmartRecommendation DIRECTLY, so (unlike the path-A
    // flips) the flip reaches it. Pin it OFF here to keep the frozen baseline a
    // true legacy-rep world (the determinism + calibration-drift guard the sim
    // exists for). The ON rep behavior is covered by dp/repRange.test.js + the
    // #70 persona-matrix + the full-path-sim ON arm.
    // dp_load_model_v1 also defaults ON (THE FLIP 2026-06-10): it adds a derived
    // maxKg cap + equipment step to the ~uncapped exercises, moving both the
    // at-cap reps-brake and the increment this sim's hash freezes. Same path-B
    // reasoning — pin OFF here; ON behavior is covered by loadModel.test.js + the
    // Daniel real-exercise probe + the #70 persona-matrix.
    // dp_real_ladder_snap_v1 defaults ON (THE FLIP 2026-06-12, founder live gym):
    // it snaps a rec for the founder's named pin stations (Cable Row / Reverse Pec
    // Deck / Shoulder Press machine / Smith OHP / Pec Deck / Leg Curl) onto his
    // MEASURED step-6 stack at the roundToEquipmentWeight gate — a path-B kg change
    // this dp.js-direct sim DOES see (its cohort uses those lifts). Pin OFF here to
    // keep the frozen baseline byte-for-byte; the ON snap is covered by
    // realMachineStacks.test.js (the real off-grid values) + the #70 persona-matrix.
    // dp_user_ladder_v1 defaults ON (THE FLIP 2026-06-12, founder goal — per-user
    // station ladder): roundToEquipmentWeight snaps a rec onto THE USER's own learned-
    // from-logs station ladder (precedence over the founder stacks) — another path-B
    // kg change this dp.js-direct sim sees. Pin OFF here to keep the frozen baseline
    // byte-for-byte; the ON behavior is covered by equipmentLadder.test.js (Mark's
    // distinct gym + the founder-no-regress convergence) + the #70 persona-matrix.
    // Wave B 2026-06-14: six composition/recovery flags flipped default-ON (brain-on);
    // pin OFF here so this dp.js-direct kg-convergence baseline stays frozen byte-for-byte
    // (plateau rep_shift / fatigue ±set / learned-recovery would move the prescription).
    // ON behavior is validated on the persona-matrix + eval-grid, NOT this determinism gate.
    // dp_cap_after_calib_v1 (2026-06-16) defaults ON — it re-clamps a calibration-inflated
    // over-cap kg back to the safety ceiling, a path-B kg change this dp.js-direct sim sees
    // (its cohort logs over-cap loads WITH learned calibration). Pin OFF here to keep the
    // frozen baseline byte-for-byte; the ON re-clamp is covered by dp.calibration.test.js.
    // dp_ladder_snap_reconcile_v1 (cycle-10 2026-06-16) defaults ON — recommend() reconciles
    // the FINAL kg with the real ladder (ease/down → a real rung that moved; PR-floor restore
    // → nearest real rung >= proven; up-step → next real rung), a path-B kg change this
    // dp.js-direct sim sees even with the snap flags off (roundToStep's nearest snap can still
    // collapse a down/up step). Pin OFF here to keep the frozen baseline byte-for-byte; the ON
    // reconcile is covered by dp.ladderReconcile.test.js + the #70 persona-matrix.
    localStorage.setItem('_devFlags', JSON.stringify({ dp_note_matches_reps_v1: false, dp_swap_heavy_rest_v1: false, dp_drift_held_on_cut_v1: false, dp_failed_load_hold_v1: false, dp_failed_set_lighten_v1: false, dp_hard_load_follow_v1: false, dp_gym_own_loads_v1: false, dp_pain_cleared_lifts_v1: false, dp_rep_class_v1: false, dp_load_model_v1: false, dp_real_ladder_snap_v1: false, dp_user_ladder_v1: false, dp_behavioral_tier_v1: false, dp_tier_compound_floor_v1: false, dp_fatigue_curve_v1: false, dp_smart_selection_v1: false, dp_learned_recovery_v1: false, dp_plateau_intervention_v1: false, dp_ego_cap_v1: false, dp_temperament_v1: false, dp_trend_signal_v1: false, dp_load_transition_v1: false, dp_log_outlier_v1: false, dp_behavior_distill_v1: false, dp_subrecovery_drift_v1: false, dp_dip_classifier_v1: false, dp_nof1_v1: false, dp_library_chains_v1: false, dp_strength_bw_ratio_v1: false, dp_cap_after_calib_v1: false, dp_ladder_snap_reconcile_v1: false, dp_ladder_no_undercredit_v1: false, dp_demo_floor_subfloor_v1: false, dp_coldstart_machine_press_v1: false, dp_usor_climb_from_logged_v1: false, dp_greu_ease_from_logged_v1: false, dp_active_gym_ladder_v1: false, dp_gym_ladder_steps_v1: false, dp_gym_retires_founder_stacks_v1: false, dp_energy_perf_aware_v1: false, dp_gym_exercise_equivalents_v1: false, dp_recent_capacity_floor_v1: false, dp_reps_follow_recent_v1: false, dp_cap_yields_to_repeated_v1: false, dp_logged_rungs_snap_v1: false, dp_cut_restraint_energy_v1: false, dp_corridor_forta_only_v1: false, dp_insession_follow_user_v1: false, dp_read_alias_fold_v1: false, dp_gym_station_name_v1: false, dp_makeup_through_yesterday_v1: false, dp_home_day_volume_v1: false, dp_station_bodyweight_v1: false, dp_recovery_recent_baseline_v1: false, dp_transfer_generic_wall_v1: false, dp_machine_to_free_discount_v1: false, dp_week_done_early_swap_v1: false, dp_return_deload_sibling_v1: false, dp_recent_window_gap_cut_v1: false, dp_logged_loads_sacred_v1: false, dp_steps_follow_logged_v1: false, dp_unmapped_by_library_v1: false, dp_station_from_loads_v1: false, dp_gym_light_station_v1: false, dp_anomaly_own_history_v1: false, dp_swap_same_movement_v1: false, dp_same_lift_variants_v1: false, dp_used_variant_v1: false, dp_read_memo_v1: false, dp_rear_delt_no_back_load_v1: false, dp_swap_history_variety_v1: false, dp_bf_measured_v1: false, dp_transfer_compound_guard_v1: false, dp_glute_drive_hip_thrust_v1: false, dp_vacation_no_station_v1: false, dp_rest_day_train_anyway_v1: false, dp_ego_cap_target_reps_v1: false, dp_learned_ladder_phase_v1: false, dp_station_two_loads_v1: false, dp_meso_week_monday_v1: false, dp_sets_adjust_floor_two_v1: false, dp_focus_up_beside_spec_v1: false, dp_energy_cut_mev_floor_v1: false, dp_lone_day_mev_v1: false, dp_rear_delt_pull_day_v1: false, dp_upper_back_cap_4d_v1: false, dp_pace_duration_v1: false, dp_straight_arm_own_movement_v1: false, dp_pace_trim_v1: false, dp_mev_group_full_budget_v1: false, dp_trim_no_minimum_first_v1: false, dp_lone_mev_four_sets_v1: false, dp_refused_rungs_v1: false, dp_prefatigue_relative_v1: false, dp_opener_set_v1: false, dp_drift_systemic_regions_v1: false, dp_split_layout_spacing_v1: false, dp_extra_day_recovered_v1: false, dp_set_shape_v1: false, dp_week_tail_spacing_v1: false, dp_drift_cut_rating_only_v1: false, dp_station_ladder_v1: false, dp_disproved_set_v1: false, dp_insession_override_follow_v1: false, dp_energy_scale_v1: false, dp_abs_direct_v1: false, dp_lone_set_unconfirmed_v1: false, dp_session_engine_key_v1: false, dp_deadlift_refusal_lumbar_v1: false, dp_bw_added_axis_v1: false, dp_return_deload_sessions_v1: false, dp_keep_swapped_sets_v1: false, dp_session_rating_on_summary_v1: false, dp_used_variant_missing_v1: false, dp_contra_never_restore_v1: false, dp_abs_off_no_core_v1: false, dp_cold_cap_after_snap_v1: false, dp_lone_last_anchor_v1: false, dp_stagnant_by_session_v1: false, dp_extra_sets_per_plateau_v1: false, dp_training_age_all_v1: false, dp_easy_hit_reserve_v1: false, dp_easy_run_by_session_v1: false, dp_drift_strength_held_v1: false, dp_deload_rows_apart_v1: false, dp_rotation_day_floor_v1: false, dp_weekly_mev_floor_v1: false, dp_close_grip_ceiling_v1: false, dp_second_session_v1: false, dp_climb_known_limit_v1: false, dp_bodyweight_next_set_v1: false, dp_resolved_phase_v1: false, dp_gym_scoped_rungs_v1: false, dp_deload_pull_latch_v1: false, dp_ohp_refusal_scoped_v1: false, dp_mrv_day_floor_v1: false, dp_user_cap_own_pace_v1: false, dp_leg_day_bodyweight_fill_v1: false, dp_refusal_never_restore_v1: false, dp_deload_latch_meso_start_v1: false, dp_pregap_skip_lone_v1: false, dp_gym_deleted_rows_v1: false, dp_week_redundant_day_swap_v1: false, dp_week_start_local_v1: false, dp_meso_anchor_cap_v1: false, dp_return_anchor_chain_v1: false, dp_rest_readiness_light_v1: false, dp_leg_stations_v1: false, dp_real_bodyweight_v1: false, dp_readiness_food_v1: false, dp_used_compound_v1: false, dp_lone_day_recovery_floor_v1: false, dp_lone_day_mev_delivery_v1: false, dp_lone_day_mev_time_v1: false, dp_injured_cap_own_days_v1: false, dp_fullbody_rotation_v1: false, dp_injured_cap_severe_only_v1: false, sync_pain_cdl_v1: false, dp_used_variant_equipment_v1: false, dp_lumbar_refusal_v1: false, dp_beginner_machines_first_v1: false, dp_cut_floor_e1rm_v1: false, dp_session_top_anchor_v1: false, dp_note_matches_kg_v1: false, dp_lone_day_recent_cut_v1: false, dp_pain_clear_full_v1: false, dp_aerobic_next_day_v1: false, dp_one_arm_cable_unit_v1: false, dp_second_session_full_v1: false, dp_elbow_triceps_v1: false, dp_glute_squat_credit_v1: false, dp_bottom_rung_swap_v1: false, dp_deload_no_chain_v1: false, dp_no_limit_full_session_v1: false, dp_pr_day_normal_sets_v1: false, dp_lift_scores_v1: false, dp_known_lifts_v1: false, dp_return_sets_v1: false, dp_lift_proposal_v1: false, dp_crowded_station_v1: false, dp_rep_progress_v1: false, dp_plateau_step_done_v1: false, dp_time_left_v1: false, dp_exclusion_firm_v1: false, dp_zero_reps_v1: false, dp_short_rest_v1: false, dp_big_step_one_set_v1: false, dp_assisted_lifts_v1: false, dp_bodyweight_reps_progress_v1: false, dp_transition_sessions_v1: false, dp_rungs_quarter_kg_v1: false, dp_crowded_first_gym_v1: false, dp_busy_undo_v1: false, dp_return_sets_order_v1: false, dp_second_session_rest_v1: false, dp_learned_volume_steady_v1: false, dp_proposal_back_days_v1: false, dp_recovery_extra_work_v1: false, dp_hard_no_raise_v1: false, dp_usual_food_recent_v1: false, dp_override_bottom_rung_v1: false, dp_override_up_reps_v1: false, dp_shape_reps_at_load_v1: false, dp_shape_keeps_top_v1: false, dp_scale_week_pairs_v1: false, dp_acwr_real_span_v1: false, dp_deload_step_apart_v1: false, dp_fail_asked_range_v1: false, dp_calf_raise_isolation_v1: false, dp_static_holds_time_v1: false, dp_chest_iso_after_all_presses_v1: false, dp_core_closes_day_v1: false, dp_floor_spare_focus_lift_v1: false, dp_home_calf_raise_v1: false, dp_strength_reps_gentle_v1: false, dp_light_pin_keeps_reps_v1: false, dp_lower_focus_two_upper_v1: false, dp_chest_focus_two_back_v1: false, dp_week_from_first_session_v1: false, dp_beginner_upper_one_each_v1: false, dp_lower_focus_upper_75_v1: false, dp_time_pick_one_day_v1: false, dp_picked_time_rotates_v1: false, dp_light_secondary_v1: false, dp_press_after_press_v1: false, dp_incline_first_v1: false, dp_one_off_top_v1: false, dp_time_per_day_v1: false, dp_own_press_order_v1: false, dp_bodyweight_hard_holds_v1: false, dp_deload_after_week_off_v1: false, dp_strength_climb_v1: false, dp_chosen_days_kept_v1: false, dp_rest_day_session_swap_v1: false, dp_other_group_relay_v1: false, dp_rest_day_next_day_relay_v1: false, dp_kept_days_minimum_v1: false, dp_added_plate_v1: false, dp_body_station_old_rows_v1: false, dp_focus_keeps_minimum_v1: false }));
  } catch {
    /* jsdom always provides localStorage */
  }
  // Audit R5 (2026-12-22) — learning fixes, OFF for the same reason as the flags above.
  const r5 = ['dp_pain_safer_lift_v1', 'dp_skip_decay_v1', 'dp_probe_cap_v1', 'dp_rating_evidence_v1', 'dp_refused_same_visit_v1', 'dp_pivot_main_lifts_v1', 'dp_stack_top_v1', 'dp_assisted_to_free_v1', 'dp_first_back_set_v1', 'dp_return_lift_only_v1', 'dp_return_sibling_loaded_v1', 'dp_transfer_isolation_wall_v1', 'dp_pregap_top_set_v1', 'dp_return_ramp_shown_v1', 'dp_finisher_sets_v1', 'dp_no_bar_no_bar_lifts_v1', 'dp_bodyweight_ladder_v1', 'dp_first_load_margin_v1', 'dp_coldstart_lighter_starts_v1', 'dp_own_scale_v1', 'dp_first_set_fit_v1', 'dp_curl_transfer_careful_v1', 'dp_dumbbells_from_one_v1', 'dp_first_load_by_risk_v1', 'dp_bar_ready_v1', 'dp_trapped_step_by_reps_v1', 'dp_ordinary_gym_lists_v1', 'dp_machine_start_v1', 'dp_press_to_extension_v1', 'dp_pike_careful_v1', 'dp_beginner_level_v1', 'dp_first_set_go_on_v1', 'dp_lift_access_v1', 'dp_session_back_load_v1'];
  const pinned = JSON.parse(localStorage.getItem('_devFlags') || '{}');
  localStorage.setItem('_devFlags', JSON.stringify({ ...pinned, ...Object.fromEntries(r5.map((f) => [f, false])) }));
}

// ── deterministic RNG (mulberry32) — identical to the vault harness ──────────
export function rng(seed) {
  let s = seed >>> 0;
  return function () {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
export const gauss = (r, mean, sd) => {
  const u = Math.max(1e-9, r());
  const v = r();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};
export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

/** Engine surface the run logic drives — the REAL prod modules. */
export const engine = {
  DP,
  suggestStartWeight,
  roundToEquipmentWeight,
  getExerciseMetadata,
  COMPOUND_EX,
  EX_SETS,
  persistSessionLogs,
  DB,
};
