import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { useAdminShell } from '@/components/admin/shell/AdminShell';
import { untypedFrom } from '@/integrations/supabase/untyped';
import {
  openQualityStates,
  qualityLabels,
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
      const { data, error, count } = await untypedFrom('cms_quality')
        .select(qualityFields + ',record_label', { count: 'exact' })
        .in('state', filter ? [filter] : openQualityStates)
        .order('updated_at')
        .order('version')
        .range(page * pageSize, (page + 1) * pageSize - 1);
      if (error) throw error;
      return {
        rows: data as unknown as (SavedQuality & { record_label: string })[],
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
          <option value="">All open checks</option>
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
        Open a record to fix issues or review the saved version. Quality approval leaves publication
        unchanged.
      </p>
      {error && <p role="alert">Quality queue unavailable. Try refreshing.</p>}
      {isFetching && !data && <p>Loading checks…</p>}
      {data?.rows.length === 0 && <p>No checks on this page.</p>}
      {data?.rows.map((row) => (
        <button
          type="button"
          key={row.version}
          className="flex w-full flex-wrap items-center justify-between gap-4 border-b border-border py-4 text-left hover:bg-muted"
          onClick={() =>
            openEditor(
              row.source_table === 'community_submissions'
                ? 'feedback'
                : row.source_table === 'cms_landmarks'
                  ? 'landmarks'
                  : row.source_table,
              row.source_id,
            )
          }
        >
          <span className="min-w-0 flex-1">
            <strong className="block truncate">{row.record_label || row.source_id}</strong>
            <span className="text-sm text-muted-foreground">
              {row.source_table} · {row.output?.issues[0]?.message || qualityLabels[row.state]}
            </span>
          </span>
          <span>
            {qualityLabels[row.state]} {row.output && row.output.quality_score + '/100'}
          </span>
        </button>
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
