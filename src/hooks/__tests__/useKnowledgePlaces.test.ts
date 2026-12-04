import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  fetchKnowledgePlaces,
  useKnowledgeCountries,
  useKnowledgePlaces,
} from '../useKnowledgePlaces';
import { renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
const { range, from, select, is, order } = vi.hoisted(() => ({
  range: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  is: vi.fn(),
  order: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from } }));
beforeEach(() => {
  const chain = { select, is, order, range };
  from.mockImplementation(() => chain);
  select.mockReturnValue(chain);
  is.mockReturnValue(chain);
  order.mockReturnValue(chain);
  range.mockReset();
});
describe('Knowledge places public fetch', () => {
  it('reads city pages concurrently within a fixed bound and returns every row in page order', async () => {
    let active = 0;
    let maximum = 0;
    from.mockImplementation((table) => ({
      select: () => ({
        is: () => ({
          order: () => ({
            range: async (offset: number) => {
              if (table !== 'cities') return { data: [], error: null };
              active++;
              maximum = Math.max(maximum, active);
              await new Promise((resolve) => setTimeout(resolve, 1));
              active--;
              const length = offset < 5000 ? 1000 : offset === 5000 ? 3 : 0;
              return {
                data: Array.from({ length }, (_, index) => ({ id: String(offset + index) })),
                error: null,
              };
            },
          }),
        }),
      }),
    }));
    const result = await fetchKnowledgePlaces();
    expect(maximum).toBe(4);
    expect(result.cities.map((city) => city.id)).toEqual(
      Array.from({ length: 5003 }, (_, index) => String(index)),
    );
  });
  it('shares one country request and exposes it before the complete city catalogue resolves', async () => {
    let finishCities!: (value: { data: never[]; error: null }) => void;
    const cityPage = new Promise<{ data: never[]; error: null }>((resolve) => {
      finishCities = resolve;
    });
    from.mockImplementation((table) => ({
      select: () => ({
        is: () => ({
          order: () => ({
            range: () =>
              table === 'cities'
                ? cityPage
                : Promise.resolve({
                    data: table === 'countries' ? [{ id: 'ch', name: 'Switzerland' }] : [],
                    error: null,
                  }),
          }),
        }),
      }),
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children);
    const { result, unmount } = renderHook(
      () => ({ preview: useKnowledgeCountries(), complete: useKnowledgePlaces() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.preview.isSuccess).toBe(true));
    expect(result.current.complete.isPending).toBe(true);
    expect(result.current.preview.data?.[0].name).toBe('Switzerland');
    finishCities({ data: [], error: null });
    await waitFor(() => expect(result.current.complete.isSuccess).toBe(true));
    expect(from.mock.calls.filter(([table]) => table === 'countries')).toHaveLength(1);
    unmount();
    client.clear();
  });
  it('reads beyond the API page cap for every entity, with stable ordering and duplicate exclusion', async () => {
    range.mockImplementation(async (offset: number) => ({
      data:
        offset === 0
          ? Array.from({ length: 1000 }, (_, i) => ({ id: String(i) }))
          : [{ id: 'last' }],
      error: null,
    }));
    const result = await fetchKnowledgePlaces();
    for (const rows of Object.values(result)) expect(rows).toHaveLength(1001);
    expect(range).toHaveBeenCalledWith(1000, 1999);
    expect(is).toHaveBeenCalledWith('duplicate_of_id', null);
    expect(order).toHaveBeenCalledWith('id');
    expect(from.mock.calls.map((c) => c[0])).toEqual(
      expect.arrayContaining(['countries', 'cities', 'queer_villages']),
    );
  });
  it('rejects failed pages instead of returning incomplete totals', async () => {
    range.mockResolvedValue({ data: null, error: new Error('unavailable') });
    await expect(fetchKnowledgePlaces()).rejects.toThrow('unavailable');
  });
});
