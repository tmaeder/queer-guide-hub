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
