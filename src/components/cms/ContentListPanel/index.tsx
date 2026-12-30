import { ContentTypeSelect } from './ContentTypeSelect';
/**
 * ContentListPanel — Paginated list view for a single content type.
 * Server-side pagination, debounced search, column sorting, bulk selection,
 * relative dates, status indicators, and polished empty states.
 */

import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Plus, Search, RefreshCw, X, Waypoints } from '@/components/icons';
import { contentTypeRegistry } from '@/config/contentTypes';
import { AdminToolsPopover } from '@/components/admin/primitives/AdminToolsPopover';
import { ContentEntityTabs } from '@/components/admin/ContentEntityTabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

import { tintOf } from './types';
import { ContentListTable } from './ContentListTable';
import { StatusLegend } from './StatusLegend';
import { ArchivedViewToggle } from './ArchivedViewToggle';
import { MergedViewToggle } from './MergedViewToggle';
import { ContentListGallery } from './ContentListGallery';
import { ContentListBoard } from './ContentListBoard';
import { ContentListTimeline } from './ContentListTimeline';
import { ContentListCalendar } from './ContentListCalendar';
import { FilterBuilder } from './filters/FilterBuilder';
import { SortBuilder } from './filters/SortBuilder';
import { ViewSettings } from './filters/ViewSettings';
import { ViewBar } from './filters/ViewBar';
import { ListPagination } from './ListPagination';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { useContentViews, type SavedView } from '@/hooks/useContentViews';
import { useGroupedRows } from '@/hooks/useGroupedRows';
import { normalizeSpec, specEquals } from './viewSpec';
import { toListItem } from './types';
import { useContentListController } from './useContentListController';
import { ExportExcelButton } from '@/components/admin/ExportExcelButton';
import { exportToExcel, generateFilename } from '@/utils/excelExport';
import { exportContentType } from './exportContentList';
import { exportOpenItems, supportsOpenItems } from '@/lib/tableImport/openItems';
import { TableImportDialog } from '@/components/cms/import/TableImportDialog';
import { writableFields } from '@/lib/tableImport/plan';
import { OPERATOR_LABELS } from './filterOps';
import { FILTER_LABEL_SUFFIX } from '@/lib/cmsFilterHref';
import type { Filter } from './viewSpec';
import type { WorkspaceListOptions } from './workspaceTypes';
import type { FieldConfig } from '@/types/cms';

const BulkActionsBar = lazy(() =>
  import('../BulkActionsBar').then((m) => ({ default: m.BulkActionsBar })),
);

interface ContentListPanelProps extends WorkspaceListOptions {
  /**
   * Suppress this panel's own archetype header.
   *
   * Set by a page that embeds the panel AND owns the page title — otherwise
   * the route renders TWO h1s, which is both an a11y defect (a screen reader
   * announces two page titles) and the exact invariant
   * e2e/admin-route-baseline.spec.ts asserts. Introduced after adopting the
   * header here silently gave /admin/content/milestones a second one.
   */
  hideHeader?: boolean;

  contentTypeId?: string;
  onEdit?: (contentType: string, itemId: string) => void;
  onCreate?: (contentType: string) => void;
}

function filterValueLabel(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  if (Array.isArray(value)) return value.map(String).join(', ');
  if (typeof value === 'object') {
    return Object.values(value as Record<string, unknown>)
      .filter((part) => part !== undefined && part !== null && part !== '')
      .map(String)
      .join(' – ');
  }
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  return String(value);
}

/** Query params that are not field filters. */
const RESERVED_PARAMS = new Set(['view', 'edit', 'tab', 'location', 'section', 'editorTab']);

function activeFilterLabel(filter: Filter, fields: FieldConfig[]): string {
  const field = fields.find((candidate) => candidate.name === filter.field);
  const value = filter.label || filterValueLabel(filter.value);
  return [field?.label ?? filter.field, OPERATOR_LABELS[filter.op], value]
    .filter(Boolean)
    .join(' ');
}

