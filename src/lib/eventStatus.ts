type EventState = { status?: string | null; liveness_status?: string | null };

export function eventState({ status, liveness_status }: EventState) {
  // Explicit organizer changes take precedence over automated checks.
  if (status && status !== 'active') return status;
  if (liveness_status && liveness_status !== 'unknown' && liveness_status !== 'live')
    return liveness_status;
  return status;
}

export function eventStateLabel(event: EventState) {
  switch (eventState(event)) {
    case 'active':
      return 'Active';
    case 'cancelled':
      return 'Cancelled';
    case 'postponed':
      return 'Postponed';
    case 'completed':
      return 'Completed';
    case 'unconfirmed':
      return 'Unconfirmed';
    case 'sold_out':
      return 'Sold out';
    case 'online':
    case 'moved_online':
      return 'Moved online';
    default:
      return event.status === 'active' ? 'Active' : undefined;
  }
}

export function eventDateAvailable(event: EventState) {
  return !['cancelled', 'postponed', 'unconfirmed', 'completed'].includes(eventState(event) ?? '');
}

export function eventStatusLd(state: string | null | undefined) {
  switch (state) {
    case 'cancelled':
      return 'https://schema.org/EventCancelled';
    case 'postponed':
      return 'https://schema.org/EventPostponed';
    case 'moved_online':
      return 'https://schema.org/EventMovedOnline';
    case 'completed':
    case 'unconfirmed':
      return undefined;
    default:
      return 'https://schema.org/EventScheduled';
  }
}
