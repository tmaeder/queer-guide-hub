import { contentTypeRegistry, internalContentTypeRegistry } from '@/config/contentTypes';
import { TableImportDialog } from '@/components/cms/import/TableImportDialog';
import { writableFields } from '@/lib/tableImport/plan';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useMemo } from 'react';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  useTable,
  flexRender,
  type SortingState,
  type ColumnVisibilityState,
  type GroupingState,
} from '@tanstack/react-table';
import { adminTableFeatures } from './features';
import { AdminSelectionCheckbox as Checkbox } from '@/components/admin/primitives/AdminSelectionCheckbox';
import { MoreVertical } from '@/components/icons';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Table, TableHeader, TableBody, TableRow, TableCell } from '@/components/ui/table';
import { useAdminTableQuery } from '@/hooks/useAdminTableQuery';
import { useAdminTableState } from '@/hooks/useAdminTableState';
import { useFilterPresets } from '@/hooks/useFilterPresets';
import { useListKeyboard } from '@/hooks/useListKeyboard';
import { DataTableHeaderCell } from './DataTableHeader';
import { DataTableToolbar } from './DataTableToolbar';
import { DataTableFilters } from './DataTableFilters';
import { DataTablePagination } from './DataTablePagination';
import { DataTableBulkActions } from './DataTableBulkActions';
import { DataTableBackfillActions } from './DataTableBackfillActions';
import { DataTableEmptyState } from './DataTableEmptyState';
import type { AdminTableConfig, AdminColumnMeta } from './types';

interface AdminDataTableProps<TData extends { id: string }> {
  config: AdminTableConfig<TData>;
}

