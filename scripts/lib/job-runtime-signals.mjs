// Rules for job_runtime_signals() (migration 99991797004762_job_runtime).
//
// The job runtime replaces pg_cron -> pg_net fire-and-forget for the
// automations whose registry row carries action.job. What can go wrong with it
// is structural, not per-job (per-job failures already reach
// consecutive_failures and auto-pause through the run row):
//   * the runner is not draining -> due jobs age in the queue;
//   * claims stopped running     -> leases expire and nothing reaps them;
//   * an adopted automation is scheduled with anything but the enqueue;
//   * jobs exist but the tick that wakes the runner is off.

export const MAX_DUE_AGE_S = 900;

export function jobRuntimeProblems(s) {
  const errors = [];
  const warnings = [];
  if (!s || s.probe_ok !== true) {
    errors.push('probe returned no data — the job runtime could not be checked');
    return { errors, warnings };
  }
  const managed = Number(s.managed_automations ?? 0);
  if (managed === 0) {
    warnings.push('no automation is on the job runtime yet, so the queue checks below measure nothing');
  }
  if (managed > 0 && s.tick_enabled !== true) {
    errors.push(`${managed} automation(s) enqueue jobs but job_runtime_tick is disabled — nothing will run them`);
  }
  const notEnqueuing = Array.isArray(s.managed_not_enqueuing) ? s.managed_not_enqueuing : [];
  if (notEnqueuing.length) {
    errors.push(`runtime-managed automation(s) not scheduled as an enqueue: ${notEnqueuing.join(', ')}`);
  }
  const age = s.oldest_due_age_s;
  if (typeof age === 'number' && age > MAX_DUE_AGE_S) {
    errors.push(`oldest due job has waited ${age}s (> ${MAX_DUE_AGE_S}s) — the runner is not draining the queue`);
  }
  if (Number(s.expired_leases ?? 0) > 0) {
    errors.push(`${s.expired_leases} job lease(s) expired over 10 minutes ago and were never reaped — job_claim is not running`);
  }
  if (Number(s.failed_24h ?? 0) > 0) warnings.push(`${s.failed_24h} job(s) failed in 24h (see admin_automation_runs)`);
  if (Number(s.partial_24h ?? 0) > 0) warnings.push(`${s.partial_24h} job(s) closed with an unknown outcome in 24h`);
  return { errors, warnings };
}
