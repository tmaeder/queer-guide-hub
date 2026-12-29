import { describe, expect, it } from 'vitest';
import {
  gaycitiesBound, orderedGaycitiesBounds, publisherEventUrl,
  waybackArchiveCapture, validArchiveCapture,
} from '../../src/sources/gaycities/timeEvidence.js';
import {
  normalizeGcEventWithDateEvidence, parseDetailHtml,
  type EventDetail, type MetroInfo,
} from '../../src/sources/gaycities/lib.js';

describe('GayCities typed source bounds', () => {
  it.each([
    ['2024-02-29', 'America/Chicago', undefined, '2024-02-29T00:00:00.000Z', 'day'],
    ['2027-06-12T00:00:00', 'America/Chicago', 'minute', '2027-06-12T05:00:00.000Z', 'minute'],
    ['2027-06-12T19:00:00', 'America/Chicago', undefined, '2027-06-13T00:00:00.000Z', 'minute'],
    ['2027-06-12', 'UTC', undefined, '2027-06-12T00:00:00.000Z', 'day'],
    ['2027-06-12T00:00:00Z', 'UTC', undefined, '2027-06-12T00:00:00.000Z', 'minute'],
    ['2027-06-12T20:00:00Z', 'America/Chicago', undefined, '2027-06-12T20:00:00.000Z', 'minute'],
    ['2027-06-12T19:00:00-05:00', 'America/Chicago', undefined, '2027-06-13T00:00:00.000Z', 'minute'],
    ['2027-03-14T12:30:00', 'America/Chicago', undefined, '2027-03-14T17:30:00.000Z', 'minute'],
    ['2019-01-12T18:45:00', 'Asia/Kathmandu', undefined, '2019-01-12T13:00:00.000Z', 'minute'],
    ['2027-06-12 00:00:00T15:00:00', 'America/Chicago', undefined, '2027-06-12T20:00:00.000Z', 'minute'],
    ['2027-06-12T00:00:00', 'America/Chicago', 'day', '2027-06-12T00:00:00.000Z', 'day'],
  ] as const)('keeps precision and original clock for %s', (raw, zone, hint, iso, precision) => {
    expect(gaycitiesBound(raw, zone, hint)).toMatchObject({ raw, iso, precision });
  });

  it.each([
    ['2027-02-29', 'America/Chicago', undefined],
    ['2027-06-12T19:00:60', 'America/Chicago', undefined],
    ['2027-06-12T00:00:00', 'America/Chicago', undefined],
    ['2027-06-12T19:00:00-06:00', 'America/Chicago', undefined],
    ['2027-06-12T19:00:00-00:00', 'UTC', undefined],
    ['2027-11-07T01:30:00', 'America/Chicago', undefined],
    ['2027-03-14T02:30:00', 'America/Chicago', undefined],
    ['2020-04-05T01:45:00', 'Australia/Lord_Howe', undefined],
    ['2020-10-04T02:15:00', 'Australia/Lord_Howe', undefined],
    ['2027-06-12T19:00:00', 'Invalid/Zone', undefined],
    ['2027-06-12T19:00:00', null, undefined],
    ['2027-06-12T19:00:00', 'America/Chicago', 'unknown'],
    ['2027-06-12 03:00:00T15:00:00', 'America/Chicago', undefined],
  ] as const)('holds uncertain or invalid %s', (raw, zone, hint) => {
    expect(gaycitiesBound(raw, zone, hint)).toBeNull();
  });

  it('orders mixed bounds by recorded local days, not a fabricated ending clock', () => {
    const start = gaycitiesBound('2027-06-12T21:00:00', 'America/Chicago')!;
    const end = gaycitiesBound('2027-06-12', 'America/Chicago')!;
    expect(start.iso > end.iso).toBe(true);
    expect(orderedGaycitiesBounds(start, end)).toBe(true);
    expect(orderedGaycitiesBounds(start, gaycitiesBound('2027-06-11', 'America/Chicago'))).toBe(false);
  });
});

const url = 'https://chicago.gaycities.com/events/123456-example';
const archiveUrl = 'https://web.archive.org/web/20150908181003id_/' + url;
const METRO: MetroInfo = {
  metroId: '7', label: 'Chicago', subdomain: 'chicago', city: 'Chicago',
  country: 'United States', countryCode: 'US', timezone: 'America/Chicago',
};
const ld = {
  '@type': 'Event', name: 'Example',
  startDate: '2027-06-12T19:00:00', endDate: '2027-06-12',
  location: { address: { addressLocality: 'Chicago', addressCountry: 'US' } },
};
const fixture = (overrides: Partial<EventDetail> = {}): EventDetail => ({
  numericId: '123456', url, subdomain: 'chicago', jsonLd: ld,
  bodyDescription: null, tagSlugs: [], fetchedAt: '2026-12-29T00:00:00Z',
  ...overrides,
});

