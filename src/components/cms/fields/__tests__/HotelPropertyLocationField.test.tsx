/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { AddressComponents } from '@/components/ui/location-autocomplete';
import type { FieldConfig } from '@/types/cms';

const { resolveAddress } = vi.hoisted(() => ({ resolveAddress: vi.fn() }));
type AddressChange = (
  address: string,
  coordinates?: { lat: number; lng: number },
  components?: AddressComponents,
) => Promise<void>;
let captured: AddressChange;
vi.mock('@/hooks/useAddressResolver', () => ({ useAddressResolver: () => ({ resolveAddress }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/components/ui/location-autocomplete', () => ({
  LocationAutocomplete: ({
    onChange,
    requirePropertyAddress,
  }: {
    onChange: AddressChange;
    requirePropertyAddress: boolean;
  }) => {
    expect(requirePropertyAddress).toBe(true);
    captured = onChange;
    return null;
  },
}));

import { LocationField } from '../LocationField';

const field: FieldConfig = {
  name: 'address',
  label: 'Address',
  type: 'location',
  group: 'location',
  requirePropertyAddress: true,
  relatedFields: {
    city: 'city',
    city_id: 'city_id',
    country: 'country',
    country_id: 'country_id',
    latitude: 'latitude',
    longitude: 'longitude',
  },
};
const saved = {
  id: 'hotel-one',
  updated_at: 'version-one',
  address: 'Old Address',
  city: 'Old Town',
  city_id: 'city-one',
  country: 'Country',
  country_id: 'country-one',
  latitude: 40.1,
  longitude: -70.1,
};

beforeEach(() => resolveAddress.mockReset());
afterEach(cleanup);

describe('hotel address field', () => {
  it('writes the chosen property point atomically and binds a later canonical resolver to that snapshot', async () => {
    resolveAddress.mockResolvedValue({
      city_id: 'city-two',
      country_id: 'country-one',
      city_name: 'New Town',
    });
    const setFields = vi.fn();
    const onChange = vi.fn();
    render(
      <LocationField
        field={field}
        value={saved.address}
        allValues={saved}
        onChange={onChange}
        setFields={setFields}
      />,
    );
    await captured(
      'New Address',
      { lat: 41.1, lng: -71.1 },
      { city: 'New Town', country: 'Country' },
    );
    expect(onChange).not.toHaveBeenCalled();
    expect(setFields).toHaveBeenNthCalledWith(
      1,
      {
        address: 'New Address',
        city: 'New Town',
        country: 'Country',
        latitude: 41.1,
        longitude: -71.1,
      },
      { validatedHotelPosition: true },
    );
    expect(setFields).toHaveBeenNthCalledWith(
      2,
      {
        city_id: 'city-two',
        country_id: 'country-one',
        city: 'New Town',
        latitude: 41.1,
        longitude: -71.1,
      },
      {
        expectedValues: expect.objectContaining({
          id: saved.id,
          updated_at: saved.updated_at,
          address: 'New Address',
          city: 'New Town',
          latitude: 41.1,
          longitude: -71.1,
        }),
        validatedHotelPosition: true,
      },
    );
  });

  it('clears the old point on a free-text correction without resolving anything from the device', async () => {
    const setFields = vi.fn();
    render(
      <LocationField
        field={field}
        value={saved.address}
        allValues={saved}
        onChange={vi.fn()}
        setFields={setFields}
      />,
    );
    await captured('New Address');
    expect(setFields).toHaveBeenCalledWith(
      {
        address: 'New Address',
        latitude: null,
        longitude: null,
      },
      { validatedHotelPosition: false },
    );
    expect(resolveAddress).not.toHaveBeenCalled();
  });
});
