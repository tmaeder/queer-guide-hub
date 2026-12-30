/**
 * Worklist export: only the venues or events flagged "Needs attention", with
 * the recorded reasons and the editable fields, ready to be re-imported.
 */
import type { ContentTypeConfig, FieldConfig } from '@/types/cms';
import { fetchAllRows, generateFilename, type ExportColumnDef } from '@/utils/excelExport';
import { applyContentScope } from '@/components/cms/ContentListPanel/filterOps';
import { exportCell, redactGatedExportLocation } from './cells';
import { writableFields, type RecordData } from './plan';

const obj = (value: unknown): RecordData =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as RecordData) : {};

const REVIEW_TYPE: Record<string, string> = { venues: 'venue', events: 'event' };
const EXCEL_CELL_LIMIT = 32767;
/** Not useful to edit by hand: identifiers and addresses of pages. */
const OMITTED = new Set(['slug', 'city_id', 'country_id', 'venue_id', 'organizer_id']);

export function supportsOpenItems(config: Pick<ContentTypeConfig, 'tableName'>): boolean {
  return config.tableName in REVIEW_TYPE;
}

const LIVENESS: Record<string, string> = {
  dead_link: 'Event link is dead',
  cancelled: 'Source says cancelled',
  postponed: 'Source says postponed',
  moved_online: 'Source says moved online',
  sold_out: 'Source says sold out',
};
const CLOSURE: Record<string, string> = {
  presumed_closed: 'Presumed closed',
  temporarily_closed: 'Temporarily closed',
  unknown: 'Unclear whether it is open',
};

/** Everything the record itself says about why it needs attention. */
export function attentionReasons(table: string, row: RecordData, reviews: string[] = []): string[] {
  const reasons: string[] = [];
  const add = (when: unknown, text: string) => {
    if (when) reasons.push(text);
  };
  const enrichment = obj(row.enrichment_status);
  const provenance = obj(row.field_provenance);
  const state = (key: string) => {
    const entry = obj(enrichment[key]);
    return String(entry.status ?? entry.state ?? '');
  };
  add(row.latitude == null || row.longitude == null, 'No map position');
  add(!row.city_id, 'No linked city');
  if (table === 'venues') {
    const closure = String(row.closure_status ?? '');
    add(CLOSURE[closure], CLOSURE[closure]);
    add(row.url_status === 'broken', 'Website is broken');
    add(
      'nonvenue_candidate' in enrichment && state('nonvenue_candidate') !== 'rejected',
      'May not be a venue',
    );
    add(
      state('category_backfill') === 'review' || state('category_reconcile') === 'review',
      'Category unclear',
    );
    add(state('geocode').startsWith('review'), 'Map position does not match the address');
    add(state('geography') === 'review', 'Location unclear');
    add(state('entity_type_review') === 'review', 'Entry type unclear');
    add('accessibility_conflict' in enrichment, 'Contradicting accessibility details');
    const phone = obj(enrichment.phone_rejected);
    add(!row.phone && phone.reason, `Phone number was invalid${phone.raw ? `: ${phone.raw}` : ''}`);
  } else {
    const liveness = String(row.liveness_status ?? '');
    // Already acted on once the event carries the same status.
    add(LIVENESS[liveness] && liveness !== row.status, LIVENESS[liveness]);
    add(!row.timezone, 'No timezone');
    add(row.status === 'unconfirmed', 'Date not confirmed');
    add(obj(enrichment.event_city_link).blocked, 'City name is ambiguous');
    add(
      state('clone_weekday_drift') === 'unresolved' ||
        obj(provenance.source_schedule_recovery).outcome === 'review',
      'Date or time unclear',
    );
    for (const field of ['title', 'start_date', 'venue_name'])
      add(obj(provenance[field]).conflict === true, `Sources disagree: ${field}`);
  }
  for (const field of [...new Set(reviews)]) reasons.push(`Open review in inbox: ${field}`);
  return reasons;
}

export interface OpenItemsSheet {
  name: string;
  rows: RecordData[];
  columns: ExportColumnDef<RecordData>[];
}

export function openItemFields(config: ContentTypeConfig): FieldConfig[] {
  const fields = writableFields(config).filter((f) => !OMITTED.has(f.name));
  const first = (name: string) =>
    name === config.titleField ? 0 : name === 'needs_attention' ? 1 : 2;
  return [...fields].sort((a, b) => first(a.name) - first(b.name));
}

