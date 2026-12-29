/**
 * @vitest-environment jsdom
 *
 * The address field fills the structured street + number from a picked
 * suggestion and clears them when the address is typed by hand, so a stale
 * street can never be shown in place of a new free-text address.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import type { AddressComponents } from '@/components/ui/location-autocomplete';

type OnChange = (
  address: string,
  coordinates?: { lat: number; lng: number },
  components?: AddressComponents,
) => void;

let captured: OnChange | null = null;

vi.mock('@/hooks/useAddressResolver', () => ({
  useAddressResolver: () => ({ resolveAddress: vi.fn().mockResolvedValue(null) }),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: vi.fn() } }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock('@/components/ui/location-autocomplete', () => ({
  LocationAutocomplete: ({ onChange }: { onChange: OnChange }) => {
    captured = onChange;
    return null;
  },
}));

import { LocationField } from '../LocationField';

const field = {
  name: 'address',
  label: 'Address',
  type: 'location',
  relatedFields: { street: 'street', house_number: 'house_number', postal_code: 'postal_code' },
} as never;

describe('LocationField structured street', () => {
  beforeEach(() => {
    captured = null;
  });

  it('fills street and house number from a picked suggestion', async () => {
    const setFields = vi.fn();
    render(<LocationField field={field} value="" onChange={vi.fn()} setFields={setFields} />);
    await captured!('Konradstrasse 1, 8005 Zürich', undefined, {
      street: 'Konradstrasse',
      housenumber: '1',
      postcode: '8005',
    });
    expect(setFields).toHaveBeenCalledWith(
      expect.objectContaining({ street: 'Konradstrasse', house_number: '1', postal_code: '8005' }),
    );
  });

  it('clears the number when the picked suggestion has none', async () => {
    const setFields = vi.fn();
    render(<LocationField field={field} value="" onChange={vi.fn()} setFields={setFields} />);
    await captured!('Mehringdamm, Berlin', undefined, { street: 'Mehringdamm' });
    expect(setFields).toHaveBeenCalledWith(
      expect.objectContaining({ street: 'Mehringdamm', house_number: null }),
    );
  });

  it('clears street and number when the address is typed by hand', async () => {
    const setFields = vi.fn();
    render(<LocationField field={field} value="" onChange={vi.fn()} setFields={setFields} />);
    await captured!('Somewhere 5');
    expect(setFields).toHaveBeenCalledWith({ street: null, house_number: null });
  });

  it('touches nothing on fields without structured parts', async () => {
    const setFields = vi.fn();
    const plain = {
      name: 'address',
      label: 'Address',
      type: 'location',
      relatedFields: { city: 'city' },
    } as never;
    render(<LocationField field={plain} value="" onChange={vi.fn()} setFields={setFields} />);
    await captured!('Somewhere 5');
    expect(setFields).not.toHaveBeenCalled();
  });
});

describe('LocationField event address coordinates', () => {
  const eventAddress = {
    name: 'address',
    label: 'Address',
    type: 'location',
    clearCoordinatesOnAddressChange: true,
    relatedFields: { latitude: 'latitude', longitude: 'longitude', city: 'city' },
  } as never;

  beforeEach(() => {
    captured = null;
  });

  it('clears both old coordinates when a different street address is manually entered', async () => {
    const setFields = vi.fn();
    render(
      <LocationField
        field={eventAddress}
        value="1300 SE Stark Street"
        onChange={vi.fn()}
        setFields={setFields}
      />,
    );
    await captured!('635 N Killingsworth Court');
    expect(setFields).toHaveBeenCalledWith({ latitude: null, longitude: null });
  });

  it('preserves a position on a no-op address callback', async () => {
    const setFields = vi.fn();
    render(
      <LocationField
        field={eventAddress}
        value="635 N Killingsworth Court"
        onChange={vi.fn()}
        setFields={setFields}
      />,
    );
    await captured!(' 635 N Killingsworth Court ');
    expect(setFields).not.toHaveBeenCalled();
  });

  it('uses the newly validated coordinate pair instead of clearing it', async () => {
    const setFields = vi.fn();
    render(
      <LocationField
        field={eventAddress}
        value="1300 SE Stark Street"
        onChange={vi.fn()}
        setFields={setFields}
      />,
    );
    await captured!('635 N Killingsworth Court', { lat: 45.562, lng: -122.674 });
    expect(setFields).toHaveBeenCalledWith({ latitude: 45.562, longitude: -122.674 });
  });

  it('leaves non-opted-in location fields unchanged', async () => {
    const setFields = vi.fn();
    const genericAddress = {
      name: 'address',
      label: 'Address',
      type: 'location',
      relatedFields: { latitude: 'latitude', longitude: 'longitude' },
    } as never;
    render(
      <LocationField
        field={genericAddress}
        value="Old address"
        onChange={vi.fn()}
        setFields={setFields}
      />,
    );
    await captured!('Changed address');
    expect(setFields).not.toHaveBeenCalled();
  });
});