describe('actual browser staging contract', () => {
  it('retains exact origin identity, typed local labels and both canonical bounds', () => {
    const row = normalizeGcEventWithDateEvidence(fixture(), METRO);
    expect(row).toMatchObject({
      start_date: '2027-06-13T00:00:00.000Z', end_date: '2027-06-12T00:00:00.000Z',
      timezone: 'America/Chicago',
      metadata: { source_url: url, gaycities_time_contract: {
        version: 'gaycities-bound-time:v1', source_id: '123456', source_url: url,
        start: { precision: 'minute', local_day: '2027-06-12', wall: '2027-06-12T19:00:00' },
        end: { precision: 'day', local_day: '2027-06-12', wall: null },
        archive: null,
      } },
    });
    expect(fixture().jsonLd).toEqual(ld);
  });

  it('holds mismatched source, geography and missing time evidence', () => {
    expect(publisherEventUrl('https://gaycities.com.example.org/events/123456-x', '123456')).toBeNull();
    expect(publisherEventUrl(url, '12345')).toBeNull();
    expect(normalizeGcEventWithDateEvidence(fixture({ numericId: '12345' }), METRO))
      .toEqual({ reject: 'gaycities_source_identity' });
    expect(normalizeGcEventWithDateEvidence(fixture(), { ...METRO, subdomain: 'seattle' }))
      .toEqual({ reject: 'gaycities_source_geography_conflict' });
    expect(normalizeGcEventWithDateEvidence(fixture(), null))
      .toEqual({ reject: 'gaycities_start_time_unresolved' });
    // Legacy templates carry a source country name, not modern JSON-LD ISO2.
    // Keep this fixture geographically valid so it reaches the missing-clock guard.
    const legacy = { ...ld, _legacyTemplate: true };
    expect(normalizeGcEventWithDateEvidence(fixture({ jsonLd: legacy }), METRO))
      .toEqual({ reject: 'gaycities_source_geography_conflict' });
    const legacyWithCountryName = {
      ...legacy,
      location: { address: { ...ld.location.address, addressCountry: 'United States' } },
    };
    expect(normalizeGcEventWithDateEvidence(fixture({ jsonLd: legacyWithCountryName }), METRO))
      .toEqual({ reject: 'gaycities_start_time_unresolved' });
  });

  it('captures actual archived bytes and refuses a redirected/missing capture', () => {
    const bytes = new TextEncoder().encode('<html>abc</html>');
    const capture = waybackArchiveCapture(archiveUrl, url, bytes, '123456')!;
    expect(capture).toMatchObject({ url: archiveUrl, timestamp: '20150908181003', source_url: url });
    expect(capture.html_sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(validArchiveCapture(capture, url, '123456')).toBe(true);
    expect(waybackArchiveCapture(archiveUrl.replace('example', 'other'), url, bytes, '123456')).toBeNull();
    expect(normalizeGcEventWithDateEvidence(fixture({ fromWayback: true }), METRO))
      .toEqual({ reject: 'gaycities_archive_capture_missing' });
    expect(normalizeGcEventWithDateEvidence(fixture({ fromWayback: true, archiveCapture: capture }), METRO))
      .toMatchObject({ metadata: { gaycities_time_contract: { archive: capture } } });
  });

  it('preserves genuine legacy midnight distinctly from the synthetic date-only midnight', () => {
    const html = (text: string) => `<div id="event-header"><div class="profile-top-L">Example
      <div class="subinfo">${text}</div></div></div>`;
    const explicit = parseDetailHtml(html('Saturday Jun 12, 2027 12:00am in Chicago, Illinois'), url);
    expect(explicit.jsonLd?._legacyDatePrecision).toMatchObject({ start: 'minute' });
    expect(normalizeGcEventWithDateEvidence(explicit, METRO))
      .toMatchObject({ start_date: '2027-06-12T05:00:00.000Z', metadata: {
        gaycities_time_contract: { start: { precision: 'minute' } },
      } });
    const day = parseDetailHtml(html('Saturday Jun 12, 2027 in Chicago, Illinois'), url);
    expect(day.jsonLd?._legacyDatePrecision).toMatchObject({ start: 'day' });
    expect(normalizeGcEventWithDateEvidence(day, METRO))
      .toMatchObject({ start_date: '2027-06-12T00:00:00.000Z', metadata: {
        gaycities_time_contract: { start: { precision: 'day' } },
      } });
  });
});
