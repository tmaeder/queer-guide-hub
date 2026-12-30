import { useQuery } from '@tanstack/react-query';
import { untypedFrom } from '@/integrations/supabase/untyped';

const selectRows = (table: string, select: string) => untypedFrom(table).select(select);
type AdminFilterBuilder = ReturnType<typeof selectRows>;
import type { AdminTableState } from '@/components/admin/data-table/types';
import { fetchAdminUsers } from '@/lib/adminUsers';

interface UseAdminTableQueryOptions {
  tableName: string;
  select?: string;
  searchColumns?: string[];
  baseFilters?: Record<string, unknown>;
  state: Pick<AdminTableState, 'debouncedSearch' | 'filters' | 'sorting' | 'pagination'>;
  enabled?: boolean;
}

function applyFilters(
  builder: AdminFilterBuilder,
  state: UseAdminTableQueryOptions['state'],
  searchColumns: string[],
  baseFilters: Record<string, unknown>,
) {
  let q = builder;

  // Base filters (always applied)
  for (const [key, value] of Object.entries(baseFilters)) {
    if (value === null) {
      q = q.is(key, null);
    } else {
      q = q.eq(key, value as string);
    }
  }

  // Global search across searchable columns
  if (state.debouncedSearch && searchColumns.length > 0) {
    const term = state.debouncedSearch.replace(/%/g, '');
    const orClauses = searchColumns.map((col) => `${col}.ilike.%${term}%`);
    q = q.or(orClauses.join(','));
  }

  // Entity-specific filters
  for (const [key, value] of Object.entries(state.filters)) {
    if (value === undefined || value === null || value === '' || value === 'all') continue;
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      q = q.in(key, value);
    } else if (typeof value === 'boolean') {
      q = q.eq(key, value);
    } else if (typeof value === 'object') {
      const range = value as { from?: string; to?: string };
      if (range.from) q = q.gte(key, range.from);
      if (range.to) q = q.lte(key, range.to);
    } else if (value === 'is.null') {
      q = q.is(key, null);
    } else if (value === 'not.is.null') {
      q = q.not(key, 'is', null);
    } else {
      q = q.eq(key, value as string);
    }
  }

  return q;
}

export function useAdminTableQuery<T = Record<string, unknown>>(
  options: UseAdminTableQueryOptions,
) {
  const {
    tableName,
    select = '*',
    searchColumns = [],
    baseFilters = {},
    state,
    enabled = true,
  } = options;

  const queryKey = [
    'admin-table',
    tableName,
    state.debouncedSearch,
    state.filters,
    state.sorting,
    state.pagination,
    baseFilters,
  ];

  const query = useQuery({
    queryKey,
    queryFn: async () => {
      if (tableName === 'profiles') {
        const filter = (key: string) => {
          const value = state.filters[key];
          return value === 'all' || value === '' ? undefined : value;
        };
        return fetchAdminUsers<T>({
          p_search: state.debouncedSearch || undefined,
          p_is_online: filter('is_online') as boolean | undefined,
          p_moderation_status: filter('moderation_status') as string | undefined,
          p_user_mode: filter('user_mode') as string | undefined,
          p_sort: state.sorting?.column ?? 'created_at',
          p_sort_asc: state.sorting?.direction === 'asc',
          p_page: state.pagination.page,
          p_per_page: state.pagination.pageSize,
        });
      }
      // Count query
      const countBuilder = untypedFrom(tableName).select(select, { count: 'exact', head: true });
      const filtered = applyFilters(countBuilder, state, searchColumns, baseFilters);
      const { count, error: countError } = await filtered;
      if (countError) throw countError;

      // Data query
      let dataBuilder = selectRows(tableName, select);
      dataBuilder = applyFilters(dataBuilder, state, searchColumns, baseFilters);

      // Sorting
      if (state.sorting) {
        dataBuilder = dataBuilder.order(state.sorting.column, {
          ascending: state.sorting.direction === 'asc',
        });
      } else {
        dataBuilder = dataBuilder.order('created_at', { ascending: false });
      }

      // Pagination
      const { page, pageSize } = state.pagination;
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;
      dataBuilder = dataBuilder.range(from, to);

      const { data, error } = await dataBuilder;
      if (error) throw error;

      return { data: (data || []) as unknown as T[], totalCount: count || 0 };
    },
    enabled,
    staleTime: 30_000,
    placeholderData: (prev: { data: T[]; totalCount: number } | undefined) => prev,
  });

  return {
    data: query.data?.data ?? [],
    totalCount: query.data?.totalCount ?? 0,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error as Error | null,
    refetch: query.refetch,
  };
}
