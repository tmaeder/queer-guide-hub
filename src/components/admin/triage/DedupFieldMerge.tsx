import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { Button } from '@/components/ui/button';
import { StructuredValue } from './StructuredDataView';
import type { TriageAnswers } from './resolveDecision';

export interface MergePreview {
  keep_id: string;
  drop_id: string;
  revision: string;
  keep: Record<string, unknown>;
  drop: Record<string, unknown>;
  automatic: Record<string, unknown>;
}

interface Props {
  reviewId: string;
  keepId: string | null;
  answers: TriageAnswers;
  onChange: (patch: Partial<TriageAnswers>) => void;
  disabled?: boolean;
  onReadyChange?: (ready: boolean) => void;
}

const empty = (value: unknown): boolean =>
  value == null || value === '' || (typeof value === 'object' && Object.values(value).every(empty));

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
  const priority = ['name', 'title', 'description', 'bio', 'address', 'website', 'phone', 'email'];
  const fields = Object.keys(data.keep)
    .filter((field) => !empty(data.keep[field]) || !empty(data.drop[field]))
    .sort(
      (a, b) =>
        (priority.indexOf(a) < 0 ? priority.length : priority.indexOf(a)) -
          (priority.indexOf(b) < 0 ? priority.length : priority.indexOf(b)) || a.localeCompare(b),
    );

  const identical = fields.filter(
    (field) => JSON.stringify(data.keep[field]) === JSON.stringify(data.drop[field]),
  );
  const different = fields.filter((field) => !identical.includes(field));

  // The record whose value the automatic merge would keep. Picking it is the
  // same as leaving the field on automatic, so it is not stored as a choice.
  const suggested = (field: string): string | null => {
    const auto = JSON.stringify(data.automatic[field]);
    if (JSON.stringify(data.keep[field]) === auto) return data.keep_id;
    if (JSON.stringify(data.drop[field]) === auto) return data.drop_id;
    return null;
  };

  function choose(field: string, sourceId: string | null) {
    const next = { ...choices };
    if (sourceId && sourceId !== suggested(field)) next[field] = sourceId;
    else delete next[field];
    onChange({ mergeFields: next, mergeRevision: data.revision });
  }

  return (
    <section aria-labelledby="merge-fields-heading" className="pb-4">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="merge-fields-heading" className="font-semibold">
            Choose merged values
          </h3>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            Pick either record for each field. The suggested record is pre-selected: it keeps
            existing values and fills eligible gaps. Changes apply when you approve the merge.
          </p>
        </div>
        {Object.keys(choices).length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => onChange({ mergeFields: {}, mergeRevision: data.revision })}
          >
            Reset choices
          </Button>
        )}
      </div>
      {answers.mergeRevision && answers.mergeRevision !== data.revision && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          Records changed. Review field choices again before merging.
        </p>
      )}
      <div className="space-y-4">
        {different.map((field) => {
          const label = field.replace(/_/g, ' ');
          const suggestion = suggested(field);
          const selected = choices[field] ?? suggestion ?? 'automatic';
          return (
            <fieldset
              key={field}
              disabled={disabled}
              className="min-w-0 rounded-container bg-muted/40 p-4"
            >
              <legend className="px-1 text-sm font-semibold capitalize">{label}</legend>
              <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                {(
                  [
                    [data.keep_id, 'Keeping record', data.keep[field]],
                    [data.drop_id, 'Other record', data.drop[field]],
                  ] as const
                ).map(([id, title, value]) => (
                  <label
                    key={id}
                    className="flex min-w-0 cursor-pointer items-start gap-2 rounded-element bg-background p-4 text-sm has-[:checked]:ring-2 has-[:checked]:ring-foreground"
                  >
                    <input
                      type="radio"
                      name={`merge-${reviewId}-${field}`}
                      value={id}
                      checked={selected === id}
                      onChange={() => choose(field, id)}
                      className="mt-1 shrink-0 accent-foreground"
                    />
                    <span className="min-w-0 break-words">
                      <span className="mb-1 block text-xs text-muted-foreground">
                        {title}
                        {id === suggestion && ' · Suggested'}
                      </span>
                      <StructuredValue value={value} field={field} />
                    </span>
                  </label>
                ))}
                {!suggestion && (
                  <label className="flex items-center gap-2 text-xs sm:col-span-2">
                    <input
                      type="radio"
                      name={`merge-${reviewId}-${field}`}
                      value="automatic"
                      checked={selected === 'automatic'}
                      onChange={() => choose(field, null)}
                      className="accent-foreground"
                    />
                    Automatic
                  </label>
                )}
              </div>
              {selected === 'automatic' && (
                <div className="mt-4 min-w-0 break-words text-sm">
                  <span className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Merged value
                  </span>
                  <StructuredValue value={data.automatic[field]} field={field} />
                </div>
              )}
            </fieldset>
          );
        })}
      </div>
      {identical.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-muted-foreground">
            {identical.length} unchanged field{identical.length === 1 ? '' : 's'} · same in both
            records
          </summary>
          <dl className="mt-2 divide-y divide-border">
            {identical.map((field) => (
              <div key={field} className="py-2">
                <dt className="text-xs capitalize text-muted-foreground">
                  {field.replace(/_/g, ' ')}
                </dt>
                <dd className="mt-1 min-w-0 break-words">
                  <StructuredValue value={data.keep[field]} field={field} />
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </section>
  );
}
