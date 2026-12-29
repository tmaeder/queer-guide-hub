/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { eventContentType } from '@/config/contentTypes/event';

const { listFromWhere } = vi.hoisted(() => ({ listFromWhere: vi.fn() }));
vi.mock('@/hooks/usePageFetchers', () => ({ listFromWhere }));

import { VenueAutocompleteField } from '../VenueAutocompleteField';

const field = eventContentType.fields.find((f) => f.name === 'venue_name')!;
const ennis = {
  id: 'hotel',
  name: 'Treacys West County Hotel',
  address: 'Limerick Road, Ennis, V95 C9CT',
  city: 'Ennis',
  country: 'IE',
  city_id: 'ennis',
  country_id: 'ie',
  postal_code: 'V95 C9CT',
  latitude: null,
  longitude: null,
};
const dublin = {
  venue_id: null,
  venue_name: 'Dublin venue',
  address: 'Parnell Square, Dublin',
  city: 'Dublin',
  city_id: 'dublin',
  postal_code: 'D01 P5P5',
  latitude: 53.3498,
  longitude: -6.2603,
};

async function pick(venue: object, values: object) {
  listFromWhere.mockResolvedValue([venue]);
  const setFields = vi.fn();
  render(
    <VenueAutocompleteField
      field={field}
      value=""
      onChange={vi.fn()}
      setFields={setFields}
      allValues={values as Record<string, unknown>}
    />,
  );
  fireEvent.click(screen.getByRole('combobox'));
  fireEvent.click(await screen.findByText((venue as { name: string }).name));
  return setFields.mock.calls[0][0] as Record<string, unknown>;
}

describe('VenueAutocompleteField', () => {
  beforeEach(() => vi.clearAllMocks());

  it('excludes merged venue aliases before the result limit and never links them', async () => {
    const alias = {
      ...ennis,
      id: 'merged-alias',
      address: 'Old alias address',
      duplicate_of_id: ennis.id,
    };
    const canonical = { ...ennis, duplicate_of_id: null };
    listFromWhere.mockResolvedValue([alias, canonical]);
    const setFields = vi.fn();
    render(
      <VenueAutocompleteField
        field={field}
        value=""
        onChange={vi.fn()}
        setFields={setFields}
        allValues={{ city_id: 'ennis' }}
      />,
    );
    fireEvent.click(screen.getByRole('combobox'));
    const option = await screen.findByText(ennis.name);
    expect(listFromWhere).toHaveBeenCalledWith(
      'venues',
      expect.stringContaining('duplicate_of_id'),
      expect.arrayContaining([
        { col: 'duplicate_of_id', val: null, op: 'is' },
        { col: 'city_id', val: 'ennis' },
      ]),
      expect.objectContaining({ limit: 20 }),
    );
    expect(screen.queryByText('Old alias address')).not.toBeInTheDocument();
    fireEvent.click(option);
    expect(setFields).toHaveBeenCalledWith(expect.objectContaining({ venue_id: ennis.id }));
  });

  it('drops the Dublin position and takes the postcode when the event moves to Ennis', async () => {
    expect(await pick(ennis, dublin)).toMatchObject({
      venue_id: 'hotel',
      city_id: 'ennis',
      postal_code: 'V95 C9CT',
      latitude: null,
      longitude: null,
    });
  });

  it('clears an old postcode the new venue cannot replace', async () => {
    const updates = await pick({ ...ennis, postal_code: null }, dublin);
    expect(updates.postal_code).toBeNull();
  });

  it('keeps position and postcode when the same place is linked or picked again', async () => {
    const known = { latitude: 52.83, longitude: -8.99, postal_code: 'V95 C9CT' };
    const bare = { ...ennis, postal_code: null };
    for (const values of [
      { ...known, venue_id: 'hotel', city_id: 'ennis' },
      { ...known, venue_id: null, city_id: 'ennis', address: 'Limerick Road, Ennis' },
      { ...known, venue_id: null, city_id: 'ennis', venue_name: 'Treacys West County Hotel' },
    ]) {
      const updates = await pick(bare, values);
      expect(updates).toHaveProperty('venue_id', 'hotel');
      expect(updates).not.toHaveProperty('latitude');
      expect(updates).not.toHaveProperty('postal_code');
      document.body.innerHTML = '';
    }
  });

  it('takes the position of a venue that has one', async () => {
    const updates = await pick({ ...ennis, latitude: 52.83, longitude: -8.99 }, dublin);
    expect(updates).toMatchObject({ latitude: 52.83, longitude: -8.99 });
  });
});
