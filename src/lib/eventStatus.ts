type EventState = { status?: string | null; liveness_status?: string | null };

export function eventState({ status, liveness_status }: EventState) {
  // Explicit organizer changes take precedence over automated checks.
  if (status && status !== 'active') return status;
  if (liveness_status && liveness_status !== 'unknown' && liveness_status !== 'live')
    return liveness_status;
  return status;
}

type Translate = (key: string, fallback: string) => string;

/** English without `t`, translated with it. */
export function eventStateLabel(event: EventState, t: Translate = (_, fallback) => fallback) {
  switch (eventState(event)) {
    case 'active':
      return t('events.state.active', 'Active');
    case 'cancelled':
      return t('events.state.cancelled', 'Cancelled');
    case 'postponed':
      return t('events.state.postponed', 'Postponed');
    case 'completed':
      return t('events.state.completed', 'Completed');
    case 'unconfirmed':
      return t('events.state.unconfirmed', 'Unconfirmed');
    case 'sold_out':
      return t('events.state.soldOut', 'Sold out');
    case 'online':
    case 'moved_online':
      return t('events.state.movedOnline', 'Moved online');
    default:
      return event.status === 'active' ? t('events.state.active', 'Active') : undefined;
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
