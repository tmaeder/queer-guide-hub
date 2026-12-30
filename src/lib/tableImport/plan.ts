import type { ContentTypeConfig, FieldConfig } from '@/types/cms';
import { validateAgainstRegistry } from '@/lib/cms/zodFromFields';
import { cellUnchanged, importEventTime } from './cells';
import type { EventDateFieldName } from '@/lib/cms/eventEditorTime';
import type { ImportSheet } from './files';
export type ImportMode = 'create' | 'update' | 'upsert' | 'enrich';
export type RecordData = Record<string, unknown>;
export interface ImportOptions {
  mode: ImportMode;
  matchField: string;
  clearBlanks: boolean;
  mapping: string[];
}
export interface PlannedRow {
  row: number;
  identity: string;
  action: 'create' | 'update' | 'skip' | 'error';
  before: RecordData | null;
  patch: RecordData;
  issues: string[];
}
const system = new Set([
  'id',
  'created_at',
  'updated_at',
  'created_by',
  'updated_by',
  '_cms_metadata',
]);
export const empty = (value: unknown) =>
  value == null ||
  (typeof value === 'string' && value.trim() === '') ||
  (Array.isArray(value) && !value.length) ||
  (typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === 0);
/** JSON objects are unordered; arrays and scalar values retain their semantics. */
export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (a instanceof Date || b instanceof Date)
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  if (Array.isArray(a) || Array.isArray(b))
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((value: unknown, index) => equal(value, b[index]))
    );
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && equal(left[key], right[key]))
  );
}
export function writableFields(config: ContentTypeConfig): FieldConfig[] {
  // Real FK columns populated by editable pickers are writable even when the
  // editor hides their raw controls. Arbitrary hidden/system columns stay out.
  const related = new Map<string, string>();
  for (const field of config.fields) {
    if (field.readOnly || field.hidden) continue;
    for (const [source, target] of Object.entries(field.relatedFields ?? {}))
      related.set(target, source);
  }
  const fields = config.fields.filter(
    (f) =>
      (!f.readOnly || f.importable) &&
      (!f.hidden || related.has(f.name)) &&
      (!f.virtual ||
        (config.editorRpc && f.name === '_locations' && f.type === 'organisation_locations')) &&
      !system.has(f.name) &&
      f.name !== config.primaryKey,
  );
  for (const [name, source] of related) {
    if (
      config.fields.some((f) => f.name === name) ||
      system.has(name) ||
      name === config.primaryKey
    )
      continue;
    fields.push({
      name,
      label: name,
      group: 'location',
      type:
        source === 'latitude' || source === 'longitude'
          ? 'number'
          : source === 'tag_ids'
            ? 'tags'
            : 'text',
    });
  }
  return fields;
}
export function matchFields(config: ContentTypeConfig): FieldConfig[] {
  return [
    { name: config.primaryKey, label: 'Record ID', type: 'text', group: 'basic' } as FieldConfig,
    ...config.fields.filter(
      (f) =>
        !f.virtual &&
        !f.hidden &&
        !f.readOnly &&
        ['text', 'email', 'url'].includes(f.type) &&
        f.name !== config.primaryKey,
    ),
  ];
}
const normalizeHeader = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export function suggestMapping(config: ContentTypeConfig, headers: string[]): string[] {
  const fields = [{ name: config.primaryKey, label: 'ID' }, ...writableFields(config)];
  return headers.map((h) => {
    const n = normalizeHeader(h);
    const byName = fields.filter((f) => normalizeHeader(f.name) === n);
    if (byName.length === 1) return byName[0].name;
    const byLabel = fields.filter((f) => normalizeHeader(f.label) === n);
    if (byLabel.length === 1) return byLabel[0].name;
    if (n === 'title')
      return writableFields(config).find((f) => f.name === config.titleField)?.name ?? '';
    return '';
  });
}
export function convertCell(raw: string, field: FieldConfig): unknown {
  if (raw.trim() === '') return null;
  const value = raw.trim();
  switch (field.type) {
    case 'number': {
      if (
        !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ||
        !Number.isFinite(Number(value))
      )
        throw new Error('Enter a finite number without thousands separators.');
      if (Number.isInteger(Number(value)) && !Number.isSafeInteger(Number(value)))
        throw new Error(
          'This integer exceeds spreadsheet precision. Use a text identifier instead.',
        );
      return Number(value);
    }
    case 'boolean':
      if (['true', 'yes', 'ja', '1'].includes(value.toLowerCase())) return true;
      if (['false', 'no', 'nein', '0'].includes(value.toLowerCase())) return false;
      throw new Error('Use true/false, yes/no or 1/0.');
    case 'date':
    case 'datetime': {
      if (!/^\d{4}-\d{2}-\d{2}(?:[T ].*)?$/.test(value) || Number.isNaN(Date.parse(value)))
        throw new Error('Use an ISO date (YYYY-MM-DD) or timestamp.');
      const date = new Date(value);
      if (new Date(value.slice(0, 10)).toISOString().slice(0, 10) !== value.slice(0, 10))
        throw new Error('Invalid calendar date.');
      return field.type === 'date' ? value.slice(0, 10) : date.toISOString();
    }
    case 'tags':
    case 'images':
    case 'multiselect':
    case 'roles_autocomplete':
    case 'unified_tag': {
      if (!value.startsWith('[') && /[,;]/.test(value) && !value.includes('|'))
        throw new Error('Use JSON or | between array values; commas and semicolons are ambiguous.');
      const list: unknown = value.startsWith('[')
        ? JSON.parse(value)
        : value.split('|').map((v) => v.trim());
      if (!Array.isArray(list) || !list.every((v) => typeof v === 'string' && v !== ''))
        throw new Error('Use a JSON string array or values separated with |.');
      return [...new Set(list)];
    }
    case 'json':
    case 'social_links':
    case 'link_list':
    case 'organisation_locations':
    case 'organisation_relationships':
      return JSON.parse(value);
    case 'location':
      return raw;
    case 'select': {
      const option = field.options?.find(
        (o) => o.value === value || o.label.toLowerCase() === value.toLowerCase(),
      );
      if (field.options?.length && !field.dynamicOptions && !option)
        throw new Error('Choose a configured option.');
      return option?.value ?? value;
    }
    default:
      return raw;
  }
}

