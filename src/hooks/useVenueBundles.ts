import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { untypedRpc, untypedSupabase } from '@/integrations/supabase/untyped';
import { saveReviewOutcome, undoReviewOutcome, type NoVenueReason } from '@/hooks/useReviewOutcome';

export interface VenueBundle {
  name_key: string;
  city_id: string;
  venue_name: string;
  city: string | null;
  country: string | null;
  address: string | null;
  addresses: number;
  events: number;
  series: number;
  sources: string[];
  first_start: string | null;
  last_start: string | null;
  /** Open catalogue venues in the city with exactly this name. */
  exact_matches: number;
}
export interface VenueBundlePage {
  items: VenueBundle[];
  total: number;
  events_total: number;
  per_page: number;
  sources: { source: string; events: number }[];
}
export interface VenueBundleMember {
  event_id: string;
  title: string;
  start_date: string | null;
  end_date?: string | null;
  start_date_precision?: string | null;
  end_date_precision?: string | null;
  event_status?: string | null;
  date_status?: string | null;
  timezone: string | null;
  updated_at: string;
  address: string | null;
  source: string;
  series_key: string | null;
  source_url: string | null;
}
export interface VenueBundleCandidate {
  id: string;
  name: string;
  address: string | null;
  website: string | null;
  category: string | null;
  name_exact: boolean;
  address_match: boolean;
  website_match: boolean;
  earlier_links: number;
  possible_duplicates: { id: string; name: string }[];
}
export interface VenueBundleDetail {
  venue_name: string;
  members: VenueBundleMember[];
  candidates: VenueBundleCandidate[];
}
interface Failure {
  error: string;
}
export interface VenueBundleResult {
  batchId: string;
  linked: number;
  failed: Failure[];
  /** Set when a later request failed; the events already linked stay linked and can be undone. */
  interrupted?: string;
}

export function useVenueBundles(search: string, source: string | null, page: number) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['venue-bundles', user?.id, search, source, page],
    enabled: !!user?.id,
    queryFn: async ({ signal }) => {
      const { data, error } = await untypedSupabase
        .rpc('get_admin_review_venue_bundles', {
          p_search: search || null,
          p_source: source,
          p_page: page,
          p_per_page: 25,
        })
        .abortSignal(signal);
      if (error) throw new Error(error.message);
      return data as VenueBundlePage;
    },
    staleTime: 30_000,
    placeholderData: (previous) => previous,
  });
}

export function useVenueBundle(bundle: VenueBundle | null, search: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['venue-bundle', user?.id, bundle?.name_key, bundle?.city_id, search],
    enabled: !!user?.id && !!bundle,
    queryFn: async ({ signal }) => {
      const { data, error } = await untypedSupabase
        .rpc('get_admin_review_venue_bundle', {
          p_name_key: bundle!.name_key,
          p_city_id: bundle!.city_id,
          p_search: search || null,
        })
        .abortSignal(signal);
      if (error) throw new Error(error.message);
      return data as VenueBundleDetail;
    },
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });
}

interface LinkResponse {
  ok?: boolean;
  linked: string[];
  failed: Failure[];
  remaining: { event_id: string; updated_at: string }[];
}

/**
 * Links the events in short requests that share one batch id. The server reports an event as
 * linked only after reading the stored row back, and a repeated request for the same batch changes
 * nothing. The total therefore never counts an unconfirmed change.
 */
