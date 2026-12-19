import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import {
  TOUR_PAGE_SIZE,
  type TourDeparture,
  type TourFilters,
  type TourList,
  type TourSection,
} from '@/lib/tours';

/**
 * `section` scopes the list: 'retreats' returns only retreats, 'tours' every
 * other type (list_tours applies it server-side, including the option lists).
 */
export function useTourList(
  filters: TourFilters,
  pageSize = TOUR_PAGE_SIZE,
  section: TourSection = 'tours',
) {
  const { user } = useAuth();
  const today = new Date().toISOString().slice(0, 10);
  const query = useInfiniteQuery({
    queryKey: ['tour-list', section, filters, today, pageSize, user?.id ?? 'anon'],
    staleTime: 15 * 60 * 1000,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await untypedRpc<TourList>('list_tours', {
        p_filters: { ...filters, section },
        p_today: today,
        p_limit: pageSize,
        p_offset: pageParam,
      });
      if (error) throw new Error(error.message);
      return (
        data ?? { total: 0, items: [], operators: [], destinations: [], destination_risks: [] }
      );
    },
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((count, page) => count + page.items.length, 0);
      return last.items.length > 0 && loaded < last.total ? loaded : undefined;
    },
  });
  const pages = query.data?.pages;
  return {
    ...query,
    data: pages
      ? {
          ...pages[0],
          items: pages.flatMap((page) => page.items),
          destination_risks: [
            ...new Map(
              pages
                .flatMap((page) => page.destination_risks ?? [])
                .map((item) => [item.country.id, item]),
            ).values(),
          ],
        }
      : undefined,
  };
}

export function useTourDeparture(eventId: string | undefined, enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['tour-departure', eventId, user?.id ?? 'anon'],
    enabled: enabled && !!eventId,
    queryFn: async () => {
      const { data, error } = await untypedFrom('tour_departures')
        .select('*')
        .eq('event_id', eventId!)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data as unknown as TourDeparture | null;
    },
  });
}

export function useTourDetail(id: string | undefined) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['tour-detail', id, user?.id ?? 'anon'],
    queryFn: async () => {
      if (!id || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
      const { data, error } = await untypedFrom('tour_departures')
        .select('*, events(slug,status)')
        .eq('id', id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return null;
      const row = data as unknown as TourDeparture & {
        events: { slug: string; status: string | null } | null;
      };
      if (row.events?.status === 'cancelled') return null;
      return { ...row, event_slug: row.events?.slug ?? null };
    },
  });
}
