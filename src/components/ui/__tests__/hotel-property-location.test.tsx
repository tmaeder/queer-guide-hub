/**
 * @vitest-environment jsdom
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { LocationAutocomplete } from '../location-autocomplete';

const town = {
  id: 'town',
  place_name: 'Example Town',
  center: [-73.45, 45.12],
  properties: { type: 'city', name: 'Example Town' },
};
const property = {
  id: 'hotel',
  place_name: 'Example Hotel, 1 First Street',
  center: [-73.41, 45.14],
  properties: { type: 'house', street: 'First Street', housenumber: '1' },
};
const response = { data: { features: [town, property] }, error: null };

beforeEach(() => invoke.mockReset());
afterEach(cleanup);

describe('hotel property address validation', () => {
  it('never offers to use the editor’s device position', () => {
    const strict = render(
      <LocationAutocomplete value="" onChange={vi.fn()} requirePropertyAddress />,
    );
    expect(screen.queryByTitle('Detect my location')).toBeNull();
    strict.unmount();
    render(<LocationAutocomplete value="" onChange={vi.fn()} />);
    expect(screen.getByTitle('Detect my location')).toBeTruthy();
  });

  it('filters settlement centers and requires an explicit property click after validation', async () => {
    invoke.mockResolvedValue(response);
    const onChange = vi.fn();
    render(
      <LocationAutocomplete value="Example Hotel" onChange={onChange} requirePropertyAddress />,
    );
    fireEvent.click(screen.getByTitle('Validate address'));
    const option = await screen.findByRole('button', { name: property.place_name });
    expect(screen.queryByRole('button', { name: town.place_name })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(option);
    expect(onChange).toHaveBeenCalledWith(
      property.place_name,
      { lat: 45.14, lng: -73.41 },
      {
        street: 'First Street',
        housenumber: '1',
      },
    );
  });

  it('does not reuse a geocoder reply for a previous input value', async () => {
    let release!: (value: unknown) => void;
    invoke.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    invoke.mockResolvedValue({ data: { features: [] }, error: null });
    const onChange = vi.fn();
    function Form() {
      const [value, setValue] = useState('Example Hotel');
      return (
        <LocationAutocomplete
          value={value}
          requirePropertyAddress
          onChange={(next, ...args) => {
            onChange(next, ...args);
            setValue(next);
          }}
        />
      );
    }
    render(<Form />);
    fireEvent.click(screen.getByTitle('Validate address'));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Another Hotel' } });
    await act(async () => {
      release(response);
    });
    expect(screen.queryByRole('button', { name: property.place_name })).toBeNull();
    expect(onChange).toHaveBeenLastCalledWith('Another Hotel');
  });

  it('discards an in-flight property lookup when the editor externally resets the address', async () => {
    let release!: (value: unknown) => void;
    invoke.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const onChange = vi.fn();
    const view = render(
      <LocationAutocomplete value="Example Hotel" onChange={onChange} requirePropertyAddress />,
    );
    fireEvent.click(screen.getByTitle('Validate address'));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    view.rerender(
      <LocationAutocomplete value="Reset Address" onChange={onChange} requirePropertyAddress />,
    );
    await act(async () => {
      release(response);
    });
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('Reset Address');
    expect(screen.queryByRole('button', { name: property.place_name })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect((screen.getByTitle('Validate address') as HTMLButtonElement).disabled).toBe(false);
  });

  it('keeps the point unvalidated if only a city was returned', async () => {
    invoke.mockResolvedValue({ data: { features: [town] }, error: null });
    const onChange = vi.fn();
    const onValidation = vi.fn();
    render(
      <LocationAutocomplete
        value="Example Town"
        onChange={onChange}
        onValidation={onValidation}
        requirePropertyAddress
      />,
    );
    fireEvent.click(screen.getByTitle('Validate address'));
    await waitFor(() => expect(onValidation).toHaveBeenCalledWith(false));
    expect(screen.queryByRole('button', { name: town.place_name })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});
