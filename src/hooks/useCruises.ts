import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { untypedRpc } from '@/integrations/supabase/untyped';
import {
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

/** Upcoming sailings for /events/cruises (list_cruises). */
export function useCruiseList(filters: CruiseListFilters) {
  const { user } = useAuth();
  const today = new Date().toISOString().slice(0, 10);
  return useQuery({
    queryKey: ['cruise-list', filters, today, user?.id ?? 'anon'],
    staleTime: 15 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await untypedRpc<CruiseList>(
        'list_cruises',
        cruiseListArgs(filters, today),
      );
      if (error) throw new Error(error.message);
      return data ?? { total: 0, items: [] };
    },
  });
}
