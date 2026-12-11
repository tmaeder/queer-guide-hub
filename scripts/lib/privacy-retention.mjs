// Reads privacy_retention_signals() (99991796691347) against the purge rules.
// Returns one message per broken rule; an empty list means nothing is kept
// past its rule. One day of slack covers the gap between the 04:20 purge and
// the health check.

export const RETENTION_RULES = [
  ['oldest_session_activity', 90, 'sign-in sessions'],
  ['oldest_security_event', 180, 'security_events'],
  ['oldest_access_log', 180, 'access_logs'],
  ['oldest_cms_audit', 180, 'cms_audit_log'],
  ['oldest_import_audit', 180, 'import_audit_log'],
  ['oldest_signup_funnel_event', 90, 'signup_funnel_events'],
  ['oldest_search_query', 90, 'search_queries'],
]

const DAY = 86400e3

export function privacyRetentionProblems(signals, now = Date.now()) {
  const problems = []
  const keys = [...RETENTION_RULES.map(([key]) => key), 'checkins_with_old_coordinates']
  for (const key of keys) {
    // An absent signal must not read as a clean one.
    if (!signals || !(key in signals)) problems.push(`signal ${key} missing`)
  }
  for (const [key, days, label] of RETENTION_RULES) {
    if (!signals?.[key]) continue // missing (reported above) or empty table
    const age = (now - Date.parse(signals[key])) / DAY
    if (!(age <= days + 1)) {
      problems.push(`${label} kept ${Math.floor(age)} days (rule ${days})`)
    }
  }
  const coords = Number(signals?.checkins_with_old_coordinates)
  if (coords > 0) {
    problems.push(`${coords} check-ins older than 31 days still hold coordinates (rule 30)`)
  }
  return problems
}