export async function linkVenueBundle(
  args: {
    batchId: string;
    bundle: Pick<VenueBundle, 'name_key' | 'city_id'>;
    venueId: string;
    members: Pick<VenueBundleMember, 'event_id' | 'updated_at'>[];
  },
  onProgress?: (handled: number) => void,
): Promise<VenueBundleResult> {
  const linked = new Set<string>();
  const failed: Failure[] = [];
  let open = args.members.map(({ event_id, updated_at }) => ({ event_id, updated_at }));
  while (open.length) {
    const { data, error } = await untypedRpc<LinkResponse>('decide_admin_review_venue_bundle', {
      p_batch_id: args.batchId,
      p_name_key: args.bundle.name_key,
      p_city_id: args.bundle.city_id,
      p_venue_id: args.venueId,
      p_events: open,
    });
    if (error || !data?.ok) {
      const message = error?.message ?? 'The links were not confirmed.';
      if (!linked.size) throw new Error(message);
      return { batchId: args.batchId, linked: linked.size, failed, interrupted: message };
    }
    data.linked.forEach((id) => linked.add(id));
    failed.push(...data.failed);
    if (data.remaining.length >= open.length)
      return {
        batchId: args.batchId,
        linked: linked.size,
        failed,
        interrupted: 'The server stopped making progress.',
      };
    open = data.remaining;
    onProgress?.(linked.size + failed.length);
  }
  return { batchId: args.batchId, linked: linked.size, failed };
}

export async function undoVenueBundle(batchId: string) {
  let undone = 0;
  for (;;) {
    const { data, error } = await untypedRpc<{
      ok?: boolean;
      undone: number;
      skipped: Failure[];
      remaining: number;
    }>('undo_admin_review_venue_bundle', { p_batch_id: batchId });
    if (error || !data?.ok) throw new Error(error?.message ?? 'Undo was not confirmed.');
    undone += data.undone;
    if (!data.remaining || !data.undone) return { undone, skipped: data.skipped };
  }
}

const AFFECTED = [
  'venue-bundles',
  'venue-bundle',
  'cms-quality',
  'admin-review',
  'admin-review-item',
  'admin-review-summary',
  'admin-counts',
  'venue-match-review',
];

export function useVenueBundleActions() {
  const qc = useQueryClient();
  const [handled, setHandled] = useState(0);
  const { user } = useAuth();
  const refresh = (removed = false) =>
    AFFECTED.forEach(
      (key) =>
        void qc.invalidateQueries({
          queryKey: [key],
          refetchType: removed && key === 'venue-bundle' ? 'none' : 'active',
        }),
    );
  const link = useMutation({
    mutationFn: (
      args: Omit<Parameters<typeof linkVenueBundle>[0], 'batchId'> & { bundle: VenueBundle },
    ) => {
      setHandled(0);
      return linkVenueBundle({ ...args, batchId: crypto.randomUUID() }, setHandled);
    },
    onSettled: async (result, error, { bundle, members }) => {
      if (
        error ||
        !result ||
        result.failed.length ||
        result.interrupted ||
        result.linked !== members.length ||
        members.length !== bundle.events
      )
        return refresh();
      // Advance from confirmed links while the authoritative list refills the page.
      const lists = { queryKey: ['venue-bundles', user?.id], type: 'active' as const };
      await qc.cancelQueries(lists);
      let removed = false;
      qc.setQueriesData<VenueBundlePage>(lists, (page) => {
        if (!page) return page;
        const items = page.items.filter(
          (row) =>
            row.name_key !== bundle.name_key ||
            row.city_id !== bundle.city_id ||
            row.events !== result.linked,
        );
        if (items.length === page.items.length) return page;
        removed = true;
        return {
          ...page,
          items,
          total: Math.max(0, page.total - 1),
          events_total: Math.max(0, page.events_total - result.linked),
        };
      });
      refresh(removed);
    },
  });
  const noVenue = useMutation({
    mutationFn: ({ kind, members }: { kind: NoVenueReason; members: VenueBundleMember[] }) => {
      setHandled(0);
      return saveReviewOutcome(
        {
          kind,
          outcome: 'no_fixed_venue',
          targets: members.map(({ event_id, updated_at }) => ({ id: event_id, updated_at })),
        },
        setHandled,
      );
    },
    onSettled: () => refresh(),
  });
  const undo = useMutation({
    mutationFn: ({ batchId, linked }: { batchId: string; linked: boolean }) =>
      linked ? undoVenueBundle(batchId) : undoReviewOutcome(batchId),
    onSettled: () => refresh(),
  });
  return { link, undo, noVenue, handled };
}
