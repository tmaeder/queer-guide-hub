import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import type { ListingOwnerClaim, OwnedListing, OwnerListingType } from '@/lib/listingOwnership';

export function useListingOwnership(
  review = false,
  page = 0,
  filters?: {
    status: string;
    target: { type: OwnerListingType; id: string } | null;
  },
  enabled = true,
) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['listing-ownership', user?.id, review, page, filters],
    enabled: Boolean(user) && enabled,
    queryFn: async () => {
      let query = untypedFrom('listing_owner_claims').select('*');
      if (!review) query = query.eq('user_id', user!.id);
      else if (!filters) query = query.in('status', ['pending', 'verified']);
      else {
        if (filters.status !== 'all') query = query.eq('status', filters.status);
        if (filters.target)
          query = query.eq('entity_type', filters.target.type).eq('entity_id', filters.target.id);
      }
      if (review) query = query.order('status', { ascending: true });
      query = query.order('created_at', { ascending: false }).order('id');
      const { data, error } = await query.range(page * 50, page * 50 + 49);
      if (error) throw new Error(error.message);
      const claims = (data ?? []) as unknown as ListingOwnerClaim[];
      if (!review || claims.length === 0) return claims;
      const slugs = new Map<string, string>();
      const types = [...new Set(claims.map((claim) => claim.entity_type))];
      await Promise.all(
        types.map(async (type) => {
          const ids = claims
            .filter((claim) => claim.entity_type === type)
            .map((claim) => claim.entity_id);
          const { data: rows, error: slugError } = await untypedFrom(type)
            .select('id,slug')
            .in('id', ids);
          if (slugError) throw new Error(slugError.message);
          for (const row of (rows ?? []) as unknown as Array<{ id: string; slug: string | null }>) {
            if (row.slug) slugs.set(`${type}:${row.id}`, row.slug);
          }
        }),
      );
      return claims.map((claim) => ({
        ...claim,
        listing_slug: slugs.get(`${claim.entity_type}:${claim.entity_id}`) ?? null,
      }));
    },
  });
}

export function useOwnedListing(claimId: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['owned-listing', user?.id, claimId],
    enabled: Boolean(user && claimId),
    queryFn: async () => {
      const { data, error } = await untypedRpc<OwnedListing>('get_owned_listing', {
        p_claim_id: claimId,
      });
      if (error || !data) throw new Error(error?.message ?? 'Listing unavailable');
      return data;
    },
  });
}

export interface ListingOwnershipOptions {
  domain_match: boolean;
  domain_instant: boolean;
  listed_email_masked: string | null;
  code_available: boolean;
  website_proof_available: boolean;
}

const NO_OPTIONS: ListingOwnershipOptions = {
  domain_match: false,
  domain_instant: false,
  listed_email_masked: null,
  code_available: false,
  website_proof_available: false,
};

export function useListingOwnershipOptions(type: OwnerListingType | null, id: string | null) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['listing-ownership-options', user?.id, type, id],
    enabled: Boolean(user && type && id),
    queryFn: async () => {
      const { data, error } = await untypedRpc<ListingOwnershipOptions>(
        'listing_ownership_options',
        {
          p_type: type,
          p_id: id,
        },
      );
      if (error) throw new Error(error.message);
      return data ?? NO_OPTIONS;
    },
  });
}

type OwnershipAction =
  | { kind: 'requestCode'; type: OwnerListingType; id: string }
  | { kind: 'domainClaim'; type: OwnerListingType; id: string }
  | { kind: 'request'; type: OwnerListingType; id: string; evidenceUrl: string; notes: string }
  | {
      kind: 'review';
      claimId: string;
      decision: 'verified' | 'rejected' | 'revoked';
      notes: string;
    }
  | { kind: 'withdraw'; claimId: string }
  | { kind: 'update'; claimId: string; changes: Record<string, string | null>; updatedAt: string };

export function useListingOwnershipAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (action: OwnershipAction) => {
      const request =
        action.kind === 'requestCode'
          ? untypedRpc<{ masked_email: string; expires_at: string }>('request_listing_claim_code', {
              p_type: action.type,
              p_id: action.id,
            })
          : action.kind === 'domainClaim'
            ? untypedRpc('claim_listing_by_email_domain', { p_type: action.type, p_id: action.id })
            : action.kind === 'request'
              ? untypedRpc('request_listing_ownership', {
                  p_type: action.type,
                  p_id: action.id,
                  p_evidence_url: action.evidenceUrl,
                  p_notes: action.notes,
                })
              : action.kind === 'review'
                ? untypedRpc('review_listing_ownership', {
                    p_claim_id: action.claimId,
                    p_decision: action.decision,
                    p_notes: action.notes,
                  })
                : action.kind === 'withdraw'
                  ? untypedRpc('withdraw_listing_ownership', { p_claim_id: action.claimId })
                  : untypedRpc<OwnedListing>('update_owned_listing', {
                      p_claim_id: action.claimId,
                      p_changes: action.changes,
                      p_expected_updated_at: action.updatedAt,
                    });
      const { data, error } = await request;
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['listing-ownership'] }),
        queryClient.invalidateQueries({ queryKey: ['owned-listing'] }),
        queryClient.invalidateQueries({ queryKey: ['listing-ownership-options'] }),
      ]);
    },
  });
}

export type WebsiteCheckStatus =
  'verified' | 'pending' | 'not_found' | 'fetch_failed' | 'unsafe_url' | 'too_many_checks';

export interface ListingWebsiteCode {
  code: string;
  website: string;
  meta_tag: string;
  well_known_url: string;
  /** True when an admin reviews the claim even if the code is found (e.g. a page on a shared host). */
  needs_review: boolean;
  last_check: { at: string; result: WebsiteCheckStatus } | null;
}

export interface WebsiteCheckResult {
  status: WebsiteCheckStatus;
  review_reason?: string | null;
}

interface ListingTarget {
  type: OwnerListingType;
  id: string;
}

/** Issues (once) and returns the claimant's code for the listing's website. */
export function useListingWebsiteCode() {
  return useMutation({
    mutationFn: async ({ type, id }: ListingTarget) => {
      const { data, error } = await untypedRpc<ListingWebsiteCode>('listing_claim_website_code', {
        p_type: type,
        p_id: id,
      });
      if (error || !data) throw new Error(error?.message ?? 'Code unavailable');
      return data;
    },
  });
}

/** Asks the listing-website-proof function to look for the code on the website. */
export function useListingWebsiteCheck() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ type, id }: ListingTarget): Promise<WebsiteCheckResult> => {
      const { data, error } = await supabase.functions.invoke('listing-website-proof', {
        body: { type, id },
      });
      if (!error) return data as WebsiteCheckResult;
      // functions.invoke puts the JSON body of a non-2xx answer on error.context.
      const body: { status?: string; error?: string } | null = await (
        error as { context?: Response }
      ).context
        ?.json()
        .catch(() => null);
      if (body?.status === 'too_many_checks') return { status: 'too_many_checks' };
      throw new Error(body?.error ?? error.message);
    },
    onSuccess: async (result) => {
      if (result.status !== 'verified' && result.status !== 'pending') return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['listing-ownership'] }),
        queryClient.invalidateQueries({ queryKey: ['listing-ownership-options'] }),
      ]);
    },
  });
}
