import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';

export type OutreachListingType = 'organizations' | 'venues' | 'hotels';
export type OutreachTrust = 'auto' | 'review';
export type OutreachTier = 'high' | 'normal';

export interface OutreachState {
  sent_24h: number;
  cap: number;
  remaining: number;
  paused: boolean;
  pause_reason: string | null;
  complaints: number;
  bounces: number;
  window: number;
  /** When the candidate cache was last rebuilt; null until the first rebuild. */
  pool_refreshed_at: string | null;
  pool_rows: number;
  /** High-quality candidates left in the cache. */
  high_rows: number;
}

export interface OutreachCandidate {
  entity_type: OutreachListingType;
  entity_id: string;
  name: string;
  slug: string | null;
  city: string | null;
  country_code: string | null;
  email_masked: string;
  trust: OutreachTrust;
  tier: OutreachTier;
  /** Venue quality_score or organization completeness_score; null for hotels. */
  quality: number | null;
}

export interface OutreachBatch {
  id: string;
  created_at: string;
  origin: 'admin' | 'auto';
  created_by: string | null;
  requested_count: number;
  sent_count: number;
  claimed: number;
  declined: number;
  bounced: number;
  complained: number;
  pending: number;
}

export interface OutreachFilters {
  type: OutreachListingType | null;
  trust: OutreachTrust | null;
  country: string | null;
  tier: OutreachTier | null;
}

export interface OutreachItem {
  type: OutreachListingType;
  id: string;
}

/** `skipped` includes `trimmed` (held back by the daily cap). */
export interface OutreachSendResult {
  batch_id: string;
  sent: number;
  skipped: number;
  trimmed: number;
  remaining: number;
}

export const OUTREACH_PAGE_SIZE = 50;

async function rpc<T>(fn: string, args?: Record<string, unknown>) {
  const { data, error } = await untypedRpc<T>(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export function useClaimOutreachState() {
  return useQuery({
    queryKey: ['claim-outreach', 'state'],
    queryFn: () => rpc<OutreachState>('listing_claim_outreach_state'),
  });
}

export function useClaimOutreachCandidates(filters: OutreachFilters, page: number) {
  return useQuery({
    queryKey: ['claim-outreach', 'candidates', filters, page],
    queryFn: async () =>
      (await rpc<OutreachCandidate[] | null>('listing_claim_outreach_candidates', {
        p_type: filters.type,
        p_trust: filters.trust,
        p_country_code: filters.country,
        p_tier: filters.tier,
        p_limit: OUTREACH_PAGE_SIZE,
        p_offset: page * OUTREACH_PAGE_SIZE,
      })) ?? [],
  });
}

export function useClaimOutreachBatches() {
  return useQuery({
    queryKey: ['claim-outreach', 'batches'],
    queryFn: async () =>
      (await rpc<OutreachBatch[] | null>('listing_claim_outreach_batches', { p_limit: 20 })) ?? [],
  });
}

function useInvalidateOutreach() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ['claim-outreach'] });
}

export function useClaimOutreachSend() {
  const invalidate = useInvalidateOutreach();
  return useMutation({
    mutationFn: (items: OutreachItem[]) =>
      rpc<OutreachSendResult>('send_listing_claim_invitations', {
        p_items: items,
        p_origin: 'admin',
      }),
    onSettled: invalidate,
  });
}

export function useClaimOutreachResume() {
  const invalidate = useInvalidateOutreach();
  return useMutation({
    mutationFn: () => rpc<OutreachState>('listing_claim_outreach_resume'),
    onSettled: invalidate,
  });
}

export function useClaimOutreachPreview() {
  return useMutation({
    mutationFn: (item: OutreachItem) =>
      rpc<{ subject: string; html: string; text: string }>('listing_claim_outreach_preview', {
        p_type: item.type,
        p_id: item.id,
      }),
  });
}
