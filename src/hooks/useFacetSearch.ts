import { useQuery } from '@tanstack/react-query';
import { useDebounce } from './useDebounce';
import { searchFetch } from '@/lib/searchFetch';
import { toWorkerFilters, type SearchFilters } from './useSearch';

export type FacetQueryField = 'tags' | 'city' | 'category' | 'country' | 'target_groups';

interface FacetQueryResponse {
  facetDistribution?: Record<string, Record<string, number>>;
  facetQueryUnsupported?: boolean;
}

/**
 * "Search within" one facet list. Typesense answers with every matching value
 * across the whole result set, not just the top values the page already has.
 * When the worker cannot (Postgres path) it says so, and the caller filters the
 * values it already holds; `values` is null in that case.
 */
export function useFacetSearch(
  field: FacetQueryField,
  prefix: string,
  query: string,
  filters: SearchFilters,
) {
  const q = useDebounce(prefix.trim(), 150);
  const result = useQuery({
    queryKey: ['facet-search', field, q, query, JSON.stringify(filters)],
    enabled: q.length >= 1,
    retry: false,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const data = await searchFetch<FacetQueryResponse>(
        '/',
        { query, filters: toWorkerFilters(filters), facetQuery: { field, q } },
        { signal, retryOnTimeout: false },
      );
      return data.facetQueryUnsupported ? null : (data.facetDistribution?.[field] ?? {});
    },
  });
  return { values: result.data ?? null, loading: result.isFetching, active: q.length >= 1 };
}
