/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'editor' } }) }));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        upsert: () => chain,
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return chain;
    },
  },
}));
vi.mock('@/config/contentTypeRegistry', async () => {
  const { organizationContentType } = await import('@/config/contentTypes/organization');
  return { getContentType: () => organizationContentType };
});
import { useCMSEditor } from '../useCMSEditor';

const identity = {
  id: 'org-1',
  name: 'Support network',
  roles: ['support'],
  status: 'draft',
  updated_at: '2026-10-11T10:00:00Z',
  _locations: [],
  social: {},
  images: [],
  tags: [],
  target_groups: [],
  is_defunct: false,
};

describe('transactional organisation editor', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('allows a retry after timeout and ignores the late response', async () => {
    vi.useFakeTimers();
    try {
      let release!: (data: unknown) => void;
      rpc.mockReturnValueOnce(new Promise(resolve => { release = resolve; }))
        .mockResolvedValueOnce({ data: identity, error: null });
      const { result } = renderHook(() => useCMSEditor({ contentType: 'organizations', itemId: 'org-1' }));
      await act(async () => { await vi.advanceTimersByTimeAsync(15001); });
      expect(result.current.state.errors._load).toMatch(/timed out/i);
      await act(async () => result.current.retryLoad());
      await act(async () => release({ data: { ...identity, name: 'Stale' }, error: null }));
      expect(result.current.state.data.name).toBe(identity.name);
      expect(result.current.state.errors._load).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('accepts a website moved into social links and clears the displayed domain', async () => {
    const website = 'https://instagram.com/example';
    const social = { instagram: 'https://instagram.com/previous', instagram_2: website };
    rpc.mockImplementation(async (_name, args) => ({
      data: { ...identity, ...args.p_data, website: null, website_domain: null, social },
      error: null,
    }));
    const onSaved = vi.fn();
    const { result } = renderHook(() =>
      useCMSEditor({
        contentType: 'organizations',
        itemId: null,
        onSaved,
        initialValues: {
          name: identity.name,
          roles: ['support'],
          website,
          website_domain: 'instagram.com',
        },
      }),
    );
    await act(async () => {
      expect(await result.current.save()).toBe(true);
    });
    expect(result.current.state.errors).toEqual({});
    expect(result.current.state.data).toMatchObject({
      website: null,
      website_domain: null,
      social,
    });
    expect(onSaved).toHaveBeenCalledWith(identity.id);
  });

  it('still reports a rejected website when no social link retained the value', async () => {
    rpc.mockImplementation(async (_name, args) => ({
      data: { ...identity, ...args.p_data, website: null, social: {} },
      error: null,
    }));
    const { result } = renderHook(() =>
      useCMSEditor({
        contentType: 'organizations',
        itemId: null,
        initialValues: {
          name: identity.name,
          roles: ['support'],
          website: 'https://wikipedia.org/wiki/Example',
        },
      }),
    );
    await act(async () => {
      expect(await result.current.save()).toBe(false);
    });
    expect(result.current.state.errors.website).toContain('rejected');
  });

  it('creates an addressless identity then updates the returned ID on the next save', async () => {
    rpc.mockImplementation(async (_name, args) => ({
      data: { ...identity, ...args.p_data, updated_at: identity.updated_at },
      error: null,
    }));
    const { result } = renderHook(() =>
      useCMSEditor({
        contentType: 'organizations',
        itemId: null,
        initialValues: { name: identity.name, roles: ['support'] },
      }),
    );
    await act(async () => {
      expect(await result.current.save()).toBe(true);
    });
    expect(rpc).toHaveBeenLastCalledWith(
      'cms_organisation_save',
      expect.objectContaining({ p_id: null, p_locations: [] }),
    );
    expect(result.current.state.itemId).toBe('org-1');
    act(() => result.current.setField('description', 'Updated copy'));
    await act(async () => {
      expect(await result.current.save()).toBe(true);
    });
    expect(rpc).toHaveBeenLastCalledWith(
      'cms_organisation_save',
      expect.objectContaining({
        p_id: 'org-1',
        p_locations: null,
        p_expected_updated_at: identity.updated_at,
      }),
    );
  });

  it('loads nested locations and sends location edits in the same RPC as identity edits', async () => {
    const location = {
      id: 'branch-1',
      name: 'Example bar',
      address: 'Example Street',
      city: 'Zurich',
      country: 'Switzerland',
      category: 'bar',
      updated_at: identity.updated_at,
    };
    rpc.mockImplementation(async (_name, args) => ({
      data: {
        ...identity,
        roles: ['venue'],
        ...args.p_data,
        _locations: args.p_locations ?? [location],
        updated_at: identity.updated_at,
      },
      error: null,
    }));
    const { result } = renderHook(() =>
      useCMSEditor({ contentType: 'organizations', itemId: 'org-1' }),
    );
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    act(() =>
      result.current.setFields({
        description: 'Identity edit',
        _locations: [{ ...location, address: 'Changed Street' }],
      }),
    );
    await act(async () => {
      expect(await result.current.save()).toBe(true);
    });
    expect(rpc).toHaveBeenLastCalledWith(
      'cms_organisation_save',
      expect.objectContaining({
        p_data: expect.objectContaining({ description: 'Identity edit' }),
        p_locations: [expect.objectContaining({ id: 'branch-1', address: 'Changed Street' })],
      }),
    );
    expect(rpc.mock.calls.at(-1)?.[1].p_data).not.toHaveProperty('_locations');
  });

  describe('location edits survive a save and a reload', () => {
    const branch = {
      id: 'branch-1',
      name: 'Example club',
      address: 'Example Street 26',
      city: 'Berlin',
      country: 'DE',
      category: 'club',
      closure_status: 'open',
      updated_at: identity.updated_at,
    };
    const edit = {
      street: 'Example Street',
      house_number: '26',
      closure_status: 'permanently_closed',
      closed_on: '2025-11-01',
      closed_on_precision: 'day',
      closure_source: 'https://example.org/closed',
    };
    /** A server that stores only the columns it knows, like cms_organisation_patch(). */
    const serverKnowing = (columns: string[]) => {
      let stored: Record<string, unknown> = branch;
      rpc.mockImplementation(async (_name, args) => {
        const sent = args.p_locations?.[0] ?? {};
        for (const key of columns) if (key in sent) stored = { ...stored, [key]: sent[key] };
        return { data: { ...identity, roles: ['venue'], _locations: [stored] }, error: null };
      });
    };
    const open = async () => {
      const { result } = renderHook(() =>
        useCMSEditor({ contentType: 'organizations', itemId: 'org-1' }),
      );
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));
      return result;
    };

    it('stores address parts and a closure, and shows them again after a reload', async () => {
      serverKnowing(Object.keys(edit));
      const result = await open();
      act(() => result.current.setField('_locations', [{ ...branch, ...edit }]));
      await act(async () => {
        expect(await result.current.save()).toBe(true);
      });
      const reloaded = await open();
      expect(reloaded.current.state.data._locations).toEqual([{ ...branch, ...edit }]);
    });

    it.each(['house_number', 'closure_status', 'closed_on'])(
      'reports %s as not saved when the server drops it',
      async (dropped) => {
        serverKnowing(Object.keys(edit).filter((key) => key !== dropped));
        const result = await open();
        act(() => result.current.setField('_locations', [{ ...branch, ...edit }]));
        await act(async () => {
          expect(await result.current.save()).toBe(false);
        });
        expect(result.current.state.errors._locations).toMatch(/^Location 1: .+ was not saved\.$/);
      },
    );
  });

  it('refreshes workflow timestamps without discarding pending identity edits', async () => {
    rpc.mockResolvedValueOnce({ data: identity, error: null });
    const { result } = renderHook(() =>
      useCMSEditor({ contentType: 'organizations', itemId: 'org-1' }),
    );
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    act(() => result.current.setField('description', 'Unsaved text'));
    const published = { ...identity, status: 'active', updated_at: '2026-10-11T11:00:00Z' };
    rpc.mockResolvedValueOnce({ data: published, error: null });
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.state.data.description).toBe('Unsaved text');
    expect(result.current.state.data.status).toBe('active');
    expect(result.current.state.isDirty).toBe(true);
    rpc.mockImplementation(async (_name, args) => ({
      data: { ...published, ...args.p_data },
      error: null,
    }));
    await act(async () => {
      expect(await result.current.save()).toBe(true);
    });
    expect(rpc).toHaveBeenLastCalledWith(
      'cms_organisation_save',
      expect.objectContaining({ p_expected_updated_at: published.updated_at }),
    );
  });

  it('keeps unsaved edits when the transaction fails', async () => {
    rpc.mockResolvedValueOnce({ data: identity, error: null });
    const { result } = renderHook(() =>
      useCMSEditor({ contentType: 'organizations', itemId: 'org-1' }),
    );
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    act(() => result.current.setField('description', 'Keep this edit'));
    rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'A location was modified by someone else.' },
    });
    await act(async () => {
      expect(await result.current.save()).toBe(false);
    });
    expect(result.current.state.isDirty).toBe(true);
    expect(result.current.state.data.description).toBe('Keep this edit');
    expect(result.current.state.errors._save).toContain('modified');
  });
});
