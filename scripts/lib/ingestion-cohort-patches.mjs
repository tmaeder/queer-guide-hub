/** Add an optional bounded cohort without changing the unscoped live contract. */
export function addIngestionCohort(source, slug) {
  if (source.includes('parseIngestionCohort')) throw new Error(`${slug}: already patched`)
  let body = '    const body = await req.json().catch(() => ({}))\n'
  if (!source.includes(body)) {
    const guard = source.split('\n').find(line => line.includes("if (!body || typeof body !== 'object'"))
    if (!guard) throw new Error(`${slug}: unknown body parser`)
    body = guard + '\n'
  }
  source = "import { parseIngestionCohort } from '../_shared/ingestion-cohort.ts'\n" + source
  source = source.replace(body, body + "    let cohort: ReturnType<typeof parseIngestionCohort>\n    try { cohort = parseIngestionCohort(body) } catch { return errorResponse('invalid_ingestion_cohort', 400, req) }\n")
  for (const [rpc, extra] of [
    ['pipeline_review_gate_candidates', 'p_target_table: cohort.targetTable, p_staging_ids: cohort.ids'],
    ['marketplace_relevance_candidates', 'p_staging_ids: cohort.ids'],
  ]) {
    const needle = `supabase.rpc('${rpc}', {`
    if (source.includes(needle)) {
      source = source.replace(needle, `supabase.rpc(cohort ? '${rpc}_cohort' : '${rpc}', {\n      ...(cohort ? { ${extra} } : {}),`)
      if (rpc === 'pipeline_review_gate_candidates') {
        source = source.replace('if (!dryRun && !shadowOnly) {', 'if (!dryRun && !shadowOnly && !cohort) {')
        const marker = '    // Filter actionable verdicts before limiting.'
        if (!source.includes(marker)) throw new Error(`${slug}: reconciliation marker missing`)
        source = source.replace(marker, `    if (cohort && !dryRun && !shadowOnly) {
      for (const id of cohort.ids) {
        const { data: reconciliation, error: reconciliationError } = await supabase.rpc('reconcile_staging_gate_reviews', { p_staging_id: id, p_batch: 1, p_dry_run: false })
        if (reconciliationError) return errorResponse('cohort_reconciliation_failed', 500, req)
        staleReviewsReconciled += reconciliation?.reviews_reconciled ?? 0
      }
    }

` + marker)
      }
      return source
    }
  }
  const query = '    const { data: items, error } = await query'
  if (!source.includes(query)) throw new Error(`${slug}: unknown selector`)
  source = source.replace(query, "    if (cohort) query = query.in('id', cohort.ids).eq('target_table', cohort.targetTable).in('disposition', ['pending', 'approved'])\n\n" + query)
  return source
}
