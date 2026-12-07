import { beforeEach, describe, expect, it, vi } from 'vitest';

const untypedRpc = vi.fn();
const untypedFrom = vi.fn();
const fetchHankyVariants = vi.fn();

vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc, untypedFrom }));
vi.mock('@/hooks/useHankySignals', () => ({ fetchHankyVariants }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null }) }));

/** from().select().in().is() — awaitable at the end; records the .in() args. */
function signalsQuery(result: { data: unknown; error: unknown }) {
  const inSpy = vi.fn();
  const chain = {
    select: () => chain,
    in: (...args: unknown[]) => {
      inSpy(...args);
      return chain;
    },
    is: () => Promise.resolve(result),
  };
  return { chain, inSpy };
}

// hankyColorMap() memoises at module level, so each test gets a fresh module.
async function load() {
  vi.resetModules();
  return (await import('../useAvatarDecor')).fetchAvatarDecorBatch;
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchHankyVariants.mockResolvedValue([
    { variantId: 'v-black', colorId: 'black' },
    { variantId: 'v-navy', colorId: 'navy' },
  ]);
});

describe('fetchAvatarDecorBatch', () => {
  it('never queries user_hanky_signals when nobody allows the pin', async () => {
    untypedRpc.mockResolvedValue({
      data: [
        { user_id: 'a', flags: ['trans'], show_hanky: false },
        { user_id: 'b', flags: null, show_hanky: false },
      ],
      error: null,
    });
    const fetchBatch = await load();
    const out = await fetchBatch(['a', 'b']);
    expect(untypedFrom).not.toHaveBeenCalled();
    expect(out.get('a')).toEqual({ flagIds: ['trans'], hanky: [] });
    expect(out.get('b')).toEqual({ flagIds: [], hanky: [] });
  });

  it('queries signals only for show_hanky members and sorts in HANKY_CODE order', async () => {
    untypedRpc.mockResolvedValue({
      data: [
        { user_id: 'a', flags: [], show_hanky: true },
        { user_id: 'b', flags: ['bi'], show_hanky: false },
      ],
      error: null,
    });
    const { chain, inSpy } = signalsQuery({
      data: [
        { user_id: 'a', variant_id: 'v-navy', side: 'left' },
        { user_id: 'a', variant_id: 'v-black', side: 'right' },
      ],
      error: null,
    });
    untypedFrom.mockReturnValue(chain);
    const fetchBatch = await load();
    const out = await fetchBatch(['a', 'b']);
    expect(untypedFrom).toHaveBeenCalledTimes(1);
    expect(untypedFrom).toHaveBeenCalledWith('user_hanky_signals');
    expect(inSpy).toHaveBeenCalledWith('user_id', ['a']);
    expect(out.get('a')!.hanky).toEqual([
      { colorId: 'black', side: 'right' },
      { colorId: 'navy', side: 'left' },
    ]);
    expect(out.get('b')).toEqual({ flagIds: ['bi'], hanky: [] });
  });

  it('keeps the flags when the signals query fails', async () => {
    untypedRpc.mockResolvedValue({
      data: [{ user_id: 'a', flags: ['trans'], show_hanky: true }],
      error: null,
    });
    untypedFrom.mockReturnValue(signalsQuery({ data: null, error: { message: 'boom' } }).chain);
    const fetchBatch = await load();
    const out = await fetchBatch(['a']);
    expect(out.get('a')).toEqual({ flagIds: ['trans'], hanky: [] });
  });

  it('rejects when avatar_decor fails', async () => {
    untypedRpc.mockResolvedValue({ data: null, error: { message: 'nope' } });
    const fetchBatch = await load();
    await expect(fetchBatch(['a'])).rejects.toThrow('nope');
  });
});
