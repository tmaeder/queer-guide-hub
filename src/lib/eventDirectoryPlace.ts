/**
 * An existing public event may name a venue that is no longer eligible for
 * its own directory page. The database's directory_event_place RPC supplies
 * only event-scoped name/address; never reconstruct a hidden venue relation.
 */
type EventPlaceFields = {
  id: string;
  venue_id: string | null;
  venues?: unknown;
  is_public: boolean | null;
  review_status: string | null;
  status: string | null;
  duplicate_of_id: string | null;
  safety_gated: boolean | null;
  gated_location_private: boolean | null;
  venue_name: string | null;
  address: string | null;
};

type EventWithPlaceText<T> = Omit<T, 'venue_name' | 'address'> &
  Pick<EventPlaceFields, 'venue_name' | 'address'>;

type PlaceRead = (eventId: string) => Promise<{ data: unknown; error: unknown }>;

function readPlace(value: unknown): { name: string; address: string | null } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 2 || !keys.includes('name') || !keys.includes('address')) return null;
  const { name, address } = value as Record<string, unknown>;
  if (typeof name !== 'string' || !name.trim()) return null;
  if (address !== null && typeof address !== 'string') return null;
  return { name: name.trim(), address: address?.trim() || null };
}

export async function withDirectoryEventPlace<T extends EventPlaceFields>(
  event: T,
  read: PlaceRead,
): Promise<EventWithPlaceText<T>> {
  // Match the public-event predicates of the RPC. Its own database checks
  // remain authoritative for the hidden venue and the event's current state.
  if (
    event.venues !== null ||
    !event.venue_id ||
    event.is_public !== true ||
    event.review_status !== 'approved' ||
    (event.status !== 'active' && event.status !== 'completed') ||
    event.duplicate_of_id !== null ||
    event.safety_gated !== false ||
    event.gated_location_private !== false
  ) {
    return event;
  }

  const hasName = Boolean(event.venue_name?.trim());
  const hasAddress = Boolean(event.address?.trim());
  if (hasName && hasAddress) return event;

  try {
    const { data, error } = await read(event.id);
    if (error) return event;
    const place = readPlace(data);
    if (!place) return event;

    // The event's own source-backed fields take precedence. Only fill missing
    // text for this render; do not mutate the loaded record or its venue FK.
    return {
      ...event,
      venue_name: hasName ? event.venue_name : place.name,
      address: hasAddress ? event.address : (place.address ?? event.address),
    };
  } catch {
    // An optional place lookup must never turn an accessible event into an
    // error or cause a second unguarded venue lookup.
    return event;
  }
}
