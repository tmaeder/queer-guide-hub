import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fetchKnowledgePlacePhotos,
  useKnowledgePlacePhotos,
  getPlacePhotoBatch,
} from '../useKnowledgePlacePhotos';

const { from, select, inIds, is } = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  inIds: vi.fn(),
  is: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from } }));
beforeEach(() => {
  vi.clearAllMocks();
  const chain = { select, in: inIds, is };
  from.mockReturnValue(chain);
  select.mockReturnValue(chain);
  inIds.mockReturnValue(chain);
  is.mockResolvedValue({
    data: [{ id: 'a', image_url: 'https://example.com/a.jpg' }],
    error: null,
  });
});

describe('Optional Places photography', () => {
  it('gives every displayed card its bounded shared batch, including later pagination', () => {
    const ids = Array.from({ length: 72 }, (_, index) => `city-${index}`);
    for (let index = 0; index < ids.length; index++) {
      const batch = getPlacePhotoBatch(ids, index);
      expect(batch).toContain(ids[index]);
      expect(batch).toHaveLength(12);
      expect(batch).toEqual(getPlacePhotoBatch(ids, Math.floor(index / 12) * 12));
    }
    expect(getPlacePhotoBatch(ids.slice(0, 7), 6)).toEqual(ids.slice(0, 7));
  });
  it('caps photo queries and uses only columns each entity actually has', async () => {
    const ids = Array.from({ length: 15 }, (_, index) => `city-${index}`);
    await fetchKnowledgePlacePhotos('cities', ids);
    expect(inIds).toHaveBeenCalledWith('id', ids.slice(0, 12));
    expect(select).toHaveBeenLastCalledWith(
      'id,image_url,curated_image_url,image_flagged,image_metadata',
    );
    await fetchKnowledgePlacePhotos('queer_villages', ['v']);
    expect(select).toHaveBeenLastCalledWith('id,image_url,image_metadata');
    expect(is).toHaveBeenCalledWith('duplicate_of_id', null);
    from.mockClear();
    await expect(fetchKnowledgePlacePhotos('cities', [])).resolves.toEqual([]);
    expect(from).not.toHaveBeenCalled();
  });
  it('shares one city batch across three tiles and isolates a different country selection', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children);
    const view = renderHook(
      ({ ids }) => [
        useKnowledgePlacePhotos('cities', ids),
        useKnowledgePlacePhotos('cities', ids),
        useKnowledgePlacePhotos('cities', ids),
      ],
      { wrapper, initialProps: { ids: ['a', 'b', 'c'] } },
    );
    await waitFor(() => expect(view.result.current.every((query) => query.isSuccess)).toBe(true));
    expect(from).toHaveBeenCalledTimes(1);
    is.mockResolvedValue({ data: [{ id: 'other' }], error: null });
    view.rerender({ ids: ['other'] });
    await waitFor(() => expect(view.result.current[0].data?.[0].id).toBe('other'));
    expect(from).toHaveBeenCalledTimes(2);
    view.unmount();
    client.clear();
  });
  it('surfaces photo errors without retrying optional media requests', async () => {
    is.mockResolvedValue({ data: null, error: new Error('photo unavailable') });
    await expect(fetchKnowledgePlacePhotos('cities', ['a'])).rejects.toThrow('photo unavailable');
  });
});
