/**
 * AgendaQ source-dated recurrence rows are schedule containers, not one event
 * spanning the first and last imported session. The detail view can project
 * an indexed occurrence; a surface without that occurrence must not expose
 * the container's dates as a single session.
 */
export function isAgendaqIndexedSchedule(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const row = value as {
    schedule?: { source?: unknown; kind?: unknown } | null;
    schedule_source?: unknown;
    schedule_kind?: unknown;
  };
  if (row.schedule !== undefined) {
    return row.schedule?.source === 'agendaq-raw' && row.schedule.kind === 'recurrence';
  }
  return row.schedule_source === 'agendaq-raw' && row.schedule_kind === 'recurrence';
}
