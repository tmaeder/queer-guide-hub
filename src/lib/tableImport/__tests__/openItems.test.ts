import { describe, expect, it, vi } from 'vitest';
import { venueContentType } from '@/config/contentTypes/venue';
import { eventContentType } from '@/config/contentTypes/event';
import { exportColumnsFor } from '@/components/cms/ContentListPanel/exportContentList';
import { streamingExcelBlob } from '@/utils/streamingExcel';
import { exportToCsv } from '@/utils/csvExport';
import { readImportFile, type ImportSheet } from '../files';
import { buildImportPlan, suggestMapping, type RecordData } from '../plan';
import { attentionReasons, buildOpenItemSheets } from '../openItems';
import type { ContentTypeConfig } from '@/types/cms';

const venue: RecordData = {
  id: 'v1',
  name: 'Bühne',
  description: 'Line one\r\nLine two',
  category: 'legacy-category',
  address: 'Main St 1',
  house_number: '012',
  city: '',
  country: 'DE',
  city_id: null,
  latitude: null,
  longitude: null,
  phone: '+4930123456',
  tags: ['gay-bar', 'sauna'],
  images: ['https://x.test/a,b.jpg'],
  hours: { mon: ['18:00', '02:00'] },
  price_range: 2,
  is_featured: false,
  opened_on: '2001-01-01',
  opened_on_precision: 'year',
  url_status: 'broken',
  closure_status: 'open',
  needs_attention: true,
  enrichment_status: {},
};
const event: RecordData = {
  id: 'e1',
  title: 'Night Out',
  event_type: 'party',
  start_date: '2027-01-16T03:00:00+00:00',
  end_date: '2027-01-16T08:30:00+00:00',
  timezone: 'America/New_York',
  city: 'New York',
  country: 'US',
  city_id: 'c1',
  address: 'Old St 1',
  latitude: 40.7,
  longitude: -74,
  tags: [],
  status: 'active',
  liveness_status: 'dead_link',
  needs_attention: true,
  field_provenance: { title: { conflict: true }, start_date: { source: 'feed' } },
  enrichment_status: {},
};
const NOW = new Date('2026-12-29T12:00:00Z');

async function roundTrip(config: ContentTypeConfig, rows: RecordData[]): Promise<ImportSheet[]> {
  const blob = await streamingExcelBlob(buildOpenItemSheets(config, rows, new Map(), NOW));
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
  return readImportFile({
    name: 'open.xlsx',
    size: buffer.byteLength,
    arrayBuffer: async () => buffer,
  } as File);
}
function plan(
  config: ContentTypeConfig,
  sheet: ImportSheet,
  stored: RecordData[],
  edits: Record<string, string> = {},
  clearBlanks = false,
) {
  const rows = sheet.rows.map((row) =>
    row.map((cell, i) => (sheet.headers[i] in edits ? edits[sheet.headers[i]] : cell)),
  );
  return buildImportPlan(
    config,
    { ...sheet, rows },
    {
      mode: 'update',
      matchField: 'id',
      clearBlanks,
      mapping: suggestMapping(config, sheet.headers),
    },
    stored,
  );
}

