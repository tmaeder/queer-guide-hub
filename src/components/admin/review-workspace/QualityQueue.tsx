import { useRelevance } from '@/components/cms/useRelevance';
import { QualityCaseLinks } from '@/components/cms/editor/QualityCaseLinks';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { reviewEntityTable } from './reviewEvidence';
import { useDebounce } from '@/hooks/useDebounce';
import { Input } from '@/components/ui/input';
import {
  getStatusColor,
  getStatusTint,
  resolveRowStatus,
} from '@/components/cms/ContentListPanel/types';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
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
  const [params, setParams] = useSearchParams();
  const page = Math.min(1000000, Math.max(0, Math.floor(Number(params.get('qualityPage')) || 0)));
  const filter = params.get('qualityStatus') ?? '';
  const byRelevance = filter.startsWith('relevance-');
  const type = params.get('qualityType') ?? '';
  const text = params.get('qualitySearch') ?? '';
  const search = useDebounce(text.trim(), 300);
  function change(key: string, value: string) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('qualityPage');
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  }
  const setPage = (n: number) => change('qualityPage', n ? String(n) : '');
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['cms-quality', 'queue', page, filter, search, type],
    refetchInterval: 15000,
    queryFn: async () => {
      const query = untypedFrom(byRelevance ? 'cms_relevance_inbox' : 'cms_quality_inbox').select(
        qualityFields,
        { count: 'exact' },
      );
      if (search) query.ilike('record_label', '%' + search.replace(/[\\%_]/g, '\\$&') + '%');
      if (type) query.eq('source_table', type);
      if (filter.startsWith('relevance-web-'))
        query.eq('web_status', filter.slice('relevance-web-'.length));
      else if (filter === 'relevance-weak') query.lt('score', 40);
      else if (filter === 'relevance-review') query.gte('score', 40).lt('score', 80);
      else if (filter === 'relevance-strong') query.gte('score', 80);
      else if (filter === 'relevance-pending') query.is('score', null);
      else if (filter === 'linked') query.eq('has_cases', true);
      else if (filter) query.eq('state', filter);
      else query.or('has_cases.eq.true,state.in.(' + openQualityStates.join(',') + ')');
      const { data, error, count } = await query
        .order('updated_at')
        .order('source_table')
        .order('source_id')
        .range(page * pageSize, (page + 1) * pageSize - 1);
      if (error) throw error;
      return {
        rows: data as unknown as SavedQuality[],
        count: count ?? 0,
      };
    },
  });
  const relevance = useRelevance(
    (data?.rows ?? []).map((r) => ({
      contentType: r.source_table,
      id: r.source_id,
      updatedAt: r.version,
    })),
  );
  return (
    <section className="min-h-0 flex-1 overflow-auto p-4 md:p-6" aria-label="Quality checks">
      <div className="flex flex-wrap items-center gap-4">
        <Input
          aria-label="Search Quality"
          placeholder="Search records"
          className="h-10 max-w-sm"
          value={text}
          onChange={(e) => change('qualitySearch', e.target.value)}
        />
        <select
          aria-label="Quality content type"
          value={type}
          className="h-10 rounded-element border bg-card px-4"
          onChange={(e) => change('qualityType', e.target.value)}
        >
          <option value="">All content</option>
          {Object.keys(contentFields)
            .sort()
            .map((t) => (
              <option key={t} value={t}>
                {t.replaceAll('_', ' ')}
              </option>
            ))}
        </select>
        <select
          className="rounded-element border bg-card p-2"
          aria-label="Quality status"
          value={filter}
          onChange={(e) => {
            change('qualityStatus', e.target.value);
          }}
        >
          <option value="">All open work</option>
          <option value="relevance-weak">Relevance · Weak (0–39)</option>
          <option value="relevance-review">Relevance · Review (40–79)</option>
          <option value="relevance-strong">Relevance · Strong (80–100)</option>
          <option value="relevance-pending">Relevance · Pending</option>
          <optgroup label="Website evidence">
            <option value="relevance-web-confirmed">Evidence found</option>
            <option value="relevance-web-mismatch">Check source identity</option>
            <option value="relevance-web-unclear">Evidence unclear</option>
            <option value="relevance-web-missing">Missing source</option>
            <option value="relevance-web-unsafe">Unsuitable URL</option>
            <option value="relevance-web-unavailable">Unavailable · retry scheduled</option>
            <option value="relevance-web-queued">Website check queued</option>
            <option value="relevance-web-expired">Recheck due</option>
            <option value="relevance-web-protected">Protected · manual review</option>
          </optgroup>
          <option value="linked">Open review tasks</option>
          {Object.keys(qualityLabels).map((s) => (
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
        <strong>{data ? data.count.toLocaleString() : '—'} records</strong> · Each record appears
        once. Passing Quality leaves linked review tasks and publication unchanged.
      </p>
      {error && <p role="alert">Quality queue unavailable. Try refreshing.</p>}
      {isFetching && !data && <p>Loading checks…</p>}
      {data?.rows.length === 0 && <p>No checks on this page.</p>}
      {data?.rows.map((row) => (
        <div
          key={row.source_table + '/' + row.source_id}
          className="space-y-2 border-b border-border py-4"
        >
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
              {qualityLabels[row.state] ?? 'Quality not assessed'}{' '}
              {row.output && row.output.quality_score + '/100'}
            </span>
          </button>
          {relevance(row.source_table, row.source_id)}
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

// Only read the lifecycle fields of known CMS entities. Task status describes the queue itself.
const contentFields: Record<string, string> = {
  venues: 'review_status',
  events: 'status,is_public',
  festivals: 'listed',
  cities: 'shell_status,seo_indexable',
  organizations: 'status',
  personalities: 'visibility,review_status',
  marketplace_brands: 'publication_status',
  unified_tags: 'status',
  guides: 'status',
  marketplace_listings: 'status',
  milestones: 'status',
  hotels: 'archived_at',
  news_articles: 'published_at,archived_at',
  queer_villages: 'shell_status',
  countries: 'shell_status',
  community_groups: 'archived_at',
  cms_landmarks: 'id',
  community_submissions: 'id',
};
function contentStatus(record?: Record<string, unknown> | null) {
  if (!record) return undefined;
  if (record.archived_at) return 'Archived';
  if ('published_at' in record) return record.published_at ? 'Published' : 'Draft';
  if ('archived_at' in record) return 'Not archived';
  const value =
    record.publication_status ??
    record.visibility ??
    record.status ??
    record.review_status ??
    record.shell_status;
  if (typeof value !== 'string') return undefined;
  return resolveRowStatus(value, {
    hiddenLabel: record.is_public === false ? 'hidden' : undefined,
    archivedLabel: value === 'ghost' ? 'Archived' : undefined,
  }).label;
}
export function ReviewQualityStatus({ item }: { item: ReviewItem }) {
  const { openEditor } = useAdminShell();
  const table = reviewEntityTable(item.entity_table ?? item.content_type);
  const id = item.entity_id;
  const enabled = Boolean(table && id && /^[0-9a-f-]{36}$/i.test(id));
  const quality = useQuery({
    queryKey: ['cms-quality', 'review-task', table, id],
    enabled,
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
  const fields = table && Object.hasOwn(contentFields, table) ? contentFields[table] : null;
  const status = useQuery({
    queryKey: ['cms-quality', 'content-status', table, id],
    enabled: enabled && !!fields && fields !== 'id',
    refetchInterval: 30000,
    queryFn: async () => {
      const { data, error } = await untypedFrom(table!).select(fields!).eq('id', id!).maybeSingle();
      if (error) throw error;
      return contentStatus(data as unknown as Record<string, unknown>) ?? null;
    },
  });
  const relevance = useRelevance([{ contentType: table ?? '', id: id ?? '' }]);
  if (!enabled || !table || !id) return null;
  const row = quality.data;
  const issues = row?.output?.issues ?? [];
  const suggestions = row?.output?.suggestions ?? [];
  const state = row
    ? qualityLabels[row.state]
    : quality.isError
      ? 'Unavailable'
      : quality.isLoading
        ? 'Checking…'
        : 'Not reviewed yet';
  return (
    <section
      aria-label="Record status"
      className="max-h-40 shrink-0 overflow-y-auto border-b border-border px-4 text-xs md:px-6"
    >
      <details>
        <summary className="cursor-pointer py-2 font-medium text-muted-foreground hover:text-foreground">
          Record details
          {status.data && <span> · {status.data}</span>}
          {issues.length > 0 && (
            <span className="font-semibold text-foreground">
              {' '}
              · {issues.length} quality {issues.length === 1 ? 'issue' : 'issues'}
            </span>
          )}
          {quality.isError && ' · Quality unavailable'}
        </summary>
        {relevance(table, id)}
        <div className="flex flex-wrap items-center gap-2 pb-2">
          <strong>
            Quality · {state} {row?.output && row.output.quality_score + '/100'}
          </strong>
          <span
            className="rounded-badge px-2 py-1"
            style={{
              backgroundColor: getStatusTint(status.data ?? undefined),
              color: status.data ? getStatusColor(status.data) : undefined,
            }}
          >
            Content · {status.data ?? (status.isLoading ? 'Loading…' : 'Unavailable')}
          </span>
          {fields && (
            <button
              type="button"
              className="ml-auto underline underline-offset-2"
              onClick={() => openEditor(qualityEditor(table), id)}
            >
              Open saved record
            </button>
          )}
        </div>
        {issues.length > 0 && <p className="mt-1 break-words">{issues[0].message}</p>}
        {(issues.length > 1 || suggestions.length > 0) && (
          <details className="mt-1">
            <summary className="cursor-pointer">
              {issues.length} issues · {suggestions.length} suggestions
            </summary>
            <ul className="list-disc space-y-1 pl-4">
              {issues.slice(1).map((issue, i) => (
                <li key={i}>
                  {issue.field} · {issue.message}
                </li>
              ))}
              {suggestions.map((s, i) => (
                <li key={i}>
                  {s.field} · {s.why || 'Review suggested change'}
                  {typeof s.value === 'string' && <p className="break-words">{s.value}</p>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </details>
    </section>
  );
}
