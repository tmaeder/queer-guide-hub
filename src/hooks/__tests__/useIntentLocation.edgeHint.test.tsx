import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useIntentLocation } from '../useIntentLocation';
import { EDGE_REGION_META } from '@/lib/edgeRegionHint';

const { from, visitor } = vi.hoisted(() => ({
  from: vi.fn(),
  visitor: { location: null as null | { city: string; country: string }, loading: true },
}));
vi.mock('@/hooks/useUserTravelPreferences', () => ({
  useUserTravelPreferences: () => ({ data: null, isLoading: false }),
}));
vi.mock('@/hooks/regionOverride', () => ({
  REGION_EVENT: 'test-region-change',
  readOverride: () => null,
  useCityIdentity: () => ({ data: null, isLoading: false }),
}));
vi.mock('@/hooks/useVisitorLocation', () => ({ useVisitorLocation: () => visitor }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from } }));

function setHint(content: string) {
  const meta = document.createElement('meta');
  meta.name = EDGE_REGION_META;
  meta.content = content;
  document.head.appendChild(meta);
}

afterEach(() => {
  document.head.querySelectorAll(`meta[name="${EDGE_REGION_META}"]`).forEach((m) => m.remove());
  from.mockReset();
});

const HINT = {
  cityId: 'c-berlin',
  citySlug: 'berlin',
  cityName: 'Berlin',
  countryCode: 'DE',
  countryId: 'de',
  inferred: true,
};

describe('edge region hint', () => {
  it('answers the IP rung without waiting for /api/geo or querying', async () => {
    setHint(JSON.stringify(HINT));
    // Geo is still loading: without the hint the rung would wait for it.
    const { result } = renderHook(() => useIntentLocation(null, { ipOnly: true }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject(HINT);
    expect(from).not.toHaveBeenCalled();
  });

  it('never overrides an explicit city in the URL', async () => {
    setHint(JSON.stringify(HINT));
    from.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              id: 'c-zh',
              name: 'Zürich',
              slug: 'zurich',
              countries: { id: 'ch', code: 'CH' },
            },
          }),
        }),
      }),
    });
    const { result } = renderHook(() => useIntentLocation('zurich'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject({ citySlug: 'zurich', inferred: false });
  });

  it('ignores a malformed hint and keeps waiting for geo', async () => {
    setHint('{"cityId":"x"}');
    const { result } = renderHook(() => useIntentLocation(null, { ipOnly: true }));
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.loading).toBe(true);
  });
});
