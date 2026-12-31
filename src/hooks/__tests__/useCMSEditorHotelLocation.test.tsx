/**
 * @vitest-environment jsdom
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hotelLocationSnapshot } from '@/lib/cms/hotelLocation';

const fixture = vi.hoisted(() => {
  const original = {
    id: 'hotel-one',
    updated_at: '2026-12-29T10:00:00Z',
    name: 'Example Hotel',
    address: '1 First Street',
    city: 'Old Town',
    city_id: 'city-one',
    country_id: 'country-one',
    latitude: 45.12,
    longitude: -73.45,
    seo_indexable: true,
    safety_gated: false,
    archived_at: null,
  };
  let persisted = { ...original };
  let retainPin = false;
  const writes = vi.fn();
  const filters = vi.fn();
  const config = { id: 'hotels', tableName: 'hotels', primaryKey: 'id', fields: [], defaults: {} };
  return {
    original,
    config,
    writes,
    filters,
    load: () => ({ data: { ...persisted }, error: null }),
    reset: () => {
      persisted = { ...original };
      retainPin = false;
      writes.mockClear();
      filters.mockClear();
    },
    retainPin: () => {
      retainPin = true;
    },
    write: (patch: Record<string, unknown>) => {
      writes(patch);
      persisted = {
        ...persisted,
        ...patch,
        ...(retainPin ? { latitude: original.latitude, longitude: original.longitude } : {}),
      };
      return { data: [{ ...persisted }], error: null };
    },
  };
});

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'admin-one' } }) }));
vi.mock('@/hooks/useManagedOptions', () => ({ invalidateManagedOptions: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));
vi.mock('@/lib/cms/publication', () => ({ sidecarSeedFromRecord: () => null }));
vi.mock('@/lib/cms/zodFromFields', () => ({ validateAgainstRegistry: () => ({ ok: true }) }));
vi.mock('@/lib/cms/organisationLocations', () => ({
  validateOrganisationLocations: vi.fn(),
  unsavedLocationEdit: vi.fn(),
}));
vi.mock('@/config/contentTypeRegistry', () => ({ getContentType: () => fixture.config }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: vi.fn(), untypedFrom: vi.fn() }));
// The staff email read is its own RPC; these tests are about the pin.
vi.mock('@/lib/cms/privateEmail', () => ({
  withPrivateEmail: async (_table: string, row: Record<string, unknown>) => row,
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      const select = {
        eq: () => select,
        single: async () => fixture.load(),
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return {
        select: () => select,
        update: (patch: Record<string, unknown>) => {
          expect(table).toBe('hotels');
          const update = {
            eq: (key: string, value: unknown) => {
              fixture.filters(key, value);
              return update;
            },
            select: async () => fixture.write(patch),
          };
          return update;
        },
      };
    },
  },
}));

import { useCMSEditor } from '../useCMSEditor';

beforeEach(() => fixture.reset());

async function openHotel() {
  const view = renderHook(() =>
    useCMSEditor({ contentType: 'hotels', itemId: fixture.original.id }),
  );
  await waitFor(() => expect(view.result.current.state.isLoading).toBe(false));
  return view.result;
}

describe('hotel CMS editor pin lifecycle', () => {
  it('persists the address and both null coordinates without changing visibility or permissions', async () => {
    const result = await openHotel();
    act(() => result.current.setField('address', '12 Second Street'));
    expect(result.current.state.data).toMatchObject({ latitude: null, longitude: null });
    await act(async () => {
      expect(await result.current.save()).toBe(true);
    });
    expect(fixture.writes.mock.calls[0][0]).toEqual({
      address: '12 Second Street',
      latitude: null,
      longitude: null,
      updated_at: expect.any(String),
    });
    expect(fixture.filters).toHaveBeenCalledWith('updated_at', fixture.original.updated_at);
    expect(result.current.state.originalData).toMatchObject({
      latitude: null,
      longitude: null,
      seo_indexable: true,
      safety_gated: false,
      archived_at: null,
    });
    expect(result.current.state.isDirty).toBe(false);
  });

  it('clears the pin when the city alone changes, resets to the saved record, and preserves no-op selections', async () => {
    const result = await openHotel();
    act(() => result.current.setFields({ city: 'New Town', city_id: 'city-two' }));
    expect(result.current.state.data).toMatchObject({ latitude: null, longitude: null });
    act(() => result.current.reset());
    expect(result.current.state.data).toEqual(fixture.original);
    expect(result.current.state.isDirty).toBe(false);
    act(() => result.current.setFields({ city: 'Old Town', city_id: 'city-one' }));
    expect(result.current.state.data).toEqual(fixture.original);
    expect(result.current.state.isDirty).toBe(false);
  });

  it('retains a new explicit property point but drops a later stale resolver result', async () => {
    const result = await openHotel();
    act(() =>
      result.current.setFields(
        { address: '12 Second Street', latitude: 46.12, longitude: -74.1 },
        { validatedHotelPosition: true },
      ),
    );
    expect(result.current.state.data).toMatchObject({ latitude: 46.12, longitude: -74.1 });
    const expectedValues = hotelLocationSnapshot(result.current.state.data);
    act(() => result.current.setField('city', 'New Town'));
    act(() =>
      result.current.setFields(
        { city_id: 'stale-city', latitude: 46.12, longitude: -74.1 },
        { expectedValues, validatedHotelPosition: true },
      ),
    );
    expect(result.current.state.data).toMatchObject({
      city: 'New Town',
      city_id: fixture.original.city_id,
      latitude: null,
      longitude: null,
    });
  });

  it('does not claim that the old pin was cleared if the server returns it', async () => {
    fixture.retainPin();
    const result = await openHotel();
    act(() => result.current.setField('address', '12 Second Street'));
    await act(async () => {
      expect(await result.current.save()).toBe(false);
    });
    expect(result.current.state.data).toMatchObject({
      latitude: fixture.original.latitude,
      longitude: fixture.original.longitude,
    });
    expect(result.current.state.errors._save).toContain('latitude, longitude');
  });

  it('does not submit coordinates on an unrelated hotel correction', async () => {
    const result = await openHotel();
    act(() => result.current.setField('name', 'Renamed Hotel'));
    await act(async () => {
      expect(await result.current.save()).toBe(true);
    });
    expect(fixture.writes.mock.calls[0][0]).toEqual({
      name: 'Renamed Hotel',
      updated_at: expect.any(String),
    });
  });
});
