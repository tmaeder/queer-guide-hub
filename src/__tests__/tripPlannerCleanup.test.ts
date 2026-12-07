import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient }));

import { cleanupStaleTripAccounts } from '../../e2e/support/tripPlannerCleanup';

const NOW = Date.parse('2026-12-08T03:00:00Z');
const OLD = '2026-12-07T03:00:00Z';
const ID = '8a457615-b125-4134-b96e-6ca297bb9f27';
const EMAIL = 'trip-qa-owner-ce9f8f61776a@example.test';

function fakeClient(
  users: { id: string; email: string; created_at: string }[],
  username: string | null,
) {
  const alive = new Map(users.map((user) => [user.id, user]));
  const invoke = vi.fn(async () => {
    alive.delete(ID);
    return { data: { success: true }, error: null as unknown };
  });
  const deleteUser = vi.fn(async (id: string) => {
    alive.delete(id);
    return { error: null as { status: number } | null };
  });
  const client = {
    auth: {
      admin: {
        getUserById: async (id: string) =>
          alive.has(id)
            ? { data: { user: alive.get(id) }, error: null }
            : { data: { user: null }, error: { status: 404 } },
        generateLink: async () => ({
          data: { user: { id: ID }, properties: { hashed_token: 'hash' } },
          error: null,
        }),
        deleteUser,
      },
      verifyOtp: async () => ({
        data: { session: { access_token: 'member-token', user: { id: ID } } },
        error: null,
      }),
    },
    functions: { invoke },
    from: () => ({
      delete: () => ({ eq: async () => ({ error: null }) }),
      select: () => ({
        like: () => ({
          lt: async (_column: string, before: string) => ({
            data: users
              .filter((user) => Date.parse(user.created_at) < Date.parse(before))
              .map((user) => ({ user_id: user.id, email: user.email })),
            error: null,
          }),
        }),
        eq: () =>
          Object.assign(Promise.resolve({ count: 0, error: null }), {
            maybeSingle: async () => ({ data: username ? { username } : null, error: null }),
          }),
      }),
    }),
  };
  createClient.mockReturnValue(client);
  return { invoke, deleteUser };
}

describe('disposable trip account cleanup', () => {
  beforeEach(() => {
    vi.stubEnv('TRIP_E2E_PRODUCTION', '1');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('erases only stale fixture accounts, through delete-account', async () => {
    const { invoke, deleteUser } = fakeClient(
      [
        { id: ID, email: EMAIL, created_at: OLD },
        {
          id: '354d0abf-fb20-49ac-b0bd-8ff5e80ae223',
          email: 'trip-qa-viewer-ce9f8f61776a@example.test',
          created_at: '2026-12-08T02:59:00Z',
        },
        {
          id: '99be4eaa-59ca-44f2-b9db-95b8cd59120f',
          email: 'trip-qa-owner-member@queer.guide',
          created_at: OLD,
        },
      ],
      'tripqaownerce93380',
    );
    await expect(cleanupStaleTripAccounts(undefined, NOW)).resolves.toBe(1);
    expect(invoke).toHaveBeenCalledExactlyOnceWith('delete-account', {
      body: { confirmation: 'tripqaownerce93380' },
      headers: { Authorization: 'Bearer member-token' },
    });
    // A direct auth delete is refused while the account still owns R2 images.
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('confirms with the email when an earlier attempt removed the profile', async () => {
    const { invoke } = fakeClient([{ id: ID, email: EMAIL, created_at: OLD }], null);
    await cleanupStaleTripAccounts(undefined, NOW);
    expect(invoke).toHaveBeenCalledWith(
      'delete-account',
      expect.objectContaining({ body: { confirmation: EMAIL } }),
    );
  });

  it('finishes the auth delete when delete-account timed out on it', async () => {
    const { invoke, deleteUser } = fakeClient([{ id: ID, email: EMAIL, created_at: OLD }], 'x');
    invoke.mockResolvedValueOnce({ data: null as never, error: { context: { status: 500 } } });
    await expect(cleanupStaleTripAccounts(undefined, NOW)).resolves.toBe(1);
    expect(deleteUser).toHaveBeenCalledExactlyOnceWith(ID);
  });

  it('fails when the account could not be erased', async () => {
    const { invoke, deleteUser } = fakeClient([{ id: ID, email: EMAIL, created_at: OLD }], 'x');
    invoke.mockResolvedValueOnce({ data: null as never, error: { context: { status: 500 } } });
    deleteUser.mockResolvedValueOnce({ error: { status: 500 } });
    await expect(cleanupStaleTripAccounts(undefined, NOW)).rejects.toThrow(
      'Trip regression cleanup failed',
    );
  });
});
