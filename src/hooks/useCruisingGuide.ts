import { useAuth } from '@/hooks/useAuth';
import { useQuery } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';

export interface CruisingSpot {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  verified: boolean | null;
}

export interface CruisingPresenceArea {
  city_id: string;
  city_name: string;
  city_slug: string;
  latitude: number;
  longitude: number;
  active_count: number;
}

export interface CruisingBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

interface CruisingSpotRow extends CruisingSpot {
  total_count: number | string;
}

async function searchSpots(args: {
  search: string;
  bounds?: CruisingBounds | null;
  mappedOnly: boolean;
  limit: number;
  offset: number;
}) {
  const { data, error } = await untypedRpc<CruisingSpotRow[]>('cruising_spots_search', {
    p_search: args.search.trim() || null,
    p_west: args.bounds?.west ?? null,
    p_south: args.bounds?.south ?? null,
    p_east: args.bounds?.east ?? null,
    p_north: args.bounds?.north ?? null,
    p_mapped_only: args.mappedOnly,
    p_limit: args.limit,
    p_offset: args.offset,
  });
  if (error) throw error;
  return (data ?? []).map((spot) => ({
    ...spot,
    latitude: spot.latitude == null ? null : Number(spot.latitude),
    longitude: spot.longitude == null ? null : Number(spot.longitude),
  }));
}

export function useCruisingSpotsList(
  enabled: boolean,
  search: string,
  page: number,
  pageSize = 40,
) {
  const { user } = useAuth();
  return useQuery({
    gcTime: 0,
    queryKey: ['cruising-spots', user?.id, 'list', search, page, pageSize],
    enabled,
    queryFn: async () => {
      const rows = await searchSpots({
        search,
        mappedOnly: false,
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
      return {
        spots: rows.map(({ total_count: _totalCount, ...spot }) => spot),
        total: Number(rows[0]?.total_count ?? 0),
      };
    },
  });
}

export function useCruisingMapSpots(
  enabled: boolean,
  search: string,
  bounds: CruisingBounds | null,
) {
  const { user } = useAuth();
  return useQuery({
    gcTime: 0,
    queryKey: ['cruising-spots', user?.id, 'map', search, bounds],
    enabled,
    queryFn: async () => {
      const rows = await searchSpots({
        search,
        bounds,
        mappedOnly: true,
        limit: 1200,
        offset: 0,
      });
      return rows.map(({ total_count: _totalCount, ...spot }) => spot);
    },
  });
}

function presenceAreasQuery(rpc: 'cruising_presence_areas' | 'nearby_presence_areas') {
  return async () => {
    const { data, error } = await untypedRpc<CruisingPresenceArea[]>(rpc);
    if (error) throw error;
    return ((data ?? []) as CruisingPresenceArea[]).map((area) => ({
      ...area,
      latitude: Number(area.latitude),
      longitude: Number(area.longitude),
      active_count: Number(area.active_count),
    }));
  };
}

/** Cities where opted-in members are live for dating (counts only). */
export function useCruisingPresenceAreas(enabled: boolean) {
  return useQuery({
    queryKey: ['cruising-presence-areas'],
    enabled,
    refetchInterval: enabled ? 60_000 : false,
    queryFn: presenceAreasQuery('cruising_presence_areas'),
  });
}

/** Cities where members are live to Everyone or Friends (counts only;
 *  high-risk places are never counted). */
export function useNearbyPresenceAreas(enabled: boolean) {
  return useQuery({
    queryKey: ['nearby-presence-areas'],
    enabled,
    refetchInterval: enabled ? 60_000 : false,
    queryFn: presenceAreasQuery('nearby_presence_areas'),
  });
}
