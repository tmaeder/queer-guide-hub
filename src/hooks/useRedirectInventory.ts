import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import edgeRules from '../../public/_redirects?raw';
import routeSource from '../routes.tsx?raw';
import { untypedFrom } from '@/integrations/supabase/untyped';
import {
  loadDatabaseInventory,
  parseClientRedirects,
  parseStaticRedirects,
  readInventoryPages,
  venueAliases,
  type ReadInventoryRows,
} from '@/lib/redirects/inventory';

export const STATIC_REDIRECT_INVENTORY = [
  ...parseStaticRedirects(edgeRules),
  ...parseClientRedirects(routeSource),
];

export function useRedirectInventory(scope: string) {
  const [preview, setPreview] = useState<{scope: string; rows: ReturnType<typeof venueAliases>; total: number}>();
  const inventory = useQuery({
    // The existing CMS editor/import invalidations refresh the manual records here too.
    queryKey: ['cms-content-list', 'redirect-inventory', scope],
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const read: ReadInventoryRows = async (table, select, order, ids) => {
        // A single source must not keep all other sources waiting indefinitely.
        const deadline = AbortSignal.timeout(45000);
        const page = async (offset: number, size = 1000, count?: number) => {
          const request = AbortSignal.any([signal, deadline, AbortSignal.timeout(12000)]);
          request.throwIfAborted();
          let query = untypedFrom(table)
            .select(select, count == null ? { count: 'exact' } : {})
            .order(order)
            .range(offset, offset + size - 1);
          if (ids) query = query.in(ids.column, ids.values);
          const result = await query.abortSignal(request);
          request.throwIfAborted();
          return {
            data: result.data as Record<string, unknown>[] | null,
            count: count ?? result.count,
            error: result.error,
          };
        };
        if (table !== 'venue_slug_redirects') return readInventoryPages(page);

        const first = await page(0);
        if (first.error) throw new Error(first.error.message);
        const rows = first.data ?? [];
        const size = rows.length;
        const total = first.count;
        if (total == null || (!size && total)) throw new Error('Missing venue alias page');
        if (size < total && !signal.aborted) setPreview({ scope, rows: venueAliases(rows), total });
        // Respect the actual PostgREST page cap. Keep at most four pages in flight.
        while (rows.length < total) {
          const offsets = Array.from({length: Math.min(4, Math.ceil((total - rows.length) / size))}, (_, i) => rows.length + i * size);
          const pages = await Promise.all(offsets.map(offset => page(offset, size, total)));
          for (const part of pages) {
            if (part.error) throw new Error(part.error.message);
            if (part.data?.length !== Math.min(size, total - rows.length)) throw new Error('Venue aliases changed. Refresh to retry.');
            rows.push(...part.data);
          }
        }
        return rows;
      };
      const result = await loadDatabaseInventory(read, scope);
      if (signal.aborted) throw new Error('Redirect loading cancelled');
      return {
        rows:
          scope === 'all' || scope === 'static'
            ? [...result.rows, ...STATIC_REDIRECT_INVENTORY]
            : result.rows,
        errors: result.errors,
      };
    },
  });
  return { ...inventory, preview: inventory.isPending && preview?.scope === scope ? preview : undefined };
}
