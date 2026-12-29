import { beforeEach, expect, it, vi } from 'vitest';
import { venueContentType } from '@/config/contentTypes/venue';
import type { PlannedRow, RecordData } from '../plan';

const tables: Record<string, unknown[]> = {
  countries: [
    { id: 'de', name: 'Germany', code: 'DE' },
    { id: 'us', name: 'United States', code: 'US' },
  ],
  cities: [],
};
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedFrom: (table: string) => {
    const query = {
      select: () => query,
      is: () => query,
      in: () => query,
      then: (resolve: (v: unknown) => unknown) =>
        Promise.resolve({ data: tables[table], error: null }).then(resolve),
    };
    return query;
  },
}));
import { resolveCityLinks } from '../cityLinks';

const row = (before: RecordData, patch: RecordData): PlannedRow => ({
  row: 2,
  identity: 'v',
  action: 'update',
  before,
  patch,
  issues: [],
});
beforeEach(() => {
  tables.cities = [
    { id: 'berlin', name: 'Berlin', country_id: 'de' },
    { id: 'berlin-us', name: 'Berlin', country_id: 'us' },
    { id: 'x1', name: 'Neustadt', country_id: 'de' },
    { id: 'x2', name: 'Neustadt', country_id: 'de' },
  ];
});
const hamburg = { city: 'Hamburg', city_id: 'hamburg', country: 'DE', country_id: 'de' };

it('moves the city link with an edited city, within the country', async () => {
  const r = row(hamburg, { city: 'Berlin' });
  await resolveCityLinks(venueContentType, [r]);
  expect(r.patch).toEqual({ city: 'Berlin', city_id: 'berlin' });
});
it('follows an edited country by name or code', async () => {
  const r = row(hamburg, { city: 'Berlin', country: 'United States' });
  await resolveCityLinks(venueContentType, [r]);
  expect(r.patch).toMatchObject({ city_id: 'berlin-us', country_id: 'us' });
});
it.each([
  [{ city: 'Neustadt' }, /more than once/],
  [{ city: 'Nowhere' }, /not found/],
  [{ country: 'Atlantis' }, /unknown/],
])('blocks %j instead of guessing', async (patch, message) => {
  const r = row(hamburg, patch);
  await resolveCityLinks(venueContentType, [r]);
  expect(r.action).toBe('error');
  expect(r.issues[0]).toMatch(message);
});
it('keeps an unknown city as text when no city was linked', async () => {
  const r = row(
    { city: null, city_id: null, country: 'DE', country_id: 'de' },
    { city: 'Kleindorf' },
  );
  await resolveCityLinks(venueContentType, [r]);
  expect(r).toMatchObject({ action: 'update', patch: { city: 'Kleindorf' } });
});
