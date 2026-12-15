import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), timezone: vi.fn(() => 'Europe/Zurich') }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: mocks.invoke } },
}));
vi.mock('tz-lookup', () => ({ default: mocks.timezone }));
import { useLocationAutofill, type LocationMatch } from '../useLocationAutofill';

const match = (over: Partial<LocationMatch> = {}): LocationMatch => ({
  id: 'one',
  place_name: 'Teststrasse 12, Zürich, Switzerland',
  center: [8.54, 47.37],
  properties: {
    street: 'Teststrasse',
    housenumber: '12',
    city: 'Zürich',
    country: 'Switzerland',
    countrycode: 'CH',
    postcode: '8001',
  },
  ...over,
});
function mount(initial: Record<string, unknown>) {
  return renderHook(() => {
    const [value, setValue] = useState(initial);
    return { value, setValue, ...useLocationAutofill(value, setValue) };
  });
}
async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(650);
    await vi.dynamicImportSettled();
  });
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  mocks.invoke.mockResolvedValue({ data: { features: [match()] }, error: null });
});
afterEach(() => vi.useRealTimers());

it('fills country, city, postcode, timezone and coordinates from an existing address', async () => {
  const { result } = mount({
    address: 'Teststrasse 12, Zürich',
    country: 'CH',
    latitude: '',
    longitude: '',
  });
  await settle();
  expect(result.current.value).toMatchObject({
    country: 'CH',
    city: 'Zürich',
    postal_code: '8001',
    timezone: 'Europe/Zurich',
    latitude: 47.37,
    longitude: 8.54,
  });
  expect(mocks.invoke).toHaveBeenCalledOnce();
  expect(mocks.invoke.mock.calls[0][1].body.isReverseGeocode).toBe(false);
});
it('resolves missing address fields from a pin without snapping the entered coordinates', async () => {
  const { result } = mount({ latitude: 47.370123, longitude: 8.540987 });
  await settle();
  expect(mocks.invoke.mock.calls[0][1].body).toEqual({
    query: '8.540987,47.370123',
    isReverseGeocode: true,
  });
  expect(result.current.value).toMatchObject({
    address: match().place_name,
    city: 'Zürich',
    country: 'CH',
    postal_code: '8001',
    timezone: 'Europe/Zurich',
    latitude: 47.370123,
    longitude: 8.540987,
  });
});
it('fills only missing fields during initial completion and uses local timezone boundaries', async () => {
  const initial = {
    address: 'Manual address',
    country: 'CH',
    city: 'Manual city',
    postal_code: '9999',
    latitude: 47.37,
    longitude: 8.54,
  };
  const { result } = mount(initial);
  await settle();
  expect(result.current.value).toEqual({ ...initial, timezone: 'Europe/Zurich' });
  expect(mocks.invoke).not.toHaveBeenCalled();
  expect(mocks.timezone).toHaveBeenCalledWith(47.37, 8.54);
});
it('refreshes all derived location fields after address changes', async () => {
  const { result } = mount({
    address: 'Old street 1, Zürich',
    country: 'CH',
    city: 'Zürich',
    postal_code: '8000',
    timezone: 'Europe/Zurich',
    latitude: 47.3,
    longitude: 8.5,
    note: 'Keep this',
  });
  await settle();
  expect(mocks.invoke).not.toHaveBeenCalled();
  mocks.invoke.mockResolvedValue({
    data: {
      features: [
        match({
          place_name: 'New street 22, Basel',
          center: [7.59, 47.56],
          properties: {
            street: 'New street',
            housenumber: '22',
            countrycode: 'CH',
            country: 'Switzerland',
            city: 'Basel',
            postcode: '4051',
          },
        }),
      ],
    },
    error: null,
  });
  act(() => result.current.setValue((old) => ({ ...old, address: 'New street 22, Basel' })));
  await settle();
  expect(result.current.value).toMatchObject({
    city: 'Basel',
    postal_code: '4051',
    latitude: 47.56,
    longitude: 7.59,
    note: 'Keep this',
  });
});
it('refreshes the address after coordinates change', async () => {
  const { result } = mount({
    address: 'Old address',
    country: 'CH',
    city: 'Old city',
    postal_code: '8000',
    timezone: 'Europe/Zurich',
    latitude: 47.3,
    longitude: 8.5,
  });
  await settle();
  act(() =>
    result.current.setValue((old) => ({ ...old, latitude: 47.370123, longitude: 8.540987 })),
  );
  await settle();
  expect(result.current.value).toMatchObject({
    address: match().place_name,
    city: 'Zürich',
    postal_code: '8001',
    latitude: 47.370123,
    longitude: 8.540987,
  });
  expect(mocks.invoke.mock.calls[0][1].body.isReverseGeocode).toBe(true);
});
it('offers ambiguous addresses instead of choosing a different place silently', async () => {
  const second = match({ id: 'two', place_name: 'Teststrasse 12, Basel', center: [7.59, 47.56] });
  mocks.invoke.mockResolvedValue({ data: { features: [match(), second] }, error: null });
  const { result } = mount({ address: 'Teststrasse 12', country: 'CH' });
  await settle();
  expect(result.current.value).toEqual({ address: 'Teststrasse 12', country: 'CH' });
  expect(result.current.matches).toHaveLength(2);
  await act(async () => {
    await result.current.selectMatch(second);
  });
  expect(result.current.value).toMatchObject({
    address: second.place_name,
    lat: 47.56,
    lng: 7.59,
    timezone: 'Europe/Zurich',
  });
});
it('ignores a response after the address has changed again', async () => {
  let resolve: (value: unknown) => void = () => {};
  mocks.invoke.mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const { result } = mount({ address: 'Teststrasse 12, Zürich', country: 'CH' });
  await settle();
  act(() => result.current.setValue((old) => ({ ...old, address: 'New address, Geneva' })));
  await act(async () => resolve({ data: { features: [match()] }, error: null }));
  expect(result.current.value).toEqual({ address: 'New address, Geneva', country: 'CH' });
});
it('hides stale suggestions and ignores a saved selection callback after editing the address', async () => {
  const second = match({ id: 'two' });
  mocks.invoke.mockResolvedValue({ data: { features: [match(), second] }, error: null });
  const { result } = mount({ address: 'Teststrasse 12', country: 'CH' });
  await settle();
  expect(result.current.matches).toHaveLength(2);
  const select = result.current.selectMatch;
  act(() => result.current.setValue({ address: 'New address, Geneva', country: 'CH' }));
  expect(result.current.matches).toHaveLength(0);
  await act(async () => {
    await select(second);
  });
  expect(result.current.value).toEqual({ address: 'New address, Geneva', country: 'CH' });
});
it('does not fill coordinates in a country that conflicts with existing context', async () => {
  mocks.invoke.mockResolvedValue({
    data: {
      features: [
        match({
          properties: {
            street: 'Teststrasse',
            housenumber: '12',
            countrycode: 'US',
            country: 'United States',
          },
        }),
      ],
    },
    error: null,
  });
  const { result } = mount({ address: 'Teststrasse 12, Zürich', country: 'CH' });
  await settle();
  expect(result.current.value).toEqual({ address: 'Teststrasse 12, Zürich', country: 'CH' });
});
it.each(['112', '112 Apt 12'])(
  'requires a choice when house 12 does not match %s',
  async (house) => {
    const address = `Teststrasse ${house}, Zürich`;
    const { result } = mount({ address, country: 'CH' });
    await settle();
    expect(result.current.value).toEqual({ address, country: 'CH' });
    expect(result.current.matches).toHaveLength(1);
  },
);
