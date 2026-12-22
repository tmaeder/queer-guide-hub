import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { untypedSupabase } from '@/integrations/supabase/untyped';
import type { ReviewItem } from './useAdminReview';

export interface ReviewProposalGroup {
  item: ReviewItem;
  spec: { kind: 'tags' | 'fields' | 'translations' | 'findings'; locale?: string };
  fingerprint: string;
  members: ReviewItem[];
}

export const proposalKey = (item: ReviewItem) => `${item.queue_type}:${item.id}`;

export function useReviewProposalGroup(id: string | null) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['review-proposal-group', user?.id, id],
    enabled: !!user?.id && !!id,
    queryFn: async ({ signal }): Promise<ReviewProposalGroup | null> => {
      const { data, error } = await untypedSupabase
        .rpc('get_admin_review_group_details', { p_group_id: id })
        .abortSignal(signal);
      if (error) throw new Error(error.message);
      return data as ReviewProposalGroup | null;
    },
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });
}
