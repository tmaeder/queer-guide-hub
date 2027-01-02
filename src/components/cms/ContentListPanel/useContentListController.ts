import { fetchManagedOptions } from '@/hooks/useManagedOptions';
/**
 * useContentListController — encapsulates state, persistence, dynamic option
 * loading, debouncing, data fetching, sort, and selection logic for the
 * ContentList shell. Keeps Rules-of-Hooks order stable.
 */

import type { WorkspaceListOptions } from './workspaceTypes';
import { queryLocalRows } from './localRows';
import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { loadExactRelationCounts } from '@/lib/exactRelationCounts';
import { untypedSupabase } from '@/integrations/supabase/untyped';
import {
  applyFilters,
  applyContentScope,
  applyContentSearch,
  applySorts,
  applyArchivedView,
  applyMergedView,
  applyEmbeddedLiveScope,
  applyEmbeddedFilterScopes,
  resolveEmbeddedFilters,
  type ArchivedView,
  type MergedView,
} from './filterOps';
import { normalizeSpec, type Filter, type SortSpec, type ViewSpec } from './viewSpec';
import { useParams } from 'react-router';
import { useContext } from 'react';
import { getContentType, getContentTypeIds } from '@/config/contentTypeRegistry';
import { AdminShellContext } from '@/components/admin/shell/AdminShell';
import type { ContentView } from './types';
import type { ContentTypeConfig, FieldConfig, SelectOption } from '@/types/cms';
import {
  toListItem,
  loadPersistedState,
  persistState,
  type ListItem,
  type SortDir,
  type SortField,
} from './types';

/** Safe hook: returns AdminShell context or no-op fallback (for use outside AdminShell) */
function useAdminShellSafe() {
  const ctx = useContext(AdminShellContext);
  return ctx ?? { openEditor: () => {}, closeEditor: () => {} };
}

export interface UseContentListControllerArgs extends WorkspaceListOptions {
  contentTypeId?: string;
  onEdit?: (contentType: string, itemId: string) => void;
  onCreate?: (contentType: string) => void;
}

