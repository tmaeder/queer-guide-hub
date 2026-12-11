import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { detailHref } from '@/lib/searchRoutes';

/** Tables a submission can be promoted into, and the route type for each. */
const TABLE_TYPES: Record<string, string> = {
  events: 'event',
  venues: 'venue',
  hotels: 'hotel',
  marketplace_listings: 'marketplace',
  personalities: 'personality',
  news_articles: 'news',
  organizations: 'organization',
};

export interface PromotedRef {
  promoted_to_id: string | null;
  promoted_to_table: string | null;
}

/**
 * Public page for each published submission, keyed by the live record's id.
 * Reads slugs under the caller's own RLS, so a record they cannot see (a
 * draft, or one removed since) gets no link rather than a 404.
 */
export function usePublishedSubmissionLinks(refs: PromotedRef[]) {
  const byTable: Record<string, string[]> = {};
  for (const r of refs) {
    if (!r.promoted_to_id || !r.promoted_to_table || !TABLE_TYPES[r.promoted_to_table]) continue;
    (byTable[r.promoted_to_table] ??= []).push(r.promoted_to_id);
  }
  const key = Object.entries(byTable)
    .map(([t, ids]) => `${t}:${[...ids].sort().join(',')}`)
    .sort();

  return useQuery({
    queryKey: ['published-submission-links', key],
    enabled: key.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Record<string, string>> => {
      const links: Record<string, string> = {};
      await Promise.all(
        Object.entries(byTable).map(async ([table, ids]) => {
          type Row = { id: string; slug: string | null; duplicate_of_id: string | null };
          const read = async (keys: string[]): Promise<Row[]> => {
            const { data, error } = await supabase
              .from(table as 'events')
              .select('id, slug, duplicate_of_id')
              .in('id', keys);
            return error ? [] : ((data ?? []) as Row[]);
          };
          // A merged record redirects nowhere useful by itself: follow
          // duplicate_of_id to the surviving entry (bounded, in case of chains).
          const target: Record<string, string> = Object.fromEntries(ids.map((id) => [id, id]));
          const rows: Record<string, Row> = {};
          let pending = ids;
          for (let hop = 0; hop < 4; hop++) {
            if (pending.length > 0) for (const row of await read(pending)) rows[row.id] = row;
            const next = new Set<string>();
            let moved = false;
            for (const id of ids) {
              const dup = rows[target[id]]?.duplicate_of_id;
              if (dup) {
                target[id] = dup;
                moved = true;
                if (!rows[dup]) next.add(dup);
              }
            }
            if (!moved) break;
            pending = [...next];
          }
          for (const id of ids) {
            const row = rows[target[id]];
            if (!row || row.duplicate_of_id) continue;
            const href = detailHref({ type: TABLE_TYPES[table], slug: row.slug, id: row.id });
            if (href) links[id] = href;
          }
        }),
      );
      return links;
    },
  });
}
