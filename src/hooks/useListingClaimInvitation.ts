import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';
import type { OwnerListingType } from '@/lib/listingOwnership';

export interface ListingClaimInvitation {
  status: 'sent' | 'claimed' | 'declined' | 'bounced' | 'expired' | 'invalid';
  origin?: 'self_service' | 'outreach';
  entity_type?: OwnerListingType;
  listing_name?: string;
  listing_slug?: string | null;
  masked_email?: string | null;
  requires_requester?: boolean;
  private_invitation?: boolean;
}

export function useListingClaimInvitation(token: string | undefined) {
  return useQuery({
    queryKey: ['listing-claim-invitation', token],
    enabled: Boolean(token),
    queryFn: async () => {
      const { data, error } = await untypedRpc<ListingClaimInvitation>(
        'get_listing_claim_invitation',
        { p_token: token },
      );
      if (error) throw new Error(error.message);
      return data ?? { status: 'invalid' as const };
    },
  });
}

export function useListingClaimInvitationAction(token: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (kind: 'accept' | 'decline') => {
      const { data, error } = await untypedRpc<{ status: string; claim_id?: string }>(
        kind === 'accept' ? 'accept_listing_claim_invitation' : 'decline_listing_claim_invitation',
        { p_token: token },
      );
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['listing-claim-invitation', token] }),
        queryClient.invalidateQueries({ queryKey: ['listing-ownership'] }),
      ]);
    },
  });
}
