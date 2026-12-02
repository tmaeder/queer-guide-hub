import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import type { SpotKind } from '@/lib/spotsUrl';

export interface SpotListItem {
  id: string;
  kind: SpotKind;
  slug: string;
  name: string;
  category: string | null;
  roles: string[];
  city: string | null;
  country_id: string | null;
  latitude: number | null;
  longitude: number | null;
  image_url: string | null;
  total_count: number;
}

type RpcResult<T> = { data: T | null; error: { message: string } | null };
// list_spots postdates the generated types snapshot.
const callRpc = <T>(name: string, args: Record<string, unknown>): Promise<RpcResult<T>> =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<RpcResult<T>>)(
    name,
    args,
  );

export const SPOTS_PAGE_SIZE = 48;

/** One directory over places and organisations (list_spots: same visibility as the two old lists). */
export function useSpotsList(opts: { kind: SpotKind | null; q: string; page: number }) {
  const { user, loading } = useAuth();
  const viewerId = user?.id ?? null;
  return useQuery({
    queryKey: ['spots-list', viewerId, opts.kind, opts.q, opts.page],
    enabled: !loading,
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === viewerId ? previousData : undefined,
    staleTime: 60_000,
    queryFn: async (): Promise<SpotListItem[]> => {
      const { data, error } = await callRpc<SpotListItem[]>('list_spots', {
        p_kind: opts.kind,
        p_q: opts.q || null,
        p_limit: SPOTS_PAGE_SIZE,
        p_offset: opts.page * SPOTS_PAGE_SIZE,
      });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}
