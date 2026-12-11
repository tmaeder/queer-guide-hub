// Reads replication_slot_signals() and search_trigger_scope_signals()
// (migration 99991796977641) for scripts/check-pipeline-health.mjs.
//
// Each function returns { errors, warnings }. An error fails the nightly run;
// a warning prints and does not. A signal that is missing or malformed is an
// error: a probe that could not look must not read as a clean result.

const GB = 1024 ** 3

// Warn at 1 GB of retained WAL, fail at 2 GB. max_slot_wal_keep_size is 3 GB on
// this project; past it Postgres invalidates the slot and the consumer
// (today: Supabase Realtime) has to resync, so the failure has to fire before
// the limit, not at it.
export const SLOT_WARN_BYTES = 1 * GB
export const SLOT_FAIL_BYTES = 2 * GB

export function replicationSlotProblems(s) {
  const errors = []
  const warnings = []
  if (!s || s.probe_ok !== true || !Array.isArray(s.slots)) {
    errors.push('replication_slot_signals returned no usable result')
    return { errors, warnings }
  }
  for (const slot of s.slots) {
    const name = slot.slot_name ?? '(unnamed)'
    const raw = slot.retained_bytes
    const bytes = raw === null || raw === undefined || raw === '' ? NaN : Number(raw)
    if (slot.wal_status === 'lost' || slot.wal_status === 'unreserved') {
      errors.push(`slot ${name} wal_status=${slot.wal_status}: its WAL is no longer guaranteed`)
    }
    if (!Number.isFinite(bytes)) {
      errors.push(`slot ${name} reported no retained_bytes`)
    } else if (bytes >= SLOT_FAIL_BYTES) {
      errors.push(`slot ${name} retains ${(bytes / GB).toFixed(2)} GB of WAL`)
    } else if (bytes >= SLOT_WARN_BYTES) {
      warnings.push(`slot ${name} retains ${(bytes / GB).toFixed(2)} GB of WAL`)
    }
    if (slot.active === false) {
      warnings.push(`slot ${name} is inactive (no consumer connected); retained WAL will grow`)
    }
  }
  return { errors, warnings }
}

// The value-scoped search triggers the sentinel must cover. Fewer means a
// trigger was renamed or dropped, which is itself a gap.
export const EXPECTED_SCOPED_TRIGGERS = 6

export function searchTriggerScopeProblems(s) {
  const errors = []
  const warnings = []
  if (!s || s.probe_ok !== true || !Array.isArray(s.tables)) {
    errors.push('search_trigger_scope_signals returned no usable result')
    return { errors, warnings }
  }
  for (const t of s.tables) {
    if (t.trigger_present === false) {
      errors.push(`${t.table}: the value-scoped search trigger is missing or disabled`)
    } else if (t.indexer_present === false) {
      errors.push(`${t.table}: its search_documents_index_* function is missing`)
    } else if (Array.isArray(t.missing) && t.missing.length > 0) {
      errors.push(
        `${t.table}: the search trigger does not compare ${t.missing.join(', ')}, which the indexer reads; changes to it never reach search`,
      )
    }
  }
  if (Number(s.triggers_checked) < EXPECTED_SCOPED_TRIGGERS) {
    errors.push(
      `only ${s.triggers_checked} of ${EXPECTED_SCOPED_TRIGGERS} value-scoped search triggers were checked`,
    )
  }
  return { errors, warnings }
}
