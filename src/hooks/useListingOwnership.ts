import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import type { ListingOwnerClaim, OwnedListing, OwnerListingType } from '@/lib/listingOwnership';

export function useListingOwnership(review = false, page = 0) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['listing-ownership', user?.id, review, page],
    enabled: Boolean(user),
    queryFn: async () => {
      let query = untypedFrom('listing_owner_claims').select('*');
      query = review ? query.in('status', ['pending', 'verified']) : query.eq('user_id', user!.id);
      if (review) query = query.order('status', { ascending: true });
      query = query.order('created_at', { ascending: false });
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
}

const NO_OPTIONS: ListingOwnershipOptions = {
  domain_match: false,
  domain_instant: false,
  listed_email_masked: null,
  code_available: false,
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
