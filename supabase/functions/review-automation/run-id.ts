/**
 * The admin_automation_runs row this invocation reports into.
 *
 * The legacy cron passed it in the body as run_id. On the job runtime,
 * job-runner sends it as the X-Automation-Run-Id header instead, and the body
 * stays a fixed literal. The body wins when both are present, so a manual call
 * keeps its explicit target. Both sources are read only after
 * requireInternalOrAdmin has passed.
 *
 * Writing the row here is safe beside job_finish: job_finish closes a run row
 * only while finished_at is null, so the status, counts and reason this
 * function records are kept.
 */
export function automationRunId(body: Record<string, unknown>, req: Request): number | null {
  if (Number.isSafeInteger(body.run_id)) return body.run_id as number
  const header = req.headers.get('x-automation-run-id')
  if (header && /^[1-9][0-9]{0,17}$/.test(header)) {
    const n = Number(header)
    if (Number.isSafeInteger(n)) return n
  }
  return null
}
