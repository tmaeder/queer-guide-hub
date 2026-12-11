import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export interface UserSubmission {
  id: string;
  content_type: string;
  status: string;
  submitted_at: string;
  name: string | null;
  promoted: boolean;
  /** Live record the submission became, when published. */
  promoted_to_id: string | null;
  promoted_to_table: string | null;
  reviewer_notes: string | null;
}

/** A user's own community submissions with review status. Own-profile only (RLS-enforced). */
export function useUserSubmissions(userId: string | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['user-submissions', userId],
    enabled: !!userId && enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<UserSubmission[]> => {
      const { data, error } = await supabase
        .from('community_submissions')
        .select(
          'id, content_type, status, submitted_at, data, promoted_to_id, promoted_to_table, reviewer_notes',
        )
        .eq('submitted_by', userId!)
        .order('submitted_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []).map((s) => {
        const payload = s.data as Record<string, unknown> | null;
        return {
          id: s.id,
          content_type: s.content_type,
          status: s.status,
          submitted_at: s.submitted_at,
          name: ((payload?.name ?? payload?.title) as string | undefined) ?? null,
          promoted: !!s.promoted_to_id,
          promoted_to_id: s.promoted_to_id ?? null,
          promoted_to_table: s.promoted_to_table ?? null,
          reviewer_notes: s.reviewer_notes ?? null,
        };
      });
    },
  });
}

/** Review buckets for the Contribute status line. Published counts as accepted. */
const IN_REVIEW = new Set(['pending', 'needs_info', 'reviewing']);
const DECLINED = new Set(['rejected', 'duplicate', 'spam']);

export function summarizeSubmissions(submissions: UserSubmission[]) {
  let inReview = 0;
  let accepted = 0;
  let declined = 0;
  for (const s of submissions) {
    if (s.promoted || s.status === 'approved') accepted++;
    else if (DECLINED.has(s.status)) declined++;
    else if (IN_REVIEW.has(s.status)) inReview++;
  }
  return { inReview, accepted, declined };
}