describe('open items round trip', () => {
  it.each([
    ['venues', venueContentType, venue],
    ['events', eventContentType, event],
  ] as const)('an unedited %s file proposes no change', async (_name, config, record) => {
    const [sheet] = await roundTrip(config, [record]);
    for (const clearBlanks of [false, true])
      expect(plan(config, sheet, [record], {}, clearBlanks)[0]).toMatchObject({
        action: 'skip',
        patch: {},
        issues: [],
      });
  });

  it('writes only the edited cells and accepts a partial fix of an incomplete record', async () => {
    const [sheet] = await roundTrip(venueContentType, [venue]);
    const [row] = plan(venueContentType, sheet, [venue], {
      Phone: '+4930999999',
      Tags: 'gay-bar | sauna | kink',
      'Needs Attention': 'Nein',
    });
    expect(row.issues).toEqual([]);
    expect(row.patch).toEqual({
      phone: '+4930999999',
      tags: ['gay-bar', 'sauna', 'kink'],
      needs_attention: false,
    });
  });

  it('refuses the old ambiguous list format instead of saving one merged tag', async () => {
    const [sheet] = await roundTrip(venueContentType, [venue]);
    const [row] = plan(venueContentType, sheet, [venue], { Tags: 'bar; sauna' });
    expect(row.action).toBe('error');
  });

  it('shows and reads event times in the event timezone', async () => {
    const [sheet] = await roundTrip(eventContentType, [event]);
    const cell = (header: string) => sheet.rows[0][sheet.headers.indexOf(header)];
    expect(cell('Start Date')).toBe('2027-01-15 22:00');
    const [row] = plan(eventContentType, sheet, [event], { 'Start Date': '2027-01-15 23:00' });
    expect(row.issues).toEqual([]);
    expect(row.patch.start_date).toBe('2027-01-16T04:00:00.000Z');
    expect(row.patch.field_provenance).toMatchObject({
      title: { conflict: true },
      start_date: { source: 'admin:cms-editor', precision: 'minute' },
    });
    expect(row.patch).not.toHaveProperty('end_date');
  });

  it('reads a day without a time as date only, and uses a timezone fixed in the same row', async () => {
    const [sheet] = await roundTrip(eventContentType, [event]);
    const [day] = plan(eventContentType, sheet, [event], {
      'Start Date': '2027-01-15',
      'End Date': '2027-01-16',
    });
    expect(day.patch.start_date).toBe('2027-01-15T00:00:00.000Z');
    const [zoned] = plan(eventContentType, sheet, [event], {
      Timezone: 'Europe/Berlin',
      'Start Date': '2027-01-15 20:00',
    });
    expect(zoned.patch.start_date).toBe('2027-01-15T19:00:00.000Z');
    const [gap] = plan(eventContentType, sheet, [event], { 'Start Date': '2027-03-14 02:30' });
    expect(gap.action).toBe('error');
  });

  it('drops the old map pin when an event address changes', async () => {
    const [sheet] = await roundTrip(eventContentType, [event]);
    expect(plan(eventContentType, sheet, [event], { Address: 'New St 2' })[0].patch).toEqual({
      address: 'New St 2',
      latitude: null,
      longitude: null,
    });
  });

  it('withholds a gated location and never clears it on import', async () => {
    const gated = { ...venue, safety_gated: true, latitude: 1, longitude: 2 };
    const [sheet] = await roundTrip(venueContentType, [gated]);
    const row = sheet.rows[0];
    expect(row[sheet.headers.indexOf('Address')]).toBe('');
    expect(row[sheet.headers.indexOf('Latitude')]).toBe('');
    expect(row.join()).not.toContain('Main St');
    expect(row[sheet.headers.indexOf('Reason')]).toContain('Location withheld');
    expect(plan(venueContentType, sheet, [gated], {}, true)[0].patch).toEqual({});
  });

  it('leaves text beyond the Excel cell limit unchanged', async () => {
    const long = { ...venue, description: 'x'.repeat(40000) };
    const [sheet] = await roundTrip(venueContentType, [long]);
    expect(sheet.headers.some((h) => h.includes('continued'))).toBe(false);
    expect(sheet.rows[0][1]).toContain('Description is too long');
    expect(plan(venueContentType, sheet, [long])[0].action).toBe('skip');
  });
});

describe('worksheets and reasons', () => {
  it('separates records without a recorded reason and past events', () => {
    const fine = { ...venue, id: 'v2', city_id: 'c', latitude: 1, longitude: 1, url_status: 'ok' };
    expect(
      buildOpenItemSheets(venueContentType, [venue, fine], new Map(), NOW).map((s) => [
        s.name,
        s.rows.map((r) => r.id),
      ]),
    ).toEqual([
      ['Open items', ['v1']],
      ['No reason recorded', ['v2']],
    ]);
    const past = { ...event, id: 'e0', start_date: '2026-01-01T00:00:00Z', end_date: null };
    expect(
      buildOpenItemSheets(eventContentType, [past, event], new Map(), NOW).map((s) => s.name),
    ).toEqual(['Open items', 'Past events']);
  });
  it('names the recorded reasons', () => {
    expect(attentionReasons('venues', venue, ['category', 'category'])).toEqual([
      'No map position',
      'No linked city',
      'Website is broken',
      'Open review in inbox: category',
    ]);
    expect(attentionReasons('events', event)).toEqual([
      'Event link is dead',
      'Sources disagree: title',
    ]);
    expect(
      attentionReasons('events', { ...event, liveness_status: 'cancelled', status: 'cancelled' }),
    ).toEqual(['Sources disagree: title']);
  });
});

describe('full export round trip', () => {
  it.each([
    ['venues', venueContentType, venue],
    ['events', eventContentType, event],
  ] as const)('%s CSV has unique headers and proposes no change', async (_n, config, record) => {
    let text = '';
    const RealBlob = globalThis.Blob;
    vi.stubGlobal(
      'Blob',
      class extends RealBlob {
        constructor(parts: BlobPart[], options?: BlobPropertyBag) {
          super(parts, options);
          text = parts.join('');
        }
      },
    );
    const create = URL.createObjectURL;
    const revoke = URL.revokeObjectURL;
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => undefined;
    try {
      exportToCsv([record], exportColumnsFor(config, [{ ...record, country_id: 'x' }]), 'x.csv');
    } finally {
      vi.unstubAllGlobals();
      URL.createObjectURL = create;
      URL.revokeObjectURL = revoke;
    }
    const [sheet] = await readImportFile({
      name: 'x.csv',
      size: text.length,
      text: async () => text,
    } as File);
    expect(plan(config, sheet, [record])[0]).toMatchObject({ action: 'skip', issues: [] });
  });
});
