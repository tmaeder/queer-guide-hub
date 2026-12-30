/**
 * Export every record of a content type as Excel or CSV for the unified
 * content browser. Reuses src/utils/excelExport (lazy-loads exceljs)
 * so the bespoke per-entity export the legacy admin pages carried is now a
 * built-in capability of /admin/content/:type.
 *
 * Columns include configured fields and remaining database columns; values
 * are formatted by field type. List filters, search and pagination never
 * restrict this full-table export.
 */

import type { ContentTypeConfig, FieldConfig } from '@/types/cms';
import {
  exportToExcel,
  fetchAllRows,
  generateFilename,
  type ExportColumnDef,
} from '@/utils/excelExport';
import { exportToCsv } from '@/utils/csvExport';
import { exportCell, redactGatedExportLocation } from '@/lib/tableImport/cells';
import { applyContentScope } from './filterOps';

export { redactGatedExportLocation };

type Row = Record<string, unknown>;

/** Written exactly as the importer reads it, so an unedited cell round-trips. */
function accessorFor(field: FieldConfig): (row: Row) => string | number | boolean {
  return (row) => exportCell(field, row[field.name], row);
}

/** Every column present on at least one row, in first-seen order. */
export function rowColumnNames(rows: Row[]): string[] {
  const names = new Set<string>();
  for (const row of rows) for (const key of Object.keys(row)) names.add(key);
  return [...names];
}

/**
 * Title first, then the preferred fields (the list's columns), then every other
 * configured field, then every remaining column the rows actually carry, then
 * the id — so an export contains all fields, not just the ones on screen.
 * Configured fields keep their label and type formatting; unconfigured columns
 * use the raw column name.
 */
export function exportColumnsFor(
  config: ContentTypeConfig,
  rows: Row[],
  preferred: FieldConfig[] = [],
): ExportColumnDef<Row>[] {
  const seen = new Set<string>([config.titleField, config.primaryKey]);
  const fields: FieldConfig[] = [];
  for (const f of [...preferred, ...config.fields]) {
    if (f.virtual || seen.has(f.name)) continue;
    seen.add(f.name);
    fields.push(f);
  }
  for (const name of rowColumnNames(rows)) {
    if (seen.has(name)) continue;
    seen.add(name);
    fields.push({ name, label: name, type: 'text' } as FieldConfig);
  }
  // A repeated label (City and its city_id reference) falls back to the column
  // name: the importer needs unique headers and maps either form.
  const headers = new Set(['title', 'id']);
  const headerFor = (f: FieldConfig) => {
    const header = headers.has(f.label.toLowerCase()) ? f.name : f.label;
    headers.add(header.toLowerCase());
    return header;
  };
  return [
    { header: 'Title', accessor: (r) => (r[config.titleField] as string) ?? '' },
    ...fields.map((f) => ({ header: headerFor(f), accessor: accessorFor(f) })),
    { header: 'ID', accessor: (r) => String(r[config.primaryKey] ?? '') },
  ];
}

/** All records, independent of the current list view, with a total ordering. */
export async function fetchContentRows(config: ContentTypeConfig) {
  const rows = await fetchAllRows<Row>(
    config.tableName,
    '*',
    { column: config.titleField, ascending: true },
    1000,
    <Q>(query: Q): Q =>
      (
        applyContentScope(query as never, config) as unknown as {
          order: (column: string, options: object) => Q;
        }
      ).order(config.primaryKey, { ascending: true }),
  );
  const ids = rows.map((row) => row[config.primaryKey]);
  if (ids.some((id) => id == null) || new Set(ids).size !== rows.length) {
    throw new Error(
      `The ${config.tableName} export contains missing or duplicate record IDs. Please retry.`,
    );
  }
  return rows.map(redactGatedExportLocation);
}

export async function exportContentType(
  config: ContentTypeConfig,
  listColumns: FieldConfig[],
  format: ExportFormat = 'Excel',
): Promise<void> {
  const rows = await fetchContentRows(config);
  // List columns lead; every other field and column follows.
  const columns = exportColumnsFor(config, rows, listColumns);

  // Name the file after the table, not the config id: workspace lists reuse a
  // type under an id like `workspace_hotels`, which is no name for a file.
  const filename = generateFilename(config.tableName);
  if (format === 'CSV') {
    exportToCsv(rows, columns, filename.replace(/\.xlsx$/, '.csv'));
  } else {
    await exportToExcel(rows, columns, filename);
  }
}

/**
 * Export ONE record — every column, same formatting as the list export — for
 * the admin menu on a public detail page. Fetched fresh by primary key rather
 * than taken from the page's data, which is a joined, display-shaped object.
 * Throws when the row cannot be read, so the caller can say so instead of
 * downloading an empty file.
 */
export async function exportContentRecord(
  config: ContentTypeConfig,
  id: string,
  format: ExportFormat = 'Excel',
): Promise<void> {
  // A detail-page export is explicitly one record. Keep its key restriction
  // separate from the full-list API, which must never accept list filters.
  const rows = await fetchAllRows<Row>(
    config.tableName,
    '*',
    { column: config.titleField, ascending: true },
    1000,
    <Q>(query: Q): Q =>
      (
        applyContentScope(query as never, config) as unknown as {
          eq: (
            column: string,
            value: string,
          ) => {
            order: (column: string, options: object) => Q;
          };
        }
      )
        .eq(config.primaryKey, id)
        .order(config.primaryKey, { ascending: true }),
  );
  if (rows.length === 0) throw new Error(`No ${config.tableName} row with id ${id}`);
  if (rows.length !== 1 || String(rows[0][config.primaryKey]) !== id) {
    throw new Error(`Unexpected records returned for ${config.tableName} id ${id}`);
  }
  const safeRows = rows.map(redactGatedExportLocation);
  const columns = exportColumnsFor(config, safeRows);
  const filename = generateFilename(`${config.tableName}-${id}`);
  if (format === 'CSV') {
    exportToCsv(safeRows, columns, filename.replace(/\.xlsx$/, '.csv'));
  } else {
    await exportToExcel(safeRows, columns, filename);
  }
}

export type ExportFormat = 'Excel' | 'CSV';
