import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { untypedSupabase } from '@/integrations/supabase/untyped';

export interface VenueMatchCandidate {
  id: string;
  kind?: 'venue' | 'landmark';
  draft?: boolean;
  name: string;
  address: string | null;
  website: string | null;
  name_exact: boolean;
  street_address_overlap?: boolean;
  distance_m: number | null;
}
export interface VenueMatchContext {
  location_error?: string | null;
  event: {
    id: string;
    venue_name: string | null;
    address: string | null;
    venue_id: string | null;
    landmark_id?: string | null;
    location_kind?: 'venue' | 'landmark' | 'outdoor';
    postal_code?: string | null;
    timezone?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    city_id: string | null;
    country_id: string | null;
    updated_at: string;
    source_url: string | null;
  };
  publisher_location?: {
    venue_name: string | null;
    address: string | null;
    source_url: string | null;
  } | null;
  city: string | null;
  country: string | null;
  candidates: VenueMatchCandidate[];
}
export function useVenueMatchReview(
  eventId: string | null,
  search: string,
  location: Record<string, unknown> = {},
) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['venue-match-review', user?.id, eventId, search, location],
    enabled: !!user?.id && !!eventId,
    queryFn: async ({ signal }) => {
      const { data, error } = await untypedSupabase
        .rpc('get_event_location_review_context', {
          p_event_id: eventId,
          p_search: search || null,
          p_location: location,
        })
        .abortSignal(signal);
      if (error) throw new Error(error.message);
      if (!data) throw new Error('No current location comparison was returned.');
      return data as VenueMatchContext;
    },
    staleTime: 30_000,
    placeholderData: (previous, query) =>
      query && query.queryKey[1] === user?.id && query.queryKey[2] === eventId
        ? previous
        : undefined,
  });
}
