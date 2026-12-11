import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { RejectionReasonRow } from '@/lib/submissionRejectionReasons';

/**
 * Why the automatic checks rejected the signed-in user's submissions, keyed by
 * submission id. Scoped to auth.uid() inside `my_submission_rejection_reasons`.
 */
export function useSubmissionRejectionReasons(enabled: boolean) {
  return useQuery({
    queryKey: ['my-submission-rejection-reasons'],
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<Record<string, RejectionReasonRow[]>> => {
      const { data, error } = await supabase.rpc('my_submission_rejection_reasons' as never);
      if (error) throw error;
      const byId: Record<string, RejectionReasonRow[]> = {};
      for (const row of (data ?? []) as {
        submission_id: string;
        code: string;
        title: string | null;
      }[]) {
        (byId[row.submission_id] ??= []).push({ code: row.code, title: row.title });
      }
      return byId;
    },
  });
}
