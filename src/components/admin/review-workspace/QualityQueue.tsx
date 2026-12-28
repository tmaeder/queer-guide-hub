import { QualityCaseLinks } from '@/components/cms/editor/QualityCaseLinks';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { reviewEntityTable } from './reviewEvidence';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { useAdminShell } from '@/components/admin/shell/AdminShell';
import { untypedFrom } from '@/integrations/supabase/untyped';
import {
  openQualityStates,
  qualityLabels,
  qualityEditor,
  qualityFields,
  type SavedQuality,
} from '@/lib/cms/quality';

const pageSize = 30;
export function QualityQueue() {
  const { openEditor } = useAdminShell();
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState('');
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['cms-quality', 'queue', page, filter],
    refetchInterval: 15000,
    queryFn: async () => {
      const query = untypedFrom('cms_quality_inbox').select(qualityFields, { count: 'exact' });
      if (filter === 'linked') query.eq('has_cases', true);
      else if (filter) query.eq('state', filter);
      else query.or('has_cases.eq.true,state.in.(' + openQualityStates.join(',') + ')');
      const { data, error, count } = await query
        .order('updated_at')
        .order('version')
        .range(page * pageSize, (page + 1) * pageSize - 1);
      if (error) throw error;
      return {
        rows: data as unknown as SavedQuality[],
        count: count ?? 0,
      };
    },
  });
  return (
    <section className="h-full overflow-auto p-4 md:p-6">
      <div className="flex flex-wrap items-center gap-4">
        <Button variant="outline" asChild>
          <Link to="/admin">Review queue</Link>
        </Button>
        <h1 className="text-title font-bold">Quality {data && '(' + data.count + ')'}</h1>
        <select
          className="rounded-element border bg-card p-2"
          aria-label="Quality status"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setPage(0);
          }}
        >
          <option value="">All open work</option>
          <option value="linked">Open review tasks</option>
          {[...openQualityStates, 'pending'].map((s) => (
            <option key={s} value={s}>
              {qualityLabels[s as SavedQuality['state']]}
            </option>
          ))}
        </select>
        <Button disabled={isFetching} variant="ghost" onClick={() => void refetch()}>
          Refresh
        </Button>
      </div>
      <p className="my-4 text-sm text-muted-foreground">
        Each record appears once. Passing Quality leaves linked review tasks and publication
        unchanged.
      </p>
      {error && <p role="alert">Quality queue unavailable. Try refreshing.</p>}
      {isFetching && !data && <p>Loading checks…</p>}
      {data?.rows.length === 0 && <p>No checks on this page.</p>}
      {data?.rows.map((row) => (
        <div key={row.version} className="space-y-2 border-b border-border py-4">
          <button
            type="button"
            className="flex w-full flex-wrap items-center justify-between gap-4 text-left hover:bg-muted"
            onClick={() => openEditor(qualityEditor(row.source_table), row.source_id)}
          >
            <span className="min-w-0 flex-1">
              <strong className="block truncate">{row.record_label || row.source_id}</strong>
              <span className="text-sm text-muted-foreground">
                {[row.source_table, row.output?.issues[0]?.message].filter(Boolean).join(' · ')}
              </span>
            </span>
            <span>
              {qualityLabels[row.state]} {row.output && row.output.quality_score + '/100'}
            </span>
          </button>
          <QualityCaseLinks row={row} />
        </div>
      ))}
      <div className="mt-4 flex gap-2">
        <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
          Previous
        </Button>
        <Button
          variant="outline"
          disabled={!data || (page + 1) * pageSize >= data.count}
          onClick={() => setPage(page + 1)}
        >
          Next
        </Button>
      </div>
    </section>
  );
}

// Reading a review task must never enqueue inference or create a saved check.
export function ReviewQualityStatus({ item }: { item: ReviewItem }) {
  const { openEditor } = useAdminShell();
  const table = reviewEntityTable(item.entity_table ?? item.content_type);
  const id = item.entity_id;
  const { data: row } = useQuery({
    queryKey: ['cms-quality', 'review-task', table, id],
    enabled: Boolean(
      table && id && item.queue_type !== 'review-group' && /^[0-9a-f-]{36}$/i.test(id),
    ),
    refetchInterval: 30000,
    queryFn: async () => {
      const { data, error } = await untypedFrom('cms_quality')
        .select('state,output')
        .eq('source_table', table!)
        .eq('source_id', id!)
        .maybeSingle();
      if (error) throw error;
      return data as unknown as Pick<SavedQuality, 'state' | 'output'> | null;
    },
  });
  if (!row || !table || !id) return null;
  return (
    <button
      type="button"
      className="shrink-0 border-b border-border px-4 py-2 text-left text-xs hover:bg-muted md:px-6"
      onClick={() => openEditor(qualityEditor(table), id)}
    >
      <strong>
        Quality · {qualityLabels[row.state]} {row.output && row.output.quality_score + '/100'}
      </strong>
      {row.output?.issues[0] && (
        <span className="line-clamp-2">{row.output.issues[0].message}</span>
      )}
      <span className="ml-2 underline">Open saved record</span>
    </button>
  );
}
