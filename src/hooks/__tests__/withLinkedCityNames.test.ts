import { describe, expect, it, vi } from 'vitest';

const inMock = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: () => ({ select: () => ({ in: inMock }) }) },
}));

import { withLinkedCityNames } from '../withLinkedCityNames';

describe('withLinkedCityNames', () => {
  it('replaces stored text with the linked city name, keeps unlinked rows', async () => {
    inMock.mockResolvedValueOnce({ data: [{ id: 'z', name: 'Zurich' }], error: null });
    const out = await withLinkedCityNames([
      { city: 'Zürich', city_id: 'z' },
      { city: 'Somewhere', city_id: null },
      { city: 'Gone', city_id: 'missing' },
    ]);
    expect(out.map((r) => r.city)).toEqual(['Zurich', 'Somewhere', 'Gone']);
  });

  it('keeps stored text when the lookup fails', async () => {
    inMock.mockResolvedValueOnce({ data: null, error: new Error('down') });
    const out = await withLinkedCityNames([{ city: 'Zürich', city_id: 'z' }]);
    expect(out[0].city).toBe('Zürich');
  });
});
