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
  readVenuePages,
  venueAliases,
  type ReadInventoryRows,
} from '@/lib/redirects/inventory';

export const STATIC_REDIRECT_INVENTORY = [
  ...parseStaticRedirects(edgeRules),
  ...parseClientRedirects(routeSource),
];

export function useRedirectInventory(scope: string) {
  const [preview, setPreview] = useState<{
    scope: string;
    rows: ReturnType<typeof venueAliases>;
    loaded: number;
    total: number;
  }>();
  const inventory = useQuery({
    // The existing CMS editor/import invalidations refresh the manual records here too.
    queryKey: ['cms-content-list', 'redirect-inventory', scope],
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const read: ReadInventoryRows = async (table, select, order, ids) => {
        // A single source must not keep all other sources waiting indefinitely.
        const venues = table === 'venue_slug_redirects';
        const deadline = AbortSignal.timeout(venues ? 180000 : 45000);
        const page = async (offset: number, count?: number, after?: string, through?: string) => {
          const request = AbortSignal.any([signal, deadline, AbortSignal.timeout(12000)]);
          request.throwIfAborted();
          let query = untypedFrom(table)
            .select(select, count == null ? { count: 'exact' } : {})
            .order(order)
            .range(offset, offset + 999);
          if (after !== undefined) query = query.gt(order, after);
          if (through !== undefined) query = query.lte(order, through);
          if (ids) query = query.in(ids.column, ids.values);
          const result = await query.abortSignal(request);
          request.throwIfAborted();
          return {
            data: result.data as Record<string, unknown>[] | null,
            count: count ?? result.count,
            error: result.error,
          };
        };
        if (!venues) return readInventoryPages(page);
        let sample: ReturnType<typeof venueAliases> | undefined;
        return readVenuePages(
          (after, through, count) => page(0, count, after, through),
          (rows, loaded, total) => {
            if (signal.aborted) return;
            sample ??= venueAliases(rows);
            setPreview({ scope, rows: sample, loaded, total });
          },
        );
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
  return {
    ...inventory,
    preview: inventory.isPending && preview?.scope === scope ? preview : undefined,
  };
}
