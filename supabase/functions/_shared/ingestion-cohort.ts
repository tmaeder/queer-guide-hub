const TABLES = new Set(['cities', 'venues', 'events', 'personalities', 'news_articles', 'marketplace_listings'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export interface IngestionCohort { targetTable: string; ids: string[] }
/** Absence preserves legacy behavior; an invalid/empty scope must never become an unscoped run. */
export function parseIngestionCohort(body: Record<string, unknown>): IngestionCohort | null {
  if (body.staging_ids === undefined) return null
  if (typeof body.targetTable !== 'string' || !TABLES.has(body.targetTable)
    || !Array.isArray(body.staging_ids) || body.staging_ids.length < 1 || body.staging_ids.length > 10
    || body.staging_ids.some(id => typeof id !== 'string' || !UUID.test(id))) {
    throw new Error('invalid_ingestion_cohort')
  }
  return { targetTable: body.targetTable, ids: [...new Set(body.staging_ids as string[])] }
}
