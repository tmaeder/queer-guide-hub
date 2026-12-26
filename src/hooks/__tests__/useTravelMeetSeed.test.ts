/** @vitest-environment jsdom */
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTravelMeetSeed } from '../useTravelMeet';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
}));

vi.mock('@tanstack/react-query', () => ({
  useQuery: mocks.query,
  useMutation: vi.fn(),
  useQueryClient: vi.fn(),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/hooks/useTrackEvent', () => ({ useTrackEvent: vi.fn() }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: mocks.from },
}));

beforeEach(() => {
  vi.clearAllMocks();
  const builder = {
    select: mocks.select,
    eq: mocks.eq,
    maybeSingle: mocks.maybeSingle,
  };
  mocks.from.mockReturnValue(builder);
  mocks.select.mockReturnValue(builder);
  mocks.eq.mockReturnValue(builder);
});

describe('event-ID-only Meet seed', () => {
  it('selects the event timezone and seeds the venue-local calendar dates', async () => {
    mocks.maybeSingle
      .mockResolvedValueOnce({
        data: {
          title: 'Dawn launch',
          city_id: 'wellington',
          start_date: '2027-03-04T17:00:00Z',
          end_date: '2027-03-04T18:00:00Z',
          timezone: 'Pacific/Auckland',
          date_status: 'confirmed',
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          id: 'wellington',
          name: 'Wellington',
          country_id: 'nz',
          timezone: 'Pacific/Auckland',
          countries: { name: 'New Zealand', code: 'NZ' },
        },
        error: null,
      });
    renderHook(() =>
      useTravelMeetSeed({
        eventId: 'dawn',
        cityId: '',
        tripId: '',
        start: '',
        end: '',
        activity: '',
      }),
    );
    const query = mocks.query.mock.calls[0][0];
    expect(query.enabled).toBe(true);
    expect(await query.queryFn()).toMatchObject({
      start: '2027-03-05',
      end: '2027-03-05',
      title: 'Dawn launch',
    });
    expect(mocks.select).toHaveBeenCalledWith(expect.stringContaining('timezone'));
    expect(mocks.eq).toHaveBeenCalledWith('is_public', true);
    expect(mocks.eq).toHaveBeenCalledWith('status', 'active');
  });
});
