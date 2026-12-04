import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fetchKnowledgePlaces } from '../useKnowledgePlaces';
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
