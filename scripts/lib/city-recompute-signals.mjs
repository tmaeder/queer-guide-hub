// Rules for city_recompute_signals() (migration 99991797076837_city_recompute_window_gaps).
//
// city_completeness_recompute and city_trust_recompute run every two hours over a moving window
// of cities (99991797065203). They failed every night 2026-12-05..12 on timeouts and trust
// auto-paused, so the first thing checked is that both are enabled and have succeeded recently.
// 99991797076837 then added a per-job visit stamp (so `examined` falls) and made the
// self-closing trust arms run outside the window; a later CREATE OR REPLACE could silently drop
// either, so the bodies are checked for their markers.

export const JOBS = ['city_completeness_recompute', 'city_trust_recompute'];
// Each job runs every 2h; three missed runs is a stopped job, not a slow one.
export const MAX_SUCCESS_AGE_H = 6;
// Below this the scope is the normal day-to-day inflow, not a backlog.
export const DRAIN_FLOOR = 2000;

export function cityRecomputeProblems(s, now = Date.now()) {
  const errors = [];
  const warnings = [];
  if (!s || s.probe_ok !== true) {
    errors.push('probe returned no data — the city recomputes could not be checked');
    return { errors, warnings };
  }
  const jobs = s.jobs && typeof s.jobs === 'object' ? s.jobs : {};
  for (const slug of JOBS) {
    const j = jobs[slug];
    if (!j) {
      warnings.push(`${slug}: no registry row — nothing to check`);
      continue;
    }
    if (j.enabled !== true) {
      errors.push(`${slug} is disabled (auto-paused?) — re-enable it and recreate its cron (rpc automations are not recreated by sync_automations_to_cron)`);
    }
    if (j.has_visit_stamp !== true) {
      errors.push(`${slug} no longer writes city_recompute_visits — a CREATE OR REPLACE reverted 99991797076837, so its scope cannot drain`);
    }
    if (slug === 'city_trust_recompute' && j.has_armed !== true) {
      errors.push(`${slug} no longer takes the self-closing arms outside its window — a CREATE OR REPLACE reverted 99991797076837`);
    }
    const last = j.last_success_at ? Date.parse(j.last_success_at) : NaN;
    if (!Number.isFinite(last)) {
      errors.push(`${slug} has no successful run on record`);
    } else {
      const ageH = (now - last) / 3_600_000;
      if (ageH > MAX_SUCCESS_AGE_H) {
        errors.push(`${slug} last succeeded ${ageH.toFixed(1)}h ago (> ${MAX_SUCCESS_AGE_H}h; it runs every 2h)`);
      }
    }
    if (Number(j.errors_24h ?? 0) > 0) {
      warnings.push(`${slug}: ${j.errors_24h} error run(s) in 24h (see admin_automation_runs)`);
    }
    const nowEx = j.examined_now;
    const before = j.examined_24h_before;
    if (typeof nowEx === 'number' && typeof before === 'number' && nowEx >= before && nowEx > DRAIN_FLOOR) {
      warnings.push(`${slug}: scope is not draining (examined ${nowEx} now vs ${before} 24h earlier)`);
    }
  }
  const ghosts = Number(s.ghost_with_content ?? 0);
  if (ghosts > 0) {
    errors.push(
      `${ghosts} ghost cit(y/ies) already had a live venue or event when the last trust run started and are still ghost + deindexed — the ghost-regained arm did not run`,
    );
  }
  return { errors, warnings };
}