export function AdminDataTable<TData extends { id: string }>({
  config,
}: AdminDataTableProps<TData>) {
  // Phones: rows render as stacked cards (`.admin-table-cards` in index.css).
  const isMobile = useIsMobile();
  const {
    tableName,
    mutationTable,
    emptyNoun,
    select,
    columns,
    entityFilters = [],
    bulkEditFields,
    backfillJobs,
    rowActions,
    toolbarActions,
    defaultSort,
    defaultPageSize = 25,
    defaultFilters,
    enableSelection = false,
    enableSearch = true,
    searchColumns = [],
    baseFilters,
    onRowClick,
    rowClassName,
    onBulkEditSuccess,
    allowBulkDelete = true,
  } = config;

  // Build default column visibility from meta
  const defaultColumnVisibility = useMemo(() => {
    const vis: Record<string, boolean> = {};
    for (const col of columns) {
      const meta = (col as { meta?: AdminColumnMeta }).meta;
      if (meta && meta.defaultVisible === false) {
        const id =
          'accessorKey' in col
            ? String((col as { accessorKey: string }).accessorKey)
            : (col as { id?: string }).id;
        if (id) vis[id] = false;
      }
    }
    return vis;
  }, [columns]);

  const {
    presets,
    save: savePreset,
    remove: removePreset,
    get: getPreset,
    setDefault: setDefaultPreset,
    getDefault: getDefaultPreset,
  } = useFilterPresets(tableName);

  // Resolve the view to apply on first load: ?view=<id> wins, else the saved
  // default. Applied via initial table state (not an effect) so there's no
  // setState-in-effect / render-loop risk.
  const initialView = useMemo(() => {
    const viewId = new URLSearchParams(window.location.search).get('view');
    return (viewId ? getPreset(viewId) : getDefaultPreset()) ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resolve once at mount from localStorage + URL
  }, []);

  const {
    state,
    setSearch,
    setFilter,
    clearFilters,
    toggleSort,
    setPage,
    setPageSize,
    toggleRow,
    selectAll,
    clearSelection,
    toggleColumnVisibility,
    setGrouping,
    focusedId,
    setFocusedId,
  } = useAdminTableState({
    defaultSort: initialView?.sorting ?? defaultSort,
    defaultPageSize,
    defaultColumnVisibility,
    defaultFilters: initialView ? initialView.filters : defaultFilters,
  });

  const { data, totalCount, isLoading, isFetching, error, refetch } = useAdminTableQuery<TData>({
    tableName,
    select,
    searchColumns,
    baseFilters,
    state: {
      debouncedSearch: state.debouncedSearch,
      filters: state.filters,
      sorting: state.sorting,
      pagination: state.pagination,
    },
  });

  // Map state to TanStack Table format
  const sorting: SortingState = state.sorting
    ? [{ id: state.sorting.column, desc: state.sorting.direction === 'desc' }]
    : [];

  const columnVisibility: ColumnVisibilityState = state.columnVisibility;
  const grouping: GroupingState = state.grouping;

  const table = useTable({
    // v9 requires features to be registered explicitly; the row models that
    // were `getSortedRowModel()` / `getGroupedRowModel()` / `getExpandedRowModel()`
    // options in v8 are now slots inside `adminTableFeatures`, and the core row
    // model is implicit.
    //
    // `manualPagination: true` is gone rather than ported: it only ever told v8
    // "don't slice rows client-side", and v9 cannot slice them because
    // `rowPaginationFeature` / `paginatedRowModel` are deliberately not
    // registered. Paging stays what it already was — server-side via
    // `useAdminTableQuery`, rendered by `DataTablePagination`, which reads
    // `state.pagination` and never touches this table instance.
    features: adminTableFeatures,
    data,
    columns,
    state: { sorting, columnVisibility, grouping },
    manualSorting: true,
    enableMultiSort: false,
  });

  // Column info for visibility toggle
  const columnInfos = table.getAllLeafColumns().map((col) => {
    const meta = col.columnDef.meta as AdminColumnMeta | undefined;
    return {
      id: col.id,
      label: typeof col.columnDef.header === 'string' ? col.columnDef.header : col.id,
      visible: col.getIsVisible(),
      hideable: meta?.hideable !== false,
    };
  });

  // Groupable columns from meta (plain value like columnInfos above)
  const groupableColumns = table
    .getAllLeafColumns()
    .filter((col) => (col.columnDef.meta as AdminColumnMeta | undefined)?.groupable)
    .map((col) => ({
      id: col.id,
      label: typeof col.columnDef.header === 'string' ? col.columnDef.header : col.id,
    }));

  // Active filter count
  const activeFilterCount =
    Object.values(state.filters).filter(
      (v) => v !== undefined && v !== null && v !== '' && v !== 'all',
    ).length + (state.debouncedSearch ? 1 : 0);

  const handleApplyPreset = (id: string) => {
    const preset = getPreset(id);
    if (!preset) return;
    // Apply filters via individual setFilter calls
    clearFilters();
    for (const [key, value] of Object.entries(preset.filters)) {
      setFilter(key, value);
    }
    if (preset.search) setSearch(preset.search);
    if (preset.sorting) toggleSort(preset.sorting.column);
    // Reflect the active view in the URL so it's shareable and sticky on reload.
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('view', id);
      window.history.replaceState(null, '', url.toString());
    } catch {
      // ignore — URL sync is best-effort
    }
  };

  const handleSavePreset = (name: string) => {
    savePreset(name, state);
  };

  const allRowIds = data.map((row) => row.id);
  const allSelected = allRowIds.length > 0 && allRowIds.every((id) => state.selectedIds.has(id));
  const someSelected = allRowIds.some((id) => state.selectedIds.has(id)) && !allSelected;

  // Keyboard navigation: J/K (or arrows) move a row cursor, Enter opens the
  // focused row, Space toggles its selection. Typing in inputs is ignored.
  const keyboardActions = useMemo(
    () => ({
      Enter: () => {
        const row = data.find((d) => d.id === focusedId);
        if (row && onRowClick) onRowClick(row);
      },
      ' ': () => {
        if (focusedId) toggleRow(focusedId);
      },
    }),
    [data, focusedId, onRowClick, toggleRow],
  );
  useListKeyboard({
    items: data,
    activeId: focusedId,
    onNavigate: setFocusedId,
    actions: keyboardActions,
    enabled: !isLoading && data.length > 0,
  });

  const importConfig =
    config.importContentType === false
      ? null
      : (config.importContentType ??
        Object.values({ ...contentTypeRegistry, ...internalContentTypeRegistry }).find(
          (type) => type.tableName === (mutationTable ?? tableName),
        ));

  const handleRefetch = () => {
    refetch();
    onBulkEditSuccess?.();
  };
  return (
    <div className="rounded-container overflow-hidden bg-card shadow-soft">
      <DataTableToolbar
        search={state.search}
        onSearchChange={setSearch}
        enableSearch={enableSearch}
        columns={columnInfos}
        onToggleColumn={toggleColumnVisibility}
        activeFilterCount={activeFilterCount}
        onClearFilters={clearFilters}
        totalCount={totalCount}
        isFetching={isFetching}
        toolbarActions={
          <>
            {toolbarActions}
            {importConfig && writableFields(importConfig).length > 0 && (
              <TableImportDialog config={importConfig} onComplete={handleRefetch} />
            )}
          </>
        }
        presets={presets}
        onSavePreset={handleSavePreset}
        onApplyPreset={handleApplyPreset}
        onDeletePreset={removePreset}
        onSetDefaultPreset={setDefaultPreset}
        defaultPresetId={getDefaultPreset()?.id}
        groupableColumns={groupableColumns}
        grouping={state.grouping}
        onGroupingChange={setGrouping}
      >
        {entityFilters.length > 0 && (
          <DataTableFilters filters={entityFilters} values={state.filters} onChange={setFilter} />
        )}
      </DataTableToolbar>

      {/* Bulk Actions Bar */}
      {enableSelection && (
        <DataTableBulkActions
          selectedCount={state.selectedIds.size}
          selectedIds={state.selectedIds}
          tableName={mutationTable ?? tableName}
          onClearSelection={clearSelection}
          onSuccess={handleRefetch}
          bulkEditFields={bulkEditFields}
          allowDelete={allowBulkDelete}
          extraActions={
            backfillJobs && backfillJobs.length > 0 ? (
              <DataTableBackfillActions
                jobs={backfillJobs}
                selectedIds={state.selectedIds}
                onDone={handleRefetch}
              />
            ) : undefined
          }
        />
      )}

      {error && data.length > 0 && (
        <Alert variant="destructive" className="mx-4 w-auto">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-4">
            <span>Could not refresh this list. Previously loaded records are still shown.</span>
            <Button variant="outline" size="sm" loading={isFetching} onClick={() => void refetch()}>
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {/* Table */}
      {isLoading || data.length === 0 ? (
        <DataTableEmptyState
          isLoading={isLoading}
          hasFilters={activeFilterCount > 0}
          columnCount={columns.length}
          selection={enableSelection}
          error={error}
          onRetry={() => void refetch()}
          isRetrying={isFetching}
          onResetFilters={clearFilters}
          noun={emptyNoun ?? tableName.replace(/_/g, ' ')}
        />
      ) : (
        <Table
          variant="admin"
          aria-label={emptyNoun ?? tableName.replace(/_/g, ' ')}
          className={isMobile ? 'admin-table-cards' : undefined}
        >
          <TableHeader>
            <TableRow>
              {enableSelection && (
                <th style={{ width: 60, padding: '0 8px' }}>
                  <Checkbox
                    aria-label="Select all rows"
                    checked={someSelected ? 'indeterminate' : allSelected}
                    onCheckedChange={() => {
                      if (allSelected) clearSelection();
                      else selectAll(allRowIds);
                    }}
                  />
                </th>
              )}
              {table.getHeaderGroups()[0]?.headers.map((header) => (
                <DataTableHeaderCell
                  key={header.id}
                  header={header}
                  onSort={toggleSort}
                  sort={
                    state.sorting?.column === header.column.id ? state.sorting.direction : false
                  }
                />
              ))}
              {rowActions && rowActions.length > 0 && (
                <th style={{ width: 48, padding: '0 8px' }} />
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((row) => {
              const isSelected = state.selectedIds.has(row.original.id);
              const isFocused = focusedId === row.original.id;
              const customRowClass = rowClassName?.(row.original);
              return (
                <TableRow
                  key={row.id}
                  className={`content-enter transition-colors duration-fast ${isSelected ? 'bg-muted' : ''} ${isFocused ? 'ring-1 ring-inset ring-foreground/40' : ''} ${customRowClass ?? ''}`}
                  style={{
                    cursor: onRowClick ? 'pointer' : undefined,
                  }}
                  onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                >
                  {enableSelection && (
                    <TableCell
                      data-slot="select"
                      style={{ width: 60, padding: '0 8px' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Checkbox
                        aria-label="Select row"
                        checked={isSelected}
                        onCheckedChange={() => toggleRow(row.original.id)}
                      />
                    </TableCell>
                  )}
                  {row.getVisibleCells().map((cell, index) => (
                    <TableCell
                      key={cell.id}
                      data-primary={index === 0 || undefined}
                      data-label={
                        typeof cell.column.columnDef.header === 'string'
                          ? cell.column.columnDef.header
                          : undefined
                      }
                      className="tabular-nums"
                      style={{
                        textAlign:
                          typeof cell.getValue() === 'number' ||
                          /(?:_count|_score)$/.test(cell.column.id)
                            ? 'right'
                            : 'left',
                      }}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                  {rowActions && rowActions.length > 0 && (
                    <TableCell
                      data-slot="actions"
                      style={{ width: 48, padding: '0 8px' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Row actions"
                            style={{ height: 28, width: 28 }}
                          >
                            <MoreVertical size={14} />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" side="bottom" avoidCollisions>
                          {rowActions
                            .filter((action) => !action.visible || action.visible(row.original))
                            .map((action) => (
                              <DropdownMenuItem
                                key={action.key}
                                onClick={() => action.onClick(row.original)}
                                className={
                                  action.variant === 'destructive'
                                    ? 'border-l border-l-foreground font-medium'
                                    : undefined
                                }
                              >
                                {action.icon && (
                                  <action.icon style={{ height: 14, width: 14 }} className="mr-2" />
                                )}
                                {action.label}
                              </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <DataTablePagination
        page={state.pagination.page}
        pageSize={state.pagination.pageSize}
        totalCount={totalCount}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        selectedCount={state.selectedIds.size}
      />
    </div>
  );
}
