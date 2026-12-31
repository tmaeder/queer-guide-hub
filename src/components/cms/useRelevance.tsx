import { useEffect, useState } from 'react';
import { untypedFrom } from '@/integrations/supabase/untyped';
import { RelevanceBadge, type Signal } from './Relevance';
const tables = new Set([
  'events',
  'festivals',
  'cms_landmarks',
  'organizations',
  'personalities',
  'unified_tags',
  'guides',
  'news_articles',
  'marketplace_listings',
  'milestones',
]);
export function relevanceTable(type: string) {
  if (type === 'landmarks') return 'cms_landmarks';
  if (['retreats', 'tours', 'cruises', 'festival_events'].includes(type)) return 'events';
  return tables.has(type) ? type : null;
}
type Reference = { contentType: string; id: string; updatedAt?: string };
export function useRelevance(items: Reference[]) {
  const request = JSON.stringify(
    items.flatMap(({ contentType, id, updatedAt }) => {
      const table = relevanceTable(contentType);
      return table && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)
        ? [[table, id, updatedAt]]
        : [];
    }),
  );
  const [result, setResult] = useState<{ key: string; rows: Map<string, Signal> | null }>();
  useEffect(() => {
    if (request === '[]') return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const ids = [...new Set((JSON.parse(request) as string[][]).map(([, id]) => id))];
    async function refresh() {
      const rows = new Map<string, Signal>();
      try {
        for (let i = 0; i < ids.length; i += 80) {
          const { data, error } = await untypedFrom('cms_relevance')
            .select(
              'source_table,source_id,score,reason,web_status,web_url,web_checked_at,web_quote',
            )
            .in('source_id', ids.slice(i, i + 80));
          if (!active) return;
          if (error) throw error;
          for (const row of data as unknown as Signal[])
            rows.set(row.source_table + '/' + row.source_id, row);
        }
        if (active) setResult({ key: request, rows });
      } catch {
        if (active) setResult({ key: request, rows: null });
      }
      if (active) timer = setTimeout(refresh, 30000);
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [request]);
  return (type: string, id: string) => {
    const table = relevanceTable(type);
    if (!table || request === '[]') return null;
    const current = result?.key === request ? result.rows : undefined;
    return (
      <RelevanceBadge signal={current?.get(table + '/' + id)} unavailable={current === null} />
    );
  };
}
