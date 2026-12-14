import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { untypedRpc } from '@/integrations/supabase/untyped';
import {
  CRUISE_PAGE_SIZE,
  cruiseListArgs,
  type CruiseList,
  type CruiseListFilters,
  type CruiseSailing,
} from '@/lib/cruise';

/**
 * Cruise data for one event (get_cruise_sailing). The RPC runs as the caller,
 * so RLS decides: a sailing whose event is safety-gated returns null for a
 * signed-out reader. The user id is part of the key for that reason.
 *
 * `enabled` should be `event_type === 'cruise'`: only those events can carry
 * a sailing, so every other event page skips the request.
 */
export function useCruiseSailing(eventId: string | undefined, enabled: boolean) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['cruise-sailing', eventId, user?.id ?? 'anon'],
    enabled: enabled && !!eventId,
    staleTime: 15 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await untypedRpc<CruiseSailing | null>('get_cruise_sailing', {
        p_event_id: eventId,
      });
      if (error) throw new Error(error.message);
      return data;
    },
  });
}

/**
 * Sailings for /events/cruises (list_cruises), one page at a time.
 * `data` merges the loaded pages into one CruiseList; `fetchNextPage` loads
 * the next `pageSize` sailings and `hasNextPage` is false once all are shown.
 */
export function useCruiseList(filters: CruiseListFilters, pageSize = CRUISE_PAGE_SIZE) {
  const { user } = useAuth();
  const today = new Date().toISOString().slice(0, 10);
  const query = useInfiniteQuery({
    queryKey: ['cruise-list', filters, today, pageSize, user?.id ?? 'anon'],
    staleTime: 15 * 60 * 1000,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await untypedRpc<CruiseList>(
        'list_cruises',
        cruiseListArgs(filters, today, pageSize, pageParam),
      );
      if (error) throw new Error(error.message);
      return data ?? { total: 0, items: [] };
    },
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0);
      return last.items.length > 0 && loaded < last.total ? loaded : undefined;
    },
  });
  const pages = query.data?.pages;
  const data: CruiseList | undefined = pages
    ? { total: pages[pages.length - 1].total, items: pages.flatMap((p) => p.items) }
    : undefined;
  return {
    data,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
    hasNextPage: query.hasNextPage,
    fetchNextPage: query.fetchNextPage,
    isFetchingNextPage: query.isFetchingNextPage,
    isFetchNextPageError: query.isFetchNextPageError,
  };
}
