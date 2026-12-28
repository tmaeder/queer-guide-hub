import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { Button } from '@/components/ui/button';
import { MergeFieldChoices } from './MergeFieldChoices';
import type { TriageAnswers } from './resolveDecision';

export interface MergePreview {
  keep_id: string;
  drop_id: string;
  revision: string;
  keep: Record<string, unknown>;
  drop: Record<string, unknown>;
  automatic: Record<string, unknown>;
  references?: Record<string, string>;
}

interface Props {
  reviewId: string;
  keepId: string | null;
  answers: TriageAnswers;
  onChange: (patch: Partial<TriageAnswers>) => void;
  disabled?: boolean;
  onReadyChange?: (ready: boolean) => void;
  requireExactPreview?: boolean;
}

const MANUAL_IDENTITY_FIELDS = [
  'name',
  'category',
  'address',
  'postal_code',
  'timezone',
  'phone',
  'coordinates',
];

const pairUnavailable = (error: unknown): boolean =>
  /review pair is no longer open|record no longer available for merging/.test(
    (error as { message?: string } | null)?.message ?? '',
  );

export function DedupFieldMerge({
  reviewId,
  keepId,
  answers,
  onChange,
  disabled,
  onReadyChange,
  requireExactPreview,
}: Props) {
  const queryClient = useQueryClient();
  const preview = useQuery({
    queryKey: ['dedup-merge-preview', reviewId, keepId],
    queryFn: async () => {
      const { data, error } = await untypedRpc('preview_dedup_review_merge', {
        p_id: reviewId,
        p_keep_id: keepId,
      });
      if (error) throw error;
      return data as MergePreview;
    },
    staleTime: 0,
    retry: (attempt, error) => !pairUnavailable(error) && attempt < 2,
  });

  useEffect(() => {
    if (!requireExactPreview) return;
    const revision = preview.isSuccess && !preview.isFetching ? preview.data.revision : undefined;
    if (answers.mergeRevision !== revision) {
      onChange({ mergeRevision: revision, mergeFields: {} });
    }
  }, [
    requireExactPreview,
    preview.isSuccess,
    preview.isFetching,
    preview.data,
    answers.mergeRevision,
    onChange,
  ]);

  useEffect(() => {
    onReadyChange?.(preview.isSuccess && !preview.isFetching);
  }, [preview.isSuccess, preview.isFetching, onReadyChange]);

  useEffect(() => {
    if (!pairUnavailable(preview.error)) return;
    void queryClient.invalidateQueries({ queryKey: ['admin-review'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-review-summary'] });
  }, [preview.error, queryClient]);

  if (preview.isPending) {
    return (
      <p role="status" className="py-4 text-sm text-muted-foreground">
        Loading merge fields…
      </p>
    );
  }
  if (preview.isError) {
    return (
      <div role="alert" className="space-y-2 py-4 text-sm">
        <p>
          {pairUnavailable(preview.error)
            ? 'This pair was already reviewed or merged. Refreshing the queue…'
            : 'Could not load field choices.'}
        </p>
        <Button variant="outline" size="sm" onClick={() => void preview.refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  const data = preview.data;
  const choices = answers.mergeRevision === data.revision ? (answers.mergeFields ?? {}) : {};
  const automatic = requireExactPreview
    ? {
        ...data.automatic,
        ...Object.fromEntries(
          MANUAL_IDENTITY_FIELDS.filter((field) =>
            Object.prototype.hasOwnProperty.call(data.keep, field),
          ).map((field) => [field, data.keep[field]]),
        ),
      }
    : data.automatic;

  return (
    <MergeFieldChoices
      name={reviewId}
      records={[
        { id: data.keep_id, label: 'Keeping record', values: data.keep },
        { id: data.drop_id, label: 'Other record', values: data.drop },
      ]}
      automatic={automatic}
      lockedFields={requireExactPreview ? MANUAL_IDENTITY_FIELDS : undefined}
      references={data.references}
      choices={choices}
      onChange={(next) => onChange({ mergeFields: next, mergeRevision: data.revision })}
      disabled={disabled}
      notice={
        answers.mergeRevision && answers.mergeRevision !== data.revision
          ? 'Records changed. Review field choices again before merging.'
          : undefined
      }
    />
  );
}
