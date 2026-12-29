import { eventBoundIsDateOnly } from './eventDatePrecision';

type Envelope = {
  id: string;
  start_date: string;
  end_date?: string | null;
  date_status?: unknown;
  field_provenance?: unknown;
  parent_event_id?: string | null;
};

type ProgrammeTime = {
  start_date: string;
  end_date?: string | null;
  date_precision?: string | null;
  programme_official?: boolean | null;
  status?: string | null;
};

/** A multi-day umbrella with distinct official timed programme entries has
 * an envelope, not one daily clock range. Point readers to its programme.
 * Do not infer this from duration or from unverified/satellite entries alone. */
export function hasProgrammeTimeSummary(
  event: Envelope,
  umbrellaId: string | undefined | null,
  children: readonly ProgrammeTime[],
): boolean {
  if (
    event.parent_event_id ||
    umbrellaId !== event.id ||
    event.date_status !== 'confirmed' ||
    eventBoundIsDateOnly(event, 'start_date') ||
    eventBoundIsDateOnly(event, 'end_date')
  ) {
    return false;
  }
  const start = Date.parse(event.start_date);
  const end = Date.parse(event.end_date ?? '');
  if (!Number.isFinite(start) || !Number.isFinite(end) || end - start < 86_400_000) return false;

  const sessions = children.flatMap((child) => {
    if (
      child.programme_official !== true ||
      child.date_precision !== 'datetime' ||
      child.status !== 'active'
    ) {
      return [];
    }
    const open = Date.parse(child.start_date);
    const close = Date.parse(child.end_date ?? '');
    // The existing programme projection treats legacy midnight as day precision.
    // A missing end or out-of-envelope occurrence is not evidence of distinct sessions.
    return Number.isFinite(open) &&
      Number.isFinite(close) &&
      open >= start &&
      close <= end &&
      close > open
      ? [{ open, close }]
      : [];
  });
  return sessions.some((a) => sessions.some((b) => a.close < b.open));
}