export function useContentListController({
  contentTypeId: propTypeId,
  onEdit: propOnEdit,
  onCreate: propOnCreate,
  configOverride,
  source,
  refreshKey,
  operational,
}: UseContentListControllerArgs) {
  const { type: routeType } = useParams<{ type?: string }>();
  const { openEditor } = useAdminShellSafe();

  const contentTypeId = configOverride?.id ?? propTypeId ?? routeType;
  const onEdit = propOnEdit ?? ((ct: string, id: string) => openEditor(ct, id));
  const onCreate = propOnCreate ?? ((ct: string) => openEditor(ct, null));

  const config = configOverride ?? (contentTypeId ? getContentType(contentTypeId) : null);

  const persistKey = contentTypeId ? `cms-list:${contentTypeId}` : null;
  const persisted = useMemo(
    () => (persistKey ? loadPersistedState(persistKey) : null),
    [persistKey],
  );

  // Fallback used only when the persisted spec carries no sorts at all.
  const initialSortField: SortField = config?.defaultSort?.field ?? 'updated_at';
  const initialSortDir: SortDir = config?.defaultSort?.dir ?? 'desc';

  const [items, setItems] = useState<ListItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [countLoading, setCountLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadVersion = useRef(0);
  const countCache = useRef<{ key: string; count: number; at: number } | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  // `sorts` is the source of truth and its ARRAY ORDER is the precedence.
  // sortField/sortDir stay as derived values of the primary sort so the table
  // headers keep their existing props.
  const [sorts, setSorts] = useState<SortSpec[]>(() =>
    normalizeSpec({ sorts: persisted?.sorts }, config ?? null).sorts.length
      ? normalizeSpec({ sorts: persisted?.sorts }, config ?? null).sorts
      : [{ field: initialSortField, dir: initialSortDir }],
  );
  const sortField: SortField = sorts[0]?.field ?? initialSortField;
  const sortDir: SortDir = sorts[0]?.dir ?? initialSortDir;
  // `filters` is an ORDERED LIST, not a map keyed by field: two filters on the
  // same field (price >= 1 AND price <= 4) are legal and a map cannot hold them.
  const [filters, setFilters] = useState<Filter[]>(() =>
    normalizeSpec({ filters: persisted?.filters }, config ?? null).filters.filter(
      (f) => contentTypeId !== 'taxonomy_terms' || f.id !== 'url-taxonomy',
    ),
  );
  // Ordered list of VISIBLE fields. Replaces the old subtractive
  // `hiddenColumns`: the array is the column order, so there is no second
  // ordering structure that could disagree with it.
  const [columns, setColumns] = useState<string[]>(
    () => normalizeSpec({ columns: persisted?.columns }, config ?? null).columns,
  );
  // View + board grouping persist per content type, so a chosen layout survives
  // navigating away and back.
  // Phones default to cards: a many-column table at 390px is a sideways
  // scroll with a clipped title column. A layout the user chose still wins.
  const [view, setView] = useState<ContentView>(
    operational
      ? 'table'
      : (persisted?.view ??
          (typeof window !== 'undefined' && window.innerWidth < 768 ? 'gallery' : 'table')),
  );
  const [groupBy, setGroupBy] = useState<string | null>(persisted?.groupBy ?? null);
  const [dateField, setDateField] = useState<string | null>(persisted?.dateField ?? null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [optionsVersion, setOptionsVersion] = useState(0);
  useEffect(() => {
    const refresh = () => setOptionsVersion((v) => v + 1);
    window.addEventListener('taxonomy-options-changed', refresh);
    return () => window.removeEventListener('taxonomy-options-changed', refresh);
  }, []);
  const [dynamicOptions, setDynamicOptions] = useState<Record<string, SelectOption[]>>({});
  /**
   * Which slice of the list to show. Deliberately NOT persisted alongside the
   * view spec: "I am looking at archived rows" is a momentary task, and a
   * sticky archived-only list that survives a reload is indistinguishable from
   * a list that has lost its contents.
   */
  // Cancelled events are not archived; the live slice already includes them.
  const defaultArchivedView: ArchivedView = 'live';
  const [archivedView, setArchivedView] = useState<ArchivedView>(defaultArchivedView);
  /** Same reasoning as `archivedView`: a momentary task, never persisted. */
  const [mergedView, setMergedView] = useState<MergedView>('unmerged');

  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  const allListColumns: FieldConfig[] = useMemo(
    () => (config?.fields ?? []).filter((f) => f.listColumn),
    [config],
  );
  // Spec order, not config order — `columns` is what the user arranged.
  const extraColumns: FieldConfig[] = useMemo(() => {
    const byName = new Map((config?.fields ?? []).map((f) => [f.name, f]));
    return columns.map((n) => byName.get(n)).filter((f): f is FieldConfig => !!f);
  }, [columns, config]);
  const filterFields: FieldConfig[] = useMemo(
    () => (config?.fields ?? []).filter((f) => f.filterable),
    [config],
  );

  // Persist filter+sort+columns per content type
  useEffect(() => {
    if (persistKey) {
      persistState(persistKey, {
        sorts,
        filters,
        columns,
        view,
        groupBy,
        dateField,
      });
    }
  }, [persistKey, sorts, filters, columns, view, groupBy, dateField]);

  // Load dynamic filter options (e.g. country/city dropdowns).
  useEffect(() => {
    let cancelled = false;
    const dynFields = filterFields.filter(
      (f) =>
        f.dynamicOptions &&
        (!f.dynamicOptions.searchByLabel || filters.some((filter) => filter.field === f.name)),
    );
    if (dynFields.length === 0) return;

    Promise.all(
      dynFields.map(async (f) => {
        let opts: SelectOption[] = [];
        try {
          opts = await fetchManagedOptions(f.dynamicOptions!);
        } catch (error) {
          console.error(`Failed to load options for ${f.name}:`, error);
        }
        return [f.name, opts] as const;
      }),
    ).then((entries) => {
      if (cancelled) return;
      setDynamicOptions((prev) => {
        const next = { ...prev };
        for (const [name, opts] of entries) next[name] = opts;
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [filterFields, optionsVersion, refreshKey, filters]);

  // Debounced search
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setDebouncedSearch(search);
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [search]);

  // Data loading
  const loadItems = useCallback(async () => {
    const request = ++loadVersion.current;
    setLoading(true);
    setCountLoading(false);
    setLoadError(null);
    try {
      if (source?.error) throw new Error(source.error);
      if (source && config) {
        const result = queryLocalRows(
          source.rows,
          config,
          debouncedSearch,
          filters,
          sorts,
          page,
          rowsPerPage,
        );
        setItems(result.rows.map((row) => toListItem(row, config)));
        setTotalCount(result.total);
      } else if (contentTypeId && config) {
        // eslint-disable-next-line react-hooks/immutability -- function declared below; effect/callback fires after render so the binding is initialized when called.
        await loadSingleType(config, request);
      } else {
        // eslint-disable-next-line react-hooks/immutability -- function declared below; effect/callback fires after render so the binding is initialized when called.
        await loadAllTypes();
      }
    } catch (err) {
      if (request !== loadVersion.current) return;
      console.error('Error loading content:', err);
      setLoadError(err instanceof Error ? err.message : 'Could not load records.');
    } finally {
      if (request === loadVersion.current) setLoading(false);
    }
    // mergedView belongs in these deps or the toggle renders and does nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- helpers below, deps control re-fetching
  }, [
    contentTypeId,
    config,
    view,
    refreshKey,
    source?.rows,
    source?.loading,
    source?.error,
    page,
    rowsPerPage,
    debouncedSearch,
    sorts,
    filters,
    archivedView,
    mergedView,
  ]);

  async function loadSingleType(ct: ContentTypeConfig, request: number) {
    const from = page * rowsPerPage;
    const to = from + rowsPerPage - 1;

    // 'title' is an alias for the type's real title column, and a virtual field
    // has no column to order by at all.
    const resolveSortField = (name: string) => {
      if (name === 'title') return ct.titleField;
      return ct.fields.find((f) => f.name === name)?.virtual ? 'updated_at' : name;
    };

    const pageCounts = (ct.listEmbedScopes ?? []).filter(
      (scope) => ct.listCountsAfterPagination || scope.venueCountForeignKey,
    );
    // Embedded aggregate counts can make PostgREST aggregate the entire city
    // list before applying its range. Load those counts for page IDs instead.
    const select = pageCounts.reduce(
      (columns, { embed }) =>
        columns.replace(`${embed}(count),`, '').replace(`,${embed}(count)`, ''),
      ct.listSelect ?? '*',
    );
    // Filters on a child table (organisations "with a venue in city X") need
    // their `!inner` embed in the select before any filter is applied.
    const embedded = resolveEmbeddedFilters(select, filters, ct.fields);
    const searchRpc = debouncedSearch ? ct.listSearchRpc : undefined;
    const buildQuery = (countOnly: boolean) => {
      let query = supabase
        .from(ct.tableName as 'events')
        .select(embedded.select, countOnly ? { count: 'exact', head: true } : {});
      if (searchRpc) {
        // PostgREST's ILIKE filter treats * as an alias for %. Keep that behavior.
        const pattern = '%' + debouncedSearch.replaceAll('*', '%') + '%';
        const request = untypedSupabase
          .rpc(
            searchRpc,
            { p_pattern: pattern },
            countOnly ? { head: true, count: 'exact' } : { get: true },
          )
          .select(embedded.select);
        // HEAD otherwise builds a page as well as the exact count.
        query = (countOnly ? request.limit(0) : request) as unknown as typeof query;
      }
      query = applyContentScope(query, ct);
      if (!countOnly) {
        query = query.range(from, to);
        query = applySorts(query as never, sorts, resolveSortField) as typeof query;
      }

      if (debouncedSearch && !searchRpc) {
        query = applyContentSearch(query as never, ct, debouncedSearch) as typeof query;
      }

      // Every filter goes through the shared translator. The previous inline
      // version had five type branches and silently skipped everything else, so
      // filtering on an autocomplete/url/textarea did nothing at all.
      query = applyFilters(query as never, embedded.filters, ct.fields) as typeof query;
      query = applyEmbeddedFilterScopes(query as never, embedded.scopes) as typeof query;
      // After the user's own filters, so an explicit filter on the archive column
      // still composes rather than being overwritten.
      query = applyArchivedView(
        query as never,
        ct.lifecycle?.archive,
        archivedView,
      ) as typeof query;
      // Orthogonal to the archive slice, so it composes rather than replaces:
      // a row can be archived AND merged away.
      query = applyMergedView(query as never, ct.merge, mergedView) as typeof query;
      // Scope count embeds (e.g. a city's `venues(count)`) to the embedded
      // type's default slice, so the number matches the list it links to.
      for (const { embed, type } of (ct.listEmbedScopes ?? []).filter(
        (scope) => !pageCounts.includes(scope),
      )) {
        query = applyEmbeddedLiveScope(query as never, embed, type) as typeof query;
      }
      return query;
    };

    const countKey = JSON.stringify([
      ct.id,
      debouncedSearch,
      filters,
      archivedView,
      mergedView,
      refreshKey,
    ]);
    if (countCache.current?.key === countKey && Date.now() - countCache.current.at < 30_000) {
      setTotalCount(countCache.current.count);
    } else {
      setCountLoading(true);
      void Promise.resolve(buildQuery(true))
        .then(({ count, error }) => {
          if (request !== loadVersion.current) return;
          if (error) throw error;
          countCache.current = { key: countKey, count: count ?? 0, at: Date.now() };
          setTotalCount(count ?? 0);
        })
        .catch((error: unknown) => {
          if (request !== loadVersion.current) return;
          setLoadError(error instanceof Error ? error.message : 'Could not load record count.');
        })
        .finally(() => {
          if (request === loadVersion.current) setCountLoading(false);
        });
    }

    const { data, error } = await buildQuery(false);
    if (error) throw error;
    if (request !== loadVersion.current) return;

    const rows = (data ?? []) as unknown as Record<string, unknown>[];
    // Gallery cards never render relation columns. Avoid blocking the whole
    // page on one exact venue count request per village or city.
    if (view !== 'gallery' && rows.length && pageCounts.length) {
      const ids = rows.map((row) => row[ct.primaryKey]);
      const counts = await Promise.all(
        pageCounts.map(async ({ embed, type, venueCountForeignKey }) => {
          if (venueCountForeignKey) {
            const byId = await loadExactRelationCounts(
              ids,
              (id) => {
                let query = supabase
                  .from('venues')
                  .select('id', { count: 'exact', head: true })
                  .eq(venueCountForeignKey, id);
                query = applyArchivedView(
                  query as never,
                  type.lifecycle?.archive,
                  'live',
                ) as typeof query;
                return applyMergedView(query as never, type.merge, 'unmerged') as typeof query;
              },
              () => request === loadVersion.current,
            );
            return { embed, byId };
          }
          let countsQuery = supabase
            .from(ct.tableName as 'events')
            .select(`${ct.primaryKey},${embed}(count)`)
            .in(ct.primaryKey, ids);
          countsQuery = applyEmbeddedLiveScope(
            countsQuery as never,
            embed,
            type,
          ) as typeof countsQuery;
          const result = await countsQuery;
          if (result.error) throw result.error;
          const countRows = (result.data ?? []) as unknown as Record<string, unknown>[];
          return {
            embed,
            byId: new Map(countRows.map((row) => [row[ct.primaryKey], row[embed]])),
          };
        }),
      );
      for (const row of rows)
        for (const { embed, byId } of counts) row[embed] = byId.get(row[ct.primaryKey]);
    }
    const mapped = rows.map((row) => toListItem(row, ct));

    if (request !== loadVersion.current) return;
    setItems(mapped);
  }

  async function loadAllTypes() {
    const allItems: ListItem[] = [];
    const configs = getContentTypeIds()
      .map((id) => getContentType(id))
      .filter((ct): ct is ContentTypeConfig => !!ct && ct.admin?.includeInAllContent !== false);

    // Parallel, and no `count`: the counts were never read, and awaiting ~17
    // tables one by one summed their latencies (8.6 s field LCP, 2026-10-24).
    const perType = await Promise.all(
      configs.map(async (ct) => {
        let query = supabase
          .from(ct.tableName as 'events')
          .select('*')
          .order('updated_at', { ascending: false })
          .limit(100);

        if (debouncedSearch) {
          query = applyContentSearch(query as never, ct, debouncedSearch) as typeof query;
        }

        // Threaded rather than hardcoded to 'unmerged'. There is no toggle in
        // All-content mode today (index.tsx gates both on a chosen type), so the
        // value can only be the default here — but hardcoding it would create a
        // second source of truth that diverges the day a toggle is added.
        query = applyMergedView(query as never, ct.merge, mergedView) as typeof query;

        // This loop touches EVERY registry type, tags and pages included, and the
        // error is only logged rather than thrown so one bad type cannot blank
        // the whole screen. That makes `applyMergedView`'s "no capability, no
        // predicate" arm load-bearing: a predicate against a column the table
        // does not have answers 400, and this type would silently vanish.
        const { data, error } = await query;
        if (error) console.error(`All content: ${ct.id} failed`, error);

        // Keep the source row in the aggregate list too. Inline editors resolve
        // their current value and writable status field from `raw`; dropping it
        // here made a displayed fallback title open as an empty input and made
        // aggregate-row status cells falsely read-only.
        return (data || []).map((row: Record<string, unknown>) => toListItem(row, ct));
      }),
    );
    for (const mapped of perType) allItems.push(...mapped);

    allItems.sort((a, b) => {
      if (sortField === 'title') {
        const cmp = (a.title || '').localeCompare(b.title || '');
        return sortDir === 'asc' ? cmp : -cmp;
      }
      if (!a.updatedAt) return 1;
      if (!b.updatedAt) return -1;
      const cmp = new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
      return sortDir === 'asc' ? cmp : -cmp;
    });

    setTotalCount(allItems.length);
    const from = page * rowsPerPage;
    setItems(allItems.slice(from, from + rowsPerPage));
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
    loadItems();
  }, [loadItems]);

  useEffect(() => {
    const saved = () => {
      countCache.current = null;
      void loadItems();
    };
    window.addEventListener('cms:record-saved', saved);
    return () => window.removeEventListener('cms:record-saved', saved);
  }, [loadItems]);

  // Reset page on search/filter change
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
    setPage(0);
    setSelected(new Set());
    // archivedView belongs here too: switching to the archived slice while on
    // page 3 of the live list lands on a page that does not exist, which renders
    // as an empty table rather than as "there are no archived rows".
  }, [debouncedSearch, filters, archivedView, mergedView]);

  // There is deliberately NO "restore on content-type change" effect.
  //
  // There used to be one, and it corrupted state. React runs effects in
  // declaration order, so on a type switch the persist effect above ran first
  // in a commit where `persistKey` was already the INCOMING type but every
  // state value was still the outgoing one — writing venues' sort/filters/
  // columns into the events key, which the restore effect then read back. The
  // incoming type's saved state was destroyed on every switch. It also only
  // restored sort/filters/columns, so view/groupBy/dateField leaked across
  // types regardless.
  //
  // ContentListPanel now remounts on the type id (`key`), so `persistKey` is
  // constant for this hook's whole life and initial state comes from the
  // useState initializers. The bug has no path to exist rather than being
  // patched.

  // Clear selection on page change
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
    setSelected(new Set());
  }, [page]);

  /**
   * Plain click sorts by this field alone. Shift-click appends it, or flips it
   * if already present — the standard multi-sort idiom, and the only way to
   * build a precedence list without opening the Sort panel.
   */
  function handleSort(field: SortField, append = false) {
    setSorts((prev) => {
      const existing = prev.find((s2) => s2.field === field);
      const flipped: SortSpec = {
        field,
        dir: existing
          ? existing.dir === 'asc'
            ? 'desc'
            : 'asc'
          : field === 'title'
            ? 'asc'
            : 'desc',
      };
      if (!append) return [flipped];
      return existing ? prev.map((s2) => (s2.field === field ? flipped : s2)) : [...prev, flipped];
    });
    setPage(0);
  }

  // The live spec, assembled from the individual pieces of state. Saving a
  // view stores exactly this.
  const spec: ViewSpec = useMemo(
    () => ({ kind: view, columns, filters, sorts, groupBy, dateField, search }),
    [view, columns, filters, sorts, groupBy, dateField, search],
  );

  /** Replace every part of the view at once, e.g. when switching saved views. */
  const applySpec = useCallback(
    (next: ViewSpec) => {
      const safe = normalizeSpec(next, config ?? null);
      setView(operational ? 'table' : safe.kind);
      setColumns(safe.columns);
      setFilters(safe.filters);
      setSorts(safe.sorts.length ? safe.sorts : [{ field: initialSortField, dir: initialSortDir }]);
      setGroupBy(safe.groupBy);
      setDateField(safe.dateField);
      setSearch(safe.search);
      setDebouncedSearch(safe.search);
      setPage(0);
    },
    [config, initialSortField, initialSortDir, operational],
  );

  const allVisibleIds = useMemo(() => items.map((it) => `${it.contentType}-${it.id}`), [items]);
  const allSelected = items.length > 0 && allVisibleIds.every((id) => selected.has(id));
  const someSelected = allVisibleIds.some((id) => selected.has(id));

  function toggleSelectAll() {
    if (allSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(allVisibleIds));
    }
  }

  function toggleSelect(itemKey: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(itemKey)) {
        next.delete(itemKey);
      } else {
        next.add(itemKey);
      }
      return next;
    });
  }

  function clearFilters() {
    setFilters([]);
  }

  return {
    contentTypeId,
    config,
    onEdit,
    onCreate,
    items,
    totalCount,
    countLoading,
    loading: loading || Boolean(source?.loading),
    loadError,
    search,
    setSearch,
    debouncedSearch,
    page,
    setPage,
    rowsPerPage,
    setRowsPerPage,
    sorts,
    setSorts,
    sortField,
    sortDir,
    filters,
    setFilters,
    clearFilters,
    columns,
    setColumns,
    spec,
    applySpec,
    view,
    setView,
    groupBy,
    setGroupBy,
    dateField,
    setDateField,
    selected,
    setSelected,
    defaultArchivedView,
    archivedView,
    setArchivedView,
    mergedView,
    setMergedView,
    dynamicOptions,
    allListColumns,
    extraColumns,
    filterFields,
    loadItems: () => {
      countCache.current = null;
      return loadItems();
    },
    handleSort,
    allSelected,
    someSelected,
    toggleSelectAll,
    toggleSelect,
  };
}
