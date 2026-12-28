import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { untypedRpc, untypedSupabase } from '@/integrations/supabase/untyped';
import { isPublicCityLinkRetry } from './cityLinkReceiptRetryEligibility';

type RetryContext = {
  review_id: string;
  native_evidence: string;
  case_id: string;
  case_fingerprint: string;
  proof: string;
  source_url: string;
};

function RetryControl({ reviewId, evidence }: { reviewId: string; evidence: string }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['city-link-receipt-retry', user?.id, reviewId, evidence],
    enabled: !!user?.id,
    queryFn: async ({ signal }): Promise<RetryContext | null> => {
      const { data, error } = await untypedSupabase
        .rpc('get_jev_public_city_link_retry_context', {
          p_review_id: reviewId,
          p_native_evidence: evidence,
        })
        .abortSignal(signal);
      if (error) throw new Error(error.message);
      const context = data as RetryContext | null;
      if (!context || context.review_id !== reviewId || context.native_evidence !== evidence)
        return null;
      return context;
    },
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    retry: false,
  });
  const retry = useMutation({
    retry: false,
    mutationFn: async (context: RetryContext) => {
      const { data, error } = await untypedRpc<{ queued: boolean; case_id: string }>(
        'queue_jev_public_city_link_retry',
        {
          p_review_id: reviewId,
          p_native_evidence: evidence,
          p_case_id: context.case_id,
          p_case_fingerprint: context.case_fingerprint,
          p_proof: context.proof,
        },
      );
      if (error) throw new Error(error.message);
      if (!data?.queued || data.case_id !== context.case_id)
        throw new Error('No exact recheck was queued. Reload the current review.');
    },
    onSettled: () => {
      for (const key of [
        'city-link-receipt-retry',
        'review-case-details',
        'admin-review',
        'admin-review-summary',
        'admin-review-machine',
        'jev-review-health',
        'jev-review-status',
      ])
        void client.invalidateQueries({ queryKey: [key] });
    },
  });
  if (retry.isSuccess)
    return (
      <p role="status" className="text-sm font-medium">
        Exact source recheck queued. The review remains open; no record or decision was changed.
      </p>
    );
  if (!query.data && !retry.isError) return null;
  return (
    <section aria-label="Exact publisher source recheck" className="space-y-4 bg-muted p-4 text-sm">
      <h3 className="font-semibold">Recheck the exact publisher source</h3>
      <p>
        A current recorded source is available for this blocked case. Queue one research attempt for
        this exact evidence version. It does not change the venue or decide the finding.
      </p>
      {query.data && /^https:\/\/spartacus\.gayguide\.travel\//.test(query.data.source_url) && (
        <a
          href={query.data.source_url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium"
        >
          Open recorded publisher detail
        </a>
      )}
      {query.data && (
        <div>
          <Button
            variant="outline"
            disabled={retry.isPending || query.isFetching}
            onClick={() => query.data && retry.mutate(query.data)}
          >
            Queue exact source recheck
          </Button>
        </div>
      )}
      {retry.error && (
        <p role="alert" className="text-destructive">
          {retry.error.message}
        </p>
      )}
    </section>
  );
}

export function CityLinkReceiptRetry({ item }: { item: ReviewItem }) {
  if (!isPublicCityLinkRetry(item)) return null;
  const evidence = (item.meta.details as Record<string, unknown>).evidence as string;
  return <RetryControl key={item.id + ':' + evidence} reviewId={item.id} evidence={evidence} />;
}
