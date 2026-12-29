/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

type MockResult = { data: unknown; error: { message: string } | null };

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'viewer-1' } }) }));

const state = vi.hoisted(() => ({
  results: [] as MockResult[],
  calls: [] as Array<{ table: string; chain: Array<{ method: string; args: unknown[] }> }>,
  rpc: {} as Record<string, unknown>,
  rpcCalls: [] as Array<{ fn: string; args: unknown }>,
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from(table: string) {
      const record = { table, chain: [] as Array<{ method: string; args: unknown[] }> };
      state.calls.push(record);
      const builder: unknown = new Proxy(
        {},
        {
          get(_t, prop: string) {
            if (prop === 'then') {
              return (onFulfilled: (v: MockResult) => unknown) => {
                const next = state.results.shift() ?? { data: [], error: null };
                return Promise.resolve(next).then(onFulfilled);
              };
            }
            return (...args: unknown[]) => {
              record.chain.push({ method: prop, args });
              return builder;
            };
          },
        },
      );
      return builder;
    },
    rpc(fn: string, args: unknown) {
      state.rpcCalls.push({ fn, args });
      return Promise.resolve({ data: state.rpc[fn] ?? [], error: null });
    },
  },
}));

import {
  useUserDirectoryQuery,
  defaultUserFilters,
  ageRanges,
  educationLevels,
  genderIdentities,
  parseAgeRange,
} from '../useUserDirectoryQuery';

function withResults(...r: MockResult[]) {
  state.results.push(...r);
}

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  state.results.length = 0;
  state.calls.length = 0;
  state.rpc = {};
  state.rpcCalls.length = 0;
});

describe('Static constants', () => {
  it('defaultUserFilters has expected shape', () => {
    expect(defaultUserFilters.sortBy).toBe('newest');
    expect(defaultUserFilters.ageRange).toBe('all');
  });

  it('exposes pickable lists', () => {
    expect(ageRanges.length).toBeGreaterThan(0);
    expect(educationLevels.length).toBeGreaterThan(0);
    expect(genderIdentities).toContain('Non-binary');
  });
});