export function buildOpenItemSheets(
  config: ContentTypeConfig,
  rows: RecordData[],
  reviews: Map<string, string[]>,
  now: Date = new Date(),
  origin = 'https://queer.guide',
): OpenItemsSheet[] {
  const table = config.tableName;
  const fields = openItemFields(config);
  const reasons = new Map(
    rows.map((row) => [row, attentionReasons(table, row, reviews.get(String(row.id)))]),
  );
  const cells = new Map(
    rows.map((row) => {
      const safe = { ...redactGatedExportLocation(row), field_provenance: row.field_provenance };
      return [row, fields.map((field) => exportCell(field, safe[field.name as never], safe))];
    }),
  );
  // Excel cannot hold these; the blank cell leaves the stored text unchanged.
  const tooLong = (value: unknown) => typeof value === 'string' && value.length > EXCEL_CELL_LIMIT;
  const reasonText = (row: RecordData) =>
    [
      ...reasons.get(row)!,
      ...(row.safety_gated === true ? ['Location withheld, edit it in the CMS'] : []),
      ...fields
        .filter((_, i) => tooLong(cells.get(row)![i]))
        .map((f) => `${f.label} is too long for Excel, edit it in the CMS`),
    ].join('; ') || 'No reason recorded';
  const columns: ExportColumnDef<RecordData>[] = [
    { header: 'ID', accessor: (r) => String(r[config.primaryKey]), text: true, width: 12 },
    { header: 'Reason', accessor: reasonText, text: true, width: 45 },
    ...fields.map((field, i) => ({
      header: field.label,
      accessor: (r: RecordData) => {
        const value = cells.get(r)![i];
        return tooLong(value) ? '' : value;
      },
      // Text format stops Excel turning +49… into a number or 01067 into 1067.
      text: field.type !== 'number',
      width: ['richtext', 'textarea'].includes(field.type) ? 60 : 22,
    })),
    {
      header: 'Edit link',
      accessor: (r) => `${origin}/admin/content/${table}?edit=${String(r[config.primaryKey])}`,
      text: true,
      width: 30,
    },
  ];
  let main: RecordData[], rest: RecordData[], restName: string;
  if (table === 'events') {
    const today = now.getTime() - 86_400_000;
    const end = (r: RecordData) => Date.parse(String(r.end_date ?? r.start_date ?? ''));
    main = rows.filter((r) => !(end(r) < today));
    rest = rows.filter((r) => end(r) < today);
    restName = 'Past events';
  } else {
    main = rows.filter((r) => reasons.get(r)!.length);
    rest = rows.filter((r) => !reasons.get(r)!.length);
    restName = 'No reason recorded';
  }
  return [
    { name: 'Open items', rows: main, columns },
    { name: restName, rows: rest, columns },
  ].filter((sheet) => sheet.rows.length);
}

async function fetchOpenReviews(table: string): Promise<Map<string, string[]>> {
  const rows = await fetchAllRows<{ entity_id: string; field: string }>(
    'entity_review_queue',
    'id,entity_id,field',
    { column: 'id' },
    1000,
    <Q>(query: Q): Q =>
      (query as unknown as { match: (values: object) => Q }).match({
        entity_type: REVIEW_TYPE[table],
        status: 'open',
      }),
  );
  const reviews = new Map<string, string[]>();
  for (const { entity_id, field } of rows)
    reviews.set(entity_id, [...(reviews.get(entity_id) ?? []), field]);
  return reviews;
}

/** Flagged, live records only: merged and archived rows need no work. */
export async function fetchOpenItems(config: ContentTypeConfig): Promise<RecordData[]> {
  const columns = new Set([
    config.primaryKey,
    ...openItemFields(config).map((f) => f.name),
    'city_id',
    'enrichment_status',
    'safety_gated',
    'gated_location_private',
    ...(config.tableName === 'events'
      ? ['field_provenance', 'liveness_status', 'status']
      : ['url_status', 'closure_status']),
  ]);
  const rows = await fetchAllRows<RecordData>(
    config.tableName,
    [...columns].join(','),
    { column: config.tableName === 'events' ? 'start_date' : config.titleField },
    1000,
    <Q>(query: Q): Q => {
      type Chain = {
        eq: (column: string, value: unknown) => Chain;
        is: (column: string, value: null) => Chain;
        or: (filter: string) => Chain;
        order: (column: string, options: object) => Q;
      };
      return (applyContentScope(query as never, config) as unknown as Chain)
        .eq('needs_attention', true)
        .is('duplicate_of_id', null)
        .or('review_status.is.null,review_status.neq.archived')
        .order(config.primaryKey, { ascending: true });
    },
  );
  const ids = rows.map((row) => row[config.primaryKey]);
  if (new Set(ids).size !== rows.length)
    throw new Error('Records changed during the export. Please retry.');
  return rows;
}

export async function exportOpenItems(config: ContentTypeConfig): Promise<void> {
  const [rows, reviews] = await Promise.all([
    fetchOpenItems(config),
    fetchOpenReviews(config.tableName),
  ]);
  if (!rows.length) throw new Error('No open items.');
  const sheets = buildOpenItemSheets(config, rows, reviews, new Date(), window.location.origin);
  const { streamingExcelBlob } = await import('@/utils/streamingExcel');
  const { downloadExcelBlob } = await import('@/utils/excelExport');
  downloadExcelBlob(
    await streamingExcelBlob(sheets),
    generateFilename(`${config.tableName}-open-items`),
  );
}
