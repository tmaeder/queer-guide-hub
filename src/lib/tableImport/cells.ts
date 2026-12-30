/**
 * One spreadsheet representation per stored value, shared by export and import.
 *
 * The importer compares each uploaded cell with `exportCell` of the stored
 * value, so a cell nobody edited is never a change, whatever its type.
 */
import type { FieldConfig } from '@/types/cms';
import {
  editorDateProvenance,
  editorEventPrecision,
  eventEditorDateOnlyIso,
  eventWallCandidates,
  instantToEventWall,
  validCalendarDay,
  validEventEditorZone,
  type EventDateFieldName,
} from '@/lib/cms/eventEditorTime';

type Row = Record<string, unknown>;
export type CellValue = string | number | boolean;

/** Fields blanked in every export of a safety-gated record. */
export function redactGatedExportLocation(row: Row): Row {
  if (row.safety_gated !== true) return row;
  const safe = { ...row };
  for (const field of [
    'address',
    'street',
    'house_number',
    'address_extra',
    'address_normalized',
    'postal_code',
    'city_raw',
    'venue_address',
    'location',
    'coordinates',
    'geometry',
    'field_provenance',
    'enrichment_status',
  ]) {
    if (field in safe) safe[field] = null;
  }
  if (row.gated_location_private !== true) {
    if ('latitude' in safe) safe.latitude = null;
    if ('longitude' in safe) safe.longitude = null;
  }
  return safe;
}

/** `a | b`, or JSON when a value contains a character the importer splits on. */
export function exportArray(values: unknown[]): string {
  if (!values.length) return '';
  const plain = values.every(
    (v) => typeof v === 'string' && v !== '' && v === v.trim() && !/[|,;]/.test(v),
  );
  return plain && !String(values[0]).startsWith('[') ? values.join(' | ') : JSON.stringify(values);
}

const sameInstant = (a: string, b: string) => Date.parse(a) === Date.parse(b);

/** Venue wall time (`2027-01-15 22:00`), a bare day when no time is known, and
 * an unambiguous UTC timestamp whenever the wall time could not be read back. */
function exportEventTime(name: EventDateFieldName, value: string, row: Row): string {
  if (Number.isNaN(Date.parse(value))) return value;
  const iso = new Date(value).toISOString();
  if (editorEventPrecision(name, value, row) === 'day') return iso.slice(0, 10);
  const zone = validEventEditorZone(row.timezone);
  if (!zone) return iso;
  const wall = instantToEventWall(iso, zone);
  const candidates = eventWallCandidates(wall, zone);
  return candidates.length === 1 && sameInstant(candidates[0], iso) ? wall.replace('T', ' ') : iso;
}

export function exportCell(field: FieldConfig, value: unknown, row: Row): CellValue {
  if (value === null || value === undefined) return '';
  if (field.eventDateTime && typeof value === 'string')
    return exportEventTime(field.name as EventDateFieldName, value, row);
  if (Array.isArray(value) && value.every((v) => typeof v === 'string')) return exportArray(value);
  if (typeof value === 'object') return JSON.stringify(value);
  switch (field.type) {
    case 'boolean':
      return value ? 'Yes' : 'No';
    case 'date':
      // The calendar day as stored; parsing it would shift it west of UTC.
      return String(value).slice(0, 10);
    case 'datetime':
      return Number.isNaN(Date.parse(String(value)))
        ? String(value)
        : new Date(String(value)).toISOString();
    case 'number':
      return Number.isFinite(Number(value)) && value !== '' ? Number(value) : String(value);
    default:
      return String(value);
  }
}

const normalized = (text: string) => text.replace(/\r\n?/g, '\n').trim();

/** True when the uploaded cell still holds exactly what the export wrote. */
export function cellUnchanged(raw: string, field: FieldConfig, before: Row): boolean {
  const row = redactGatedExportLocation(before);
  // Day precision lives in provenance, which redaction blanks.
  const context = { ...row, field_provenance: before.field_provenance };
  return normalized(raw) === normalized(String(exportCell(field, row[field.name], context)));
}

/** Resolve an edited event date in the EVENT's timezone, never the browser's. */
export function importEventTime(
  raw: string,
  name: EventDateFieldName,
  row: Row,
): { value: string; field_provenance: Row } {
  const text = raw.trim();
  const write = (value: string, precision: 'day' | 'minute') => ({
    value,
    field_provenance: editorDateProvenance(row, name, precision, value),
  });
  // Excel stores a typed day as midnight; that is a day, not a 00:00 start.
  const day = /^(\d{4}-\d{2}-\d{2})(?:T00:00:00\.000)?$/.exec(text)?.[1];
  if (day) {
    const iso = eventEditorDateOnlyIso(day, row[name], name);
    if (!iso) throw new Error('Invalid calendar date.');
    return write(iso, 'day');
  }
  const match =
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/i.exec(text);
  if (!match || !validCalendarDay(match[1]))
    throw new Error('Use YYYY-MM-DD HH:MM in the event timezone, or YYYY-MM-DD.');
  if (match[3]) {
    const date = new Date(text.replace(' ', 'T'));
    if (Number.isNaN(date.getTime())) throw new Error('Invalid time.');
    return write(date.toISOString(), 'minute');
  }
  const zone = validEventEditorZone(row.timezone);
  if (!zone) throw new Error('Fill in the Timezone column (e.g. Europe/Berlin) to enter a time.');
  const candidates = eventWallCandidates(`${match[1]}T${match[2]}`, zone);
  if (!candidates.length) throw new Error(`This time does not exist in ${zone}.`);
  if (candidates.length > 1)
    throw new Error(`This time occurs twice in ${zone}. Add the UTC offset, e.g. +01:00.`);
  return write(candidates[0], 'minute');
}
