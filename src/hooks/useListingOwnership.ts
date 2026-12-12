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
      return (data ?? []) as unknown as ListingOwnerClaim[];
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

type OwnershipAction =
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
        action.kind === 'request'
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
      ]);
    },
  });
}
