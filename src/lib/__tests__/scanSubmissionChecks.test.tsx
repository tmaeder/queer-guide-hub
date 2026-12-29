/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@/i18n';
import {
  buildSubmissionRow,
  type FlyerScanItem,
  type FlyerScanResult,
  type VenueCandidate,
} from '@/hooks/useFlyerScan';
import {
  corroboratedVenueId,
  eventLacksLocation,
  eventStartsInPast,
} from '@/lib/scanSubmissionChecks';
import { FlyerScanResults } from '@/components/submission/FlyerScanResults';

const f = (value: unknown, confidence = 0.9) => ({ value, confidence, source: 'test' });
const berlin = { id: 'berlin', name: 'Berlin' };

const lab: VenueCandidate = {
  id: 'lab',
  name: 'Lab.Oratory',
  score: 1,
  address: 'Am Wriezener Bahnhof',
  city: 'Berlin',
  city_id: 'berlin',
  country_id: 'de',
  latitude: 52.51,
  longitude: 13.44,
};

// Shape of a rejected 2026-12-10 row: venue name only.
function gummi(partial: Partial<FlyerScanItem['matches']> = {}): FlyerScanItem {
  return {
    detected_type: 'event',
    fields: {
      title: f('Gummi'),
      start_date: f('2027-01-16T22:00:00'),
      venue_name: f('Lab-Oratory'),
    },
    matches: {
      venue_candidates: [],
      city: null,
      country: null,
      duplicates: [],
      duplicate_events: [],
      duplicate_venues: [],
      ...partial,
    },
  };
}

describe('eventLacksLocation', () => {
  it('flags the venue-name-only row that was rejected', () => {
    expect(eventLacksLocation(buildSubmissionRow(gummi()))).toBe(true);
  });
  it('accepts a city, an address, coordinates or a chosen venue', () => {
    expect(eventLacksLocation(buildSubmissionRow(gummi(), { edits: { city: 'Berlin' } }))).toBe(
      false,
    );
    expect(
      eventLacksLocation(buildSubmissionRow(gummi(), { edits: { address: 'Spitalgasse 5' } })),
    ).toBe(false);
    expect(
      eventLacksLocation(
        buildSubmissionRow(gummi({ venue_candidates: [lab] }), { selectedVenueId: 'lab' }),
      ),
    ).toBe(false);
  });
  it('a matched city now writes the city text the validator reads', () => {
    const row = buildSubmissionRow(gummi({ city: berlin }));
    expect(row.data.city).toBe('Berlin');
    expect(eventLacksLocation(row)).toBe(false);
  });
  it('ignores non-events', () => {
    const venue = { ...gummi(), detected_type: 'venue' as const };
    expect(eventLacksLocation(buildSubmissionRow(venue))).toBe(false);
  });
});

describe('eventStartsInPast', () => {
  const now = new Date('2026-12-11T12:00:00');
  it('flags a wrong-year date', () => {
    const row = buildSubmissionRow(gummi(), { edits: { start_date: '2024-12-25T22:45:00' } });
    expect(eventStartsInPast(row, now)).toBe(true);
  });
  it('accepts today and later', () => {
    expect(eventStartsInPast(buildSubmissionRow(gummi()), now)).toBe(false);
    const today = buildSubmissionRow(gummi(), { edits: { start_date: '2026-12-11T22:00:00' } });
    expect(eventStartsInPast(today, now)).toBe(false);
  });
});

describe('corroboratedVenueId', () => {
  it('pre-selects a strong match in the matched city', () => {
    expect(corroboratedVenueId(gummi({ city: berlin, venue_candidates: [lab] }))).toBe('lab');
  });
  it('never pre-selects on the name alone', () => {
    expect(corroboratedVenueId(gummi({ venue_candidates: [lab] }))).toBeUndefined();
  });
  it('refuses a namesake in another city', () => {
    const elsewhere = { ...lab, city_id: 'hamburg' };
    expect(
      corroboratedVenueId(gummi({ city: berlin, venue_candidates: [elsewhere] })),
    ).toBeUndefined();
  });
  it('refuses two strong matches', () => {
    const twin = { ...lab, id: 'twin', score: 0.96 };
    expect(
      corroboratedVenueId(gummi({ city: berlin, venue_candidates: [lab, twin] })),
    ).toBeUndefined();
  });
  it('refuses a weak match', () => {
    expect(
      corroboratedVenueId(gummi({ city: berlin, venue_candidates: [{ ...lab, score: 0.8 }] })),
    ).toBeUndefined();
  });
});

describe('FlyerScanResults pre-submit warnings', () => {
  const result = (items: FlyerScanItem[]): FlyerScanResult =>
    ({ source_file: 'agenda.png', image_url: null, items }) as unknown as FlyerScanResult;

  it('warns before submitting events that will be rejected', () => {
    render(
      <FlyerScanResults
        results={[result([gummi(), gummi()])]}
        onSubmitBatch={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.getByTestId('scan-no-location-summary').textContent).toMatch(
      /2 events have no location/,
    );
    expect(screen.getAllByText(/No location: add a city or choose a venue/)).toHaveLength(2);
  });

  it('says nothing when the venue was matched in the scanned city', () => {
    render(
      <FlyerScanResults
        results={[result([gummi({ city: berlin, venue_candidates: [lab] })])]}
        onSubmitBatch={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('scan-no-location-summary')).toBeNull();
    expect(screen.queryByTestId('scan-item-problems')).toBeNull();
  });
});