function validationIssues(
  config: ContentTypeConfig,
  writable: Map<string, FieldConfig>,
  record: RecordData,
): Array<{ field: string; message: string }> {
  const issues: Array<{ field: string; message: string }> = [];
  const add = (i: { field: string; message: string }) =>
    issues.push({ field: i.field, message: `${i.field}: ${i.message}` });
  const checked = validateAgainstRegistry(config, record);
  if (!checked.ok) checked.issues.forEach(add);
  if (config.validate) {
    const custom = config.validate(record);
    if (!custom.isValid) custom.errors.forEach(add);
  }
  for (const field of writable.values()) {
    if (
      field.required &&
      (!field.visibleWhen || field.visibleWhen(record)) &&
      empty(record[field.name])
    )
      issues.push({ field: field.name, message: `${field.label} is required.` });
  }
  return issues;
}

export function buildImportPlan(
  config: ContentTypeConfig,
  sheet: ImportSheet,
  options: ImportOptions,
  existing: RecordData[],
): PlannedRow[] {
  if (!['create', 'update', 'upsert', 'enrich'].includes(options.mode))
    throw new Error('Choose an available import mode.');
  if (options.mapping.length !== sheet.headers.length)
    throw new Error('Map every source column or mark it skipped.');
  const mapped = options.mapping.filter(Boolean);
  if (!mapped.length) throw new Error('Map at least one column.');
  if (new Set(mapped).size !== mapped.length)
    throw new Error('Map each destination field only once.');
  const writable = new Map(writableFields(config).map((f) => [f.name, f]));
  for (const name of mapped)
    if (name !== config.primaryKey && !writable.has(name))
      throw new Error(`The field ${name} cannot be imported.`);
  const matchIndex = options.mapping.indexOf(options.matchField);
  if (matchIndex < 0) throw new Error('Map the matching field to a source column.');
  if (!matchFields(config).some((f) => f.name === options.matchField))
    throw new Error('Choose an available matching field.');
  const byIdentity = new Map<string, RecordData[]>();
  for (const row of existing) {
    if (row[options.matchField] == null) continue;
    const identity = String(row[options.matchField]);
    byIdentity.set(identity, [...(byIdentity.get(identity) ?? []), row]);
  }
  const counts = new Map<string, number>();
  sheet.rows.forEach((cells) => {
    const id = cells[matchIndex].trim();
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  });
  return sheet.rows.map((cells, index) => {
    const identity = cells[matchIndex].trim();
    const matches = identity ? (byIdentity.get(identity) ?? []) : [];
    const before = matches.length === 1 ? matches[0] : null;
    const result: PlannedRow = {
      row: sheet.rowNumbers?.[index] ?? index + 2,
      identity,
      action: before ? 'update' : 'create',
      before,
      patch: {},
      issues: [],
    };
    if (counts.get(identity)! > 1) result.issues.push('Duplicate matching value in this file.');
    if (matches.length > 1)
      result.issues.push('More than one stored record matches. Use Record ID.');
    if (!identity && options.matchField !== config.primaryKey)
      result.issues.push('The matching value is empty.');
    if (!before && ['update', 'enrich'].includes(options.mode))
      result.issues.push('No existing record matches.');
    if (before && options.mode === 'create')
      return {
        ...result,
        action: 'skip' as const,
        issues: ['Already exists; create-only mode leaves it unchanged.'],
      };
    // Event times are read in the row's own timezone, so that column goes first.
    const columns = options.mapping
      .map((_, col) => col)
      .sort(
        (a, b) =>
          Number(!!writable.get(options.mapping[a])?.eventDateTime) -
          Number(!!writable.get(options.mapping[b])?.eventDateTime),
      );
    for (const col of columns) {
      const name = options.mapping[col],
        field = writable.get(name);
      if (!field) continue;
      if (before && cellUnchanged(cells[col], field, before)) continue;
      if (!cells[col].trim() && (!options.clearBlanks || options.mode === 'enrich')) continue;
      if (before && options.mode === 'enrich' && !empty(before[name])) continue;
      try {
        if (field.eventDateTime && cells[col].trim()) {
          const time = importEventTime(cells[col], name as EventDateFieldName, {
            ...(before ?? {}),
            ...result.patch,
          });
          result.patch[name] = time.value;
          result.patch.field_provenance = time.field_provenance;
          continue;
        }
        const value = convertCell(
          name === options.matchField ? cells[col].trim() : cells[col],
          field,
        );
        if (before && field.immutable && !equal(before[name], value))
          throw new Error('This identifier cannot change after creation.');
        if (!before || !equal(before[name], value)) result.patch[name] = value;
      } catch (error) {
        result.issues.push(
          `${field.label}: ${error instanceof Error ? error.message : 'Invalid value.'}`,
        );
      }
    }
    // An untouched row needs no validation, and a correction is not blocked by
    // gaps the stored record already had: open items are incomplete by nature.
    if (before && !result.issues.length && !Object.keys(result.patch).length)
      return { ...result, action: 'skip' as const };
    // The old pin belongs to the old address, as in the editor.
    if (
      before &&
      config.fields.some((f) => f.clearCoordinatesOnAddressChange && f.name in result.patch) &&
      !('latitude' in result.patch) &&
      !('longitude' in result.patch)
    ) {
      if (before.latitude != null) result.patch.latitude = null;
      if (before.longitude != null) result.patch.longitude = null;
    }
    const next = { ...(before ?? config.defaults), ...result.patch };
    const known = new Set(
      before
        ? validationIssues(config, writable, before)
            .filter((i) => !(i.field in result.patch))
            .map((i) => i.message)
        : [],
    );
    result.issues.push(
      ...validationIssues(config, writable, next)
        .map((i) => i.message)
        .filter((message) => !known.has(message)),
    );
    if (result.issues.length) result.action = 'error';
    return result;
  });
}