describe('useUserDirectoryQuery', () => {
  function run(overrides: Partial<typeof defaultUserFilters> = {}) {
    return renderHook(
      () =>
        useUserDirectoryQuery({
          filters: { ...defaultUserFilters, ...overrides },
        }),
      { wrapper },
    );
  }

  it('queries profiles table when enabled', async () => {
    withResults({ data: [{ user_id: 'u1', display_name: 'Alice' }], error: null });
    const { result } = run();
    await waitFor(() => expect(result.current.data).toBeDefined());

    expect(result.current.data?.[0].display_name).toBe('Alice');
    expect(state.calls[0].table).toBe('profiles');
  });

  it('searches name and bio, and places only through member_ids_by_location', async () => {
    state.rpc.member_ids_by_location = ['u7', 'u8'];
    withResults({ data: [], error: null });
    run({ searchQuery: 'zurich' });
    await waitFor(() => expect(state.calls).toHaveLength(1));

    const orCall = state.calls[0].chain.find((s) => s.method === 'or');
    expect(orCall?.args[0]).toBe(
      'display_name.ilike.%zurich%,bio.ilike.%zurich%,user_id.in.(u7,u8)',
    );
    expect(state.rpcCalls.find((c) => c.fn === 'member_ids_by_location')?.args).toEqual({
      p_query: 'zurich',
    });
  });

  it('filters by place through member_ids_by_location, and shows nobody without a match', async () => {
    state.rpc.member_ids_by_location = ['u7'];
    withResults({ data: [{ user_id: 'u7' }], error: null });
    run({ location: 'Zurich' });
    await waitFor(() => expect(state.calls).toHaveLength(1));
    expect(state.calls[0].chain.find((s) => s.method === 'in')?.args).toEqual(['user_id', ['u7']]);

    state.rpc.member_ids_by_location = [];
    const { result } = run({ location: 'Berlin' });
    await waitFor(() => expect(result.current.data).toEqual([]));
  });

  it('reads no field that has its own visibility setting, and shows what member_card_details returns', async () => {
    state.rpc.member_card_details = [
      {
        user_id: 'u1',
        location: 'Zurich, Switzerland',
        gender_identity: null,
        pronouns: 'she/her',
      },
    ];
    withResults({ data: [{ user_id: 'u1' }, { user_id: 'u2' }], error: null });
    const { result } = run({ searchQuery: 'a' });
    await waitFor(() => expect(result.current.data).toBeDefined());

    expect(JSON.stringify(state.calls[0].chain)).not.toMatch(
      /location|pronouns|gender|orientation|occupation|education|website|age_range/,
    );
    const byId = Object.fromEntries(result.current.data!.map((p) => [p.user_id, p]));
    expect(byId.u1).toMatchObject({ location: 'Zurich, Switzerland', pronouns: 'she/her' });
    expect(byId.u2).toEqual({ user_id: 'u2' });
  });

  it('filters gender, occupation and education through member_ids_by_details', async () => {
    state.rpc.member_ids_by_details = ['u7'];
    withResults({ data: [{ user_id: 'u7' }], error: null });
    run({ genderIdentity: 'Non-binary', occupation: 'Nurse' });
    await waitFor(() => expect(state.calls).toHaveLength(1));
    expect(state.rpcCalls.find((c) => c.fn === 'member_ids_by_details')?.args).toEqual({
      p_gender_identity: 'Non-binary',
      p_occupation: 'Nurse',
      p_education: null,
    });
    expect(state.calls[0].chain.find((s) => s.method === 'in')?.args).toEqual(['user_id', ['u7']]);

    state.rpc.member_ids_by_details = [];
    const { result } = run({ education: 'PhD' });
    await waitFor(() => expect(result.current.data).toEqual([]));
  });

  it("ignores 'all' sentinels for ageRange/education/gender/relationship", async () => {
    withResults({ data: [], error: null });
    run({ ageRange: 'all', education: 'all', genderIdentity: 'all' });
    await waitFor(() => expect(state.calls).toHaveLength(1));

    const eqs = state.calls[0].chain.filter((s) => s.method === 'eq');
    const cols = eqs.map((e) => (e.args as [string, unknown])[0]);
    expect(cols).not.toContain('age_range');
    expect(cols).not.toContain('education');
    expect(cols).not.toContain('gender_identity');
    expect(state.rpcCalls.some((c) => c.fn === 'member_ids_by_details')).toBe(false);
  });

  it('applies boolean filters only when truthy', async () => {
    withResults({ data: [], error: null });
    run({ isBusiness: true, isVerified: false });
    await waitFor(() => expect(state.calls).toHaveLength(1));

    const eqs = state.calls[0].chain.filter((s) => s.method === 'eq');
    const cols = eqs.map((e) => (e.args as [string, unknown])[0]);
    expect(cols).toContain('is_business');
    expect(cols).not.toContain('verified_identity');
  });

  it('face photos only: matches the face result in the avatar URL, and only when asked', async () => {
    withResults({ data: [], error: null }, { data: [], error: null });
    run({ facePhotoOnly: true });
    await waitFor(() => expect(state.calls).toHaveLength(1));
    const like = state.calls[0].chain.find((s) => s.method === 'like');
    expect(like?.args).toEqual(['avatar_url', '%qg-face=1%']);

    run({ facePhotoOnly: false });
    await waitFor(() => expect(state.calls).toHaveLength(2));
    expect(state.calls[1].chain.some((s) => s.method === 'like')).toBe(false);
  });

  it.each([
    ['newest', 'created_at', false],
    ['oldest', 'created_at', true],
    ['alphabetical', 'display_name', true],
    ['match', 'created_at', false],
  ] as const)('sorts by %s → order(%s, ascending=%s)', async (sortBy, col, asc) => {
    withResults({ data: [], error: null });
    run({ sortBy });
    await waitFor(() => expect(state.calls).toHaveLength(1));
    const order = state.calls[0].chain.find((s) => s.method === 'order');
    expect(order?.args[0]).toBe(col);
    expect((order?.args[1] as { ascending: boolean }).ascending).toBe(asc);
  });

  it('never selects profiles.interests (a private mirror since 99991798139914)', async () => {
    withResults({ data: [], error: null });
    run();
    await waitFor(() => expect(state.calls).toHaveLength(1));
    const select = state.calls[0].chain.find((s) => s.method === 'select');
    expect(String(select?.args[0])).not.toMatch(/\binterests\b/);
  });

  it('throws a wrapped error when the query fails', async () => {
    // The hook configures retry: 2 with 1s delay, so we feed three failures
    // and bump waitFor timeout to outlast the retry window.
    withResults(
      { data: null, error: { message: 'rls' } },
      { data: null, error: { message: 'rls' } },
      { data: null, error: { message: 'rls' } },
    );
    const { result } = run();
    await waitFor(() => expect(result.current.isError).toBe(true), { timeout: 8000 });
    expect((result.current.error as Error).message).toMatch(/Failed to load profiles/);
  }, 10000);

  describe('useUserDirectoryQuery: ages', () => {
    it('asks member_ages for the listed members and attaches only the ages it returns', async () => {
      state.rpc.member_ages = [{ user_id: 'u1', age: 34 }];
      withResults({
        data: [
          { user_id: 'u1', display_name: 'Alice' },
          { user_id: 'u2', display_name: 'Bo' },
        ],
        error: null,
      });
      const { result } = renderHook(
        () => useUserDirectoryQuery({ filters: { ...defaultUserFilters } }),
        { wrapper },
      );
      await waitFor(() => expect(result.current.data).toBeDefined());
      const call = state.rpcCalls.find((c) => c.fn === 'member_ages');
      expect((call?.args as { p_user_ids: string[] }).p_user_ids).toEqual(
        expect.arrayContaining(['u1', 'u2']),
      );
      const byId = Object.fromEntries(result.current.data!.map((p) => [p.user_id, p]));
      expect(byId.u1.age).toBe(34);
      expect(byId.u2).not.toHaveProperty('age');
    });
  });

  describe('useUserDirectoryQuery: age filter', () => {
    it('parses the age options', () => {
      expect(parseAgeRange('26-35')).toEqual({ min: 26, max: 35 });
      expect(parseAgeRange('65+')).toEqual({ min: 65, max: null });
      expect(parseAgeRange('all')).toBeNull();
      expect(parseAgeRange('nonsense')).toBeNull();
    });

    it('filters on the real age through member_ids_by_age, never on age_range', async () => {
      state.rpc.member_ids_by_age = ['u1', 'u3'];
      withResults({ data: [{ user_id: 'u1' }, { user_id: 'u3' }], error: null });
      const { result } = renderHook(
        () => useUserDirectoryQuery({ filters: { ...defaultUserFilters, ageRange: '26-35' } }),
        { wrapper },
      );
      await waitFor(() => expect(result.current.data).toBeDefined());
      const call = state.rpcCalls.find((c) => c.fn === 'member_ids_by_age');
      expect(call?.args).toEqual({ p_min_age: 26, p_max_age: 35 });
      const chain = state.calls[0].chain;
      const inCall = chain.find((c) => c.method === 'in');
      expect(inCall?.args).toEqual(['user_id', ['u1', 'u3']]);
      expect(chain.some((c) => c.method === 'eq' && c.args[0] === 'age_range')).toBe(false);
    });

    it('returns nobody when no opted-in member is in the range', async () => {
      state.rpc.member_ids_by_age = [];
      const { result } = renderHook(
        () => useUserDirectoryQuery({ filters: { ...defaultUserFilters, ageRange: '65+' } }),
        { wrapper },
      );
      await waitFor(() => expect(result.current.data).toBeDefined());
      expect(result.current.data).toEqual([]);
    });
  });

  describe('useUserDirectoryQuery: interests', () => {
    it('narrows to member_ids_by_interests and never reads profiles.interests', async () => {
      state.rpc.member_ids_by_interests = ['u2'];
      withResults({ data: [{ user_id: 'u2' }], error: null });
      const { result } = renderHook(
        () => useUserDirectoryQuery({ filters: { ...defaultUserFilters, interests: ['tag-a'] } }),
        { wrapper },
      );
      await waitFor(() => expect(result.current.data).toBeDefined());
      const call = state.rpcCalls.find((c) => c.fn === 'member_ids_by_interests');
      expect(call?.args).toEqual({ p_tag_ids: ['tag-a'] });
      const chain = state.calls[0].chain;
      expect(chain.find((c) => c.method === 'in')?.args).toEqual(['user_id', ['u2']]);
      const select = chain.find((c) => c.method === 'select');
      expect(String(select?.args[0])).not.toMatch(/\binterests\b/);
    });

    it('returns nobody when no visible member picked them', async () => {
      state.rpc.member_ids_by_interests = [];
      const { result } = renderHook(
        () => useUserDirectoryQuery({ filters: { ...defaultUserFilters, interests: ['tag-a'] } }),
        { wrapper },
      );
      await waitFor(() => expect(result.current.data).toBeDefined());
      expect(result.current.data).toEqual([]);
    });
  });
});