/**
 * Remounts the body whenever the content type changes.
 *
 * This route element is shared by `content` and `content/:type` (routes.tsx),
 * and it reads `useParams` itself, so React Router never remounts it on a type
 * switch. That shared lifetime is what let one commit exist with the new type's
 * persist key and the old type's state — see the note in
 * useContentListController. Keying here is the fix, and it costs three lines.
 */
export function ContentListPanel(props: ContentListPanelProps) {
  const { type } = useParams();
  const typeId = props.configOverride?.id ?? props.contentTypeId ?? type;
  return <ContentListPanelBody key={typeId ?? '__all__'} {...props} contentTypeId={typeId} />;
}

function ContentListPanelBody(props: ContentListPanelProps) {
  const c = useContentListController(props);
  const { type } = useParams();
  const v = useContentViews(props.configOverride?.id ?? props.contentTypeId);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  const taxonomy = props.contentTypeId === 'taxonomy_terms' ? searchParams.get('taxonomy') : null;
  const changeFilters = (next: Filter[]) => {
    c.setFilters(next);
    if (taxonomy && !next.some(f => f.field === 'taxonomy' && f.op === 'in' &&
      Array.isArray(f.value) && f.value.length === 1 && f.value[0] === taxonomy)) {
      setSearchParams(params => {
        params.delete('taxonomy');
        return params;
      }, { replace: true });
    }
  };

  const activeView = v.views.find((x) => x.id === activeViewId) ?? null;
  // Dirty means "the live spec differs from what this view last saved". With no
  // view selected there is nothing to be dirty against.
  const dirty =
    !!activeView && !specEquals(normalizeSpec(activeView.spec, c.config ?? null), c.spec);

  // True per-group totals; only meaningful once a group column is chosen.
  const grouped = useGroupedRows({
    config: c.config ?? null,
    groupBy: c.groupBy,
    filters: c.filters,
    search: c.debouncedSearch,
    archivedView: c.archivedView,
    mergedView: c.mergedView,
    enabled: !props.operational && c.view === 'board',
  });

  const selectView = (view: SavedView) => {
    setActiveViewId(view.id);
    c.applySpec(normalizeSpec(view.spec, c.config ?? null));
    // `replace` so Back does not step through every view switch. Only the view
    // ID is encoded — a 15-filter spec would make an unshareable URL, and the
    // id IS the shareable handle.
    setSearchParams(
      (p) => {
        if (taxonomy) p.delete('taxonomy');
        p.set('view', view.id);
        return p;
      },
      { replace: true },
    );
  };

  // Resolve the initial view ONCE per type, after the saved list arrives:
  // ?view=<id> if it names a view that exists, else the default, else nothing.
  // A stale or foreign id falls through silently rather than erroring.
  const resolvedRef = useRef<string | null>(null);
  useEffect(() => {
    const scope = props.configOverride?.id ?? props.contentTypeId ?? '';
    const resolution = JSON.stringify([scope, taxonomy]);
    if (v.loading || resolvedRef.current === resolution) return;
    const initial = resolvedRef.current === null;
    resolvedRef.current = resolution;
    if (!initial && !taxonomy) {
      c.setFilters(current => current.filter(f => f.id !== 'url-taxonomy'));
      return;
    }
    const wanted = searchParams.get('view');
    const target = v.views.find((x) => x.id === wanted) ?? v.views.find((x) => x.isDefault);
    // A ?view= naming a deleted or foreign view simply falls through to the
    // default. The param is left alone rather than stripped: rewriting the URL
    // from an effect is another state write for a purely cosmetic gain.
    // The initial view can only be resolved once the saved list arrives from
    // the server, and the ref above makes this strictly one-shot per type.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (target && !taxonomy) selectView(target);
    // Deep link: any query param naming a field of this type becomes an `eq`
    // filter (e.g. `?city_id=<uuid>` from the Cities list's venue count — see
    // `cmsFilteredListPath`). Applied AFTER the view so a default view cannot
    // overwrite it, and REPLACING the filters restored from sessionStorage:
    // the link's intent is "exactly these rows". `normalizeSpec` drops unknown
    // fields and disallowed operators, so a stray param is ignored rather than
    // queried. The params are stripped so refresh/back does not re-apply them.
    if (c.config) {
      const urlFilters: Filter[] = [];
      const consumed: string[] = [];
      searchParams.forEach((value, key) => {
        if (RESERVED_PARAMS.has(key) || key.endsWith(FILTER_LABEL_SUFFIX) || !value) return;
        const field = c.config?.fields.find((f) => f.name === key);
        // Only a param that names a field of this type is a filter. Anything
        // else belongs to the page hosting the list (`?partner=` on the
        // Partners tab opens a record) and must be left in the URL — it used
        // to be consumed here and silently discarded.
        if (!field) return;
        const label = searchParams.get(`${key}${FILTER_LABEL_SUFFIX}`) || undefined;
        urlFilters.push({
          id: `url-${key}`,
          field: key,
          op: field?.type === 'multiselect' ? 'has_all' : field?.type === 'select' ? 'in' : 'eq',
          value: field?.type === 'multiselect' || field?.type === 'select' ? [value] : value,
          label,
        });
        if (taxonomy && key === 'taxonomy') return;
        consumed.push(key, `${key}${FILTER_LABEL_SUFFIX}`);
      });
      const valid = normalizeSpec({ filters: urlFilters }, c.config).filters;
      if (valid.length) c.setFilters(valid);
      if (consumed.length) {
        setSearchParams(
          (p) => {
            consumed.forEach((k) => p.delete(k));
            return p;
          },
          { replace: true },
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.loading, v.views, props.contentTypeId, taxonomy]);

  // Deep link: `?edit=<id>` opens the record editor for this type on mount and
  // strips the param, so refresh/back does not reopen it.
  //
  // This used to live in PersonalitiesAdmin, for personalities only, which is
  // why `cmsEditPath` can now be honest for every registry type: there is no
  // `/admin/content/:type/:id` route — the editor is a modal owned by
  // AdminShell — so a URL that opens a record has to be a query param here.
  //
  // Guarded on a resolved type: on the "All content" list there is no type to
  // open the editor against, and a bare id would be meaningless.
  const editHandledRef = useRef<string | null>(null);
  const editTypeId = props.configOverride?.id ?? props.contentTypeId ?? type;
  useEffect(() => {
    const locationId = searchParams.get('location');
    const id = locationId ?? searchParams.get('edit');
    if (!id || !editTypeId) {
      editHandledRef.current = null;
      return;
    }
    const key = `${editTypeId}:${id}`;
    if (editHandledRef.current === key) return;
    editHandledRef.current = key;
    c.onEdit(locationId ? 'venues' : editTypeId, id);
    setSearchParams(
      (p) => {
        p.delete('edit');
        p.delete('location');
        return p;
      },
      { replace: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot on mount; c.onEdit is stable per type
  }, [editTypeId, searchParams, setSearchParams]);

  const typeColor = c.config?.color || 'hsl(var(--muted-foreground))';
  const Icon = c.config?.icon;
  // The controller can return undefined (no type selected); the views model
  // "no config" as null, so normalize once here rather than at each call site.
  const config = c.config ?? null;

  const exportActions =
    config &&
    (['Excel', 'CSV'] as const).map((format) => (
      <ExportExcelButton
        key={format}
        format={format}
        onExport={() => exportContentType(config, c.allListColumns, format)}
      />
    ));

  // The standard header's tools menu (refresh, type actions, exports). A page
  // that hides the header to own its title without using the workspace header
  // (Milestones) still renders this menu, or it would lose its exports.
  const importConfig =
    config &&
    (Object.values(contentTypeRegistry).find((type) => type.tableName === config.tableName) ??
      config);
  const importButton =
    !config?.editorContentType && importConfig && writableFields(importConfig).length > 0 ? (
      <TableImportDialog
        config={importConfig}
        onComplete={() => {
          void c.loadItems();
          props.source?.refresh();
        }}
      />
    ) : null;

  const contentTools = (
    <AdminToolsPopover label="Content tools">
      <Button
        // A Tooltip is NOT an accessible name: its content lives in
        // a portal and is never referenced by the trigger, so an
        // icon-only button reads as unlabelled (axe button-name).
        aria-label="Refresh"
        variant="ghost"
        size="sm"
        className="min-h-10 justify-start gap-2"
        onClick={() => c.loadItems()}
      >
        <RefreshCw size={16} aria-hidden="true" /> Refresh records
      </Button>

      {importButton}
      {c.config?.toolbarActions?.()}
      {config && supportsOpenItems(config) && (
        <ExportExcelButton
          label="Export open items (Excel)"
          onExport={() => exportOpenItems(config)}
        />
      )}
      {exportActions}
    </AdminToolsPopover>
  );

  const viewBar = c.contentTypeId ? (
    <ViewBar
      compact={v.views.length === 0}
      views={v.views}
      activeId={activeViewId}
      dirty={dirty}
      onSelect={selectView}
      onCreate={async (name) => {
        const created = await v.createView(name, c.spec);
        if (created) setActiveViewId(created.id);
      }}
      onRename={(id, name) => void v.updateView(id, { name })}
      onDelete={async (id) => {
        await v.deleteView(id);
        if (id === activeViewId) setActiveViewId(null);
      }}
      onSetDefault={(id) => void v.setDefaultView(id)}
      onSave={() => activeViewId && void v.updateView(activeViewId, { spec: c.spec })}
      onReset={() => activeView && c.applySpec(normalizeSpec(activeView.spec, c.config ?? null))}
    />
  ) : null;

  return (
    <div>
      {/* Archetype A — the fixed header grammar. This route family is 24 of the
        40 admin routes, so it is the one the eight-frame claim actually rests
        on.

        The title was an <h5 className="text-xl font-bold">: the wrong heading
        LEVEL (a page has one h1, and a screen-reader user navigating by
        heading found nothing at the top of the busiest console in the product)
        and an arbitrary size off the semantic scale.

        Only the HEADER is adopted here, not AdminIndexFrame's body contract.
        The body already carries five view modes, a bulk bar and two paginators
        wired through useContentList; restructuring that in the same change as
        the header would put a behavioural rewrite inside a layout diff. The
        count rides with the title. */}
      {props.workspace && config && (
        <div className="mb-4 flex flex-col items-stretch justify-between gap-4 sm:flex-row sm:items-center">
          <p className="text-sm text-muted-foreground tabular-nums">
            {c.loading
              ? 'Loading records…'
              : c.countLoading
                ? 'Counting records…'
                : c.loadError
                  ? 'Record count unavailable'
                  : `${c.totalCount.toLocaleString()} ${(c.totalCount === 1 ? config.label.singular : config.label.plural).toLowerCase()}`}
          </p>
          <div className="flex items-center justify-end gap-2">
            <AdminToolsPopover label="List tools">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  props.source?.refresh();
                  void c.loadItems();
                }}
              >
                Refresh records
              </Button>
              {config.admin?.duplicatesRoute && (
                <Button variant="ghost" size="sm" asChild>
                  <Link to={config.admin.duplicatesRoute}>Review duplicates</Link>
                </Button>
              )}
              {props.hideHeader && exportActions}
              {props.tools}
              {importButton}
              {config.toolbarActions?.()}
            </AdminToolsPopover>
            {config.canCreate !== false && (
              <Button size="sm" onClick={() => c.onCreate(config.id)}>
                <Plus size={16} className="mr-1.5" />
                Add {config.label.singular}
              </Button>
            )}
          </div>
        </div>
      )}
      {c.loadError && (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between gap-4 bg-muted p-4 rounded-element"
        >
          <p>Could not load records. {c.loadError}</p>
          <Button
            variant="outline"
            onClick={() => {
              props.source?.refresh();
              void c.loadItems();
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {props.hideHeader && !props.workspace && (
        <div className="mb-4 flex justify-end gap-2">
          {contentTools}
          {c.config && c.config.canCreate !== false && (
            <Button size="sm" onClick={() => c.onCreate(c.config!.id)}>
              <Plus size={16} className="mr-1" />
              New {c.config.label.singular}
            </Button>
          )}
        </div>
      )}
      {!props.hideHeader && (
        <AdminArchetypeHeader
          title={
            <span className="flex items-center gap-4">
              {Icon && (
                <span
                  className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0"
                  style={{ backgroundColor: tintOf(typeColor) }}
                >
                  <Icon size={16} style={{ color: typeColor }} />
                </span>
              )}
              {c.config ? c.config.label.plural : 'All Content'}
              {/* The record count sits with the title, not in a countLine slot:
              AdminArchetypeHeader has no such slot (that is AdminIndexFrame's,
              and adopting the full body contract here would mean restructuring
              five view modes in a layout diff). */}
              {!c.loading && !c.countLoading && !c.loadError && (
                <Badge
                  variant="secondary"
                  className="h-[22px] text-xs font-semibold"
                  style={{ backgroundColor: tintOf(typeColor), color: typeColor }}
                >
                  {c.totalCount.toLocaleString()}
                  {!c.config && ' loaded · up to 100 per type'}
                </Badge>
              )}
            </span>
          }
          actions={
            <>
              {c.config?.id === 'cultural_nodes' && (
                <>
                  <Button asChild variant="outline" size="sm">
                    <Link to="/admin/content/cultural_edges">Relationships</Link>
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <Link to="/admin/content/cultural_assignments">Assignments</Link>
                  </Button>
                </>
              )}
              {contentTools}
              {c.config && c.config.canCreate !== false && (
                <Button size="sm" onClick={() => c.onCreate(c.config!.id)}>
                  <Plus size={16} className="mr-1" />
                  New {c.config.label.singular}
                </Button>
              )}
            </>
          }
        />
      )}

      {!props.hideHeader && <ContentTypeSelect contentTypeId={type ?? props.contentTypeId} />}
      {!props.hideHeader && (
        <Link
          to="/admin/content-map"
          className="mb-4 inline-flex items-center gap-2 text-sm underline"
        >
          <Waypoints size={16} aria-hidden />
          Content map
        </Link>
      )}
      {!props.workspace && <ContentEntityTabs type={type ?? props.contentTypeId} />}

      {((config?.lifecycle?.archive &&
        c.archivedView &&
        c.archivedView !== c.defaultArchivedView) ||
        (config?.merge && c.mergedView && c.mergedView !== 'unmerged')) && (
        <p role="status" className="mb-2 text-xs text-muted-foreground">
          Showing{' '}
          {c.archivedView === 'archived'
            ? (config?.lifecycle?.archive?.label?.toLowerCase() ?? 'archived')
            : c.archivedView === 'all'
              ? 'live and archived'
              : 'live'}{' '}
          records
          {config?.merge && c.mergedView === 'merged'
            ? ' · merged only'
            : config?.merge && c.mergedView === 'all'
              ? ' · including merged'
              : ''}
          . Change record visibility in view settings.
        </p>
      )}

      <section
        aria-label="Content workspace controls"
        className="mb-4 border-y border-border-hairline py-2"
      >
        {v.views.length > 0 && viewBar}

        {/* Only the table draws the marks; gallery, board and date views do not. */}
        {(props.operational || !c.view || c.view === 'table') && <StatusLegend />}

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 basis-full flex-1 lg:basis-64">
            <Search
              size={16}
              aria-hidden="true"
              className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              placeholder={
                c.config
                  ? `Search ${c.config.label.plural.toLowerCase()}...`
                  : 'Search all content...'
              }
              aria-label={
                c.config ? `Search ${c.config.label.plural.toLowerCase()}` : 'Search all content'
              }
              value={c.search}
              onChange={(e) => c.setSearch(e.target.value)}
              className="h-11 bg-background pl-10 pr-10 shadow-none"
            />
            {c.search && (
              <Button
                aria-label="Clear search"
                variant="ghost"
                size="sm"
                className="absolute right-2 top-1/2 h-8 w-8 -translate-y-1/2 p-0"
                onClick={() => c.setSearch('')}
              >
                <X size={14} />
              </Button>
            )}
          </div>

          {c.contentTypeId && config && (
            <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
              <FilterBuilder
                fields={config.fields}
                filters={c.filters}
                optionsFor={(f) => c.dynamicOptions[f.name] ?? f.options ?? []}
                onChange={changeFilters}
              />

              <SortBuilder
                fields={config.fields}
                sorts={c.sorts}
                defaultSortField={config.defaultSort?.field}
                onChange={c.setSorts}
              />

              {v.views.length === 0 && viewBar}

              <ViewSettings
                tableOnly={props.operational}
                config={config}
                view={c.view}
                columns={c.columns}
                groupBy={c.groupBy}
                dateField={c.dateField}
                onViewChange={c.setView}
                onColumnsChange={c.setColumns}
                onGroupByChange={c.setGroupBy}
                onDateFieldChange={c.setDateField}
                lifecycleControls={
                  <div className="flex flex-wrap gap-2">
                    <ArchivedViewToggle
                      lifecycle={config.lifecycle}
                      value={c.archivedView}
                      onChange={c.setArchivedView}
                    />

                    <MergedViewToggle
                      merge={config.merge}
                      value={c.mergedView}
                      onChange={c.setMergedView}
                    />
                  </div>
                }
              />
            </div>
          )}

          {c.selected.size > 0 && (
            <p
              role="status"
              className="whitespace-nowrap rounded-badge bg-foreground px-2 py-1 text-xs font-bold tabular-nums text-background"
            >
              {c.selected.size} selected
            </p>
          )}
        </div>

        {c.contentTypeId && config && c.filters.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border-hairline pt-2">
            <span className="px-2 text-2xs font-bold uppercase tracking-wide text-muted-foreground">
              Applied
            </span>
            {c.filters.map((filter) => (
              <Button
                key={filter.id}
                variant="soft"
                size="sm"
                className="h-8 max-w-full justify-start px-2 font-medium"
                aria-label={`Remove filter: ${activeFilterLabel(filter, config.fields)}`}
                onClick={() =>
                  changeFilters(c.filters.filter((candidate) => candidate.id !== filter.id))
                }
              >
                <span className="truncate">{activeFilterLabel(filter, config.fields)}</span>
                <X size={14} aria-hidden="true" />
              </Button>
            ))}
            {c.filters.length > 1 && (
              <Button variant="ghost" size="sm" className="h-8" onClick={() => changeFilters([])}>
                Clear all
              </Button>
            )}
          </div>
        )}
      </section>

      {!props.operational && c.view === 'gallery' ? (
        <ContentListGallery
          items={c.items}
          loading={c.loading}
          config={config}
          selected={c.selected}
          toggleSelect={c.toggleSelect}
          onEdit={c.onEdit}
        />
      ) : !props.operational && c.view === 'timeline' ? (
        <ContentListTimeline
          items={c.items}
          loading={c.loading}
          dateField={c.dateField}
          onEdit={c.onEdit}
        />
      ) : !props.operational && c.view === 'calendar' ? (
        <ContentListCalendar
          items={c.items}
          loading={c.loading}
          dateField={c.dateField}
          onEdit={c.onEdit}
        />
      ) : !props.operational && c.view === 'board' ? (
        <ContentListBoard
          items={c.items}
          loading={c.loading || grouped.loading}
          config={config}
          groupBy={c.groupBy}
          serverGroups={
            config && grouped.groups
              ? grouped.groups.map((g) => ({
                  key: g.key,
                  label: g.label,
                  count: g.count,
                  items: g.rows.map((row) => toListItem(row, config)),
                }))
              : null
          }
          onEdit={c.onEdit}
        />
      ) : (
        <ContentListTable
          contentTypeId={c.contentTypeId}
          config={config}
          items={c.items}
          loading={c.loading}
          totalCount={c.countLoading || c.loadError ? 0 : c.totalCount}
          page={c.page}
          rowsPerPage={c.rowsPerPage}
          setPage={c.setPage}
          setRowsPerPage={c.setRowsPerPage}
          sortField={c.sortField}
          sortDir={c.sortDir}
          handleSort={c.handleSort}
          sorts={c.sorts}
          extraColumns={c.extraColumns}
          selected={c.selected}
          allSelected={c.allSelected}
          someSelected={c.someSelected}
          toggleSelect={c.toggleSelect}
          toggleSelectAll={c.toggleSelectAll}
          debouncedSearch={c.debouncedSearch}
          onClearSearch={() => c.setSearch('')}
          onEdit={c.onEdit}
          onCreate={c.onCreate}
          onRefresh={c.loadItems}
          workspace={props.workspace}
          operational={props.operational}
          onEditRow={props.onEditRow}
          rowActions={props.rowActions}
        />
      )}

      {props.operational && c.selected.size > 0 && config && (
        <div className="mt-4 flex items-center justify-between gap-4 rounded-element bg-muted p-4">
          <p className="text-sm tabular-nums">{c.selected.size} selected</p>
          {props.selectionTools?.(
            c.items
              .filter((item) => c.selected.has(`${item.contentType}-${item.id}`))
              .map((item) => item.raw ?? {}),
            () => void c.loadItems(),
          )}
          <ExportExcelButton
            label="Export selected (Excel)"
            onExport={() =>
              exportToExcel(
                c.items
                  .filter((item) => c.selected.has(`${item.contentType}-${item.id}`))
                  .map((item) => item.raw ?? {}),
                [
                  {
                    header: config.label.singular,
                    accessor: (row: Record<string, unknown>) =>
                      String(row[config.titleField] ?? ''),
                  },
                  ...c.extraColumns.map((field) => ({
                    header: field.label,
                    accessor: (row: Record<string, unknown>) => {
                      const value = row[field.name];
                      return value == null
                        ? ''
                        : typeof value === 'object'
                          ? JSON.stringify(value)
                          : String(value);
                    },
                  })),
                ],
                generateFilename(config.id),
              )
            }
          />
        </div>
      )}
      {/* Every non-table view needs this too — they shipped able to show only
          the first page, which is meaningless on a 40k-row type. The table
          renders its own inside the bordered container. */}
      {!props.operational && c.contentTypeId && c.view !== 'table' && (
        <ListPagination
          page={c.page}
          rowsPerPage={c.rowsPerPage}
          totalCount={c.countLoading || c.loadError ? 0 : c.totalCount}
          setPage={c.setPage}
          setRowsPerPage={c.setRowsPerPage}
          hidden={c.items.length === 0}
        />
      )}

      {!props.operational && c.selected.size > 0 && c.config && (
        <Suspense fallback={null}>
          <BulkActionsBar
            bulkEditFields={c.config.bulkEditFields}
            lifecycle={c.config.lifecycle}
            archivedView={c.archivedView}
            // `selected` holds row keys (`<type>-<id>`), not record ids.
            selections={c.items
              .filter((item) => c.selected.has(`${item.contentType}-${item.id}`))
              .map((item) => ({
                contentType: c.config!.id,
                tableName: c.config!.tableName,
                id: item.id,
              }))}
            onClear={() => c.setSelected(new Set())}
            onComplete={() => c.loadItems()}
          />
        </Suspense>
      )}
    </div>
  );
}
