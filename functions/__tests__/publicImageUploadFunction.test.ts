/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({
  handler: null as null | ((req: Request) => Promise<Response>),
  user: 'user-1' as string | null,
  owned: null as null | { url: string; owner_id: string },
  writes: vi.fn(),
  removed: vi.fn(),
  mirrored: vi.fn(),
  deleted: vi.fn(),
  admin: vi.fn(),
}));
vi.mock('../../supabase/functions/_shared/supabase-client.ts', () => ({
  getServiceClient: () => ({
    auth: { getUser: async () => ({ data: { user: state.user ? { id: state.user } : null } }) },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: state.owned, error: null }) }),
      }),
      upsert: state.writes,
      delete: () => ({ eq: state.removed }),
    }),
  }),
  hasInternalSecret: () => false,
  requireAdmin: (...args: unknown[]) => state.admin(...args),
  corsResponse: () => new Response(null, { status: 204 }),
  jsonResponse: (data: unknown, status = 200) => new Response(JSON.stringify(data), { status }),
  errorResponse: (error: string, status = 400) =>
    new Response(JSON.stringify({ error }), { status }),
}));
vi.mock('../../supabase/functions/_shared/logo-mirror.ts', () => ({
  logoMirrorConfigured: () => true,
  mirrorImageToR2: (...args: unknown[]) => state.mirrored(...args),
}));
vi.mock('../../supabase/functions/_shared/public-image-r2.ts', () => ({
  deleteR2Image: (...args: unknown[]) => state.deleted(...args),
}));
const post = (body: unknown) =>
  state.handler!(
    new Request('https://example.test', {
      method: 'POST',
      headers: { Authorization: 'Bearer test' },
      body: JSON.stringify(body),
    }),
  );
beforeEach(async () => {
  vi.stubGlobal('Deno', {
    serve: (handler: typeof state.handler) => {
      state.handler = handler;
    },
  });
  state.user = 'user-1';
  state.owned = null;
  state.mirrored.mockReset().mockResolvedValue('https://img.queer.guide/avatars-user-1/abc.webp');
  state.writes.mockReset().mockResolvedValue({ error: null });
  state.removed.mockReset().mockResolvedValue({ error: null });
  state.deleted.mockReset().mockResolvedValue(undefined);
  state.admin.mockReset().mockResolvedValue(new Response('Forbidden', { status: 403 }));
  vi.resetModules();
  // Keep Deno modules outside the Pages TypeScript project; Vitest loads them at runtime.
  const entrypoint = '../../supabase/functions/upload-image-r2/index.ts';
  await import(entrypoint);
});
afterEach(() => vi.unstubAllGlobals());
describe('public R2 upload authorization', () => {
  it('requires an authenticated user, not just an anonymous project key', async () => {
    state.user = null;
    expect((await post({ prefix: 'avatars', base64: btoa('x'.repeat(100)) })).status).toBe(401);
    expect(state.mirrored).not.toHaveBeenCalled();
  });
  it('namespaces uploads per owner and records ownership', async () => {
    expect(
      (await post({ prefix: 'avatars', base64: btoa('x'.repeat(100)), contentType: 'image/webp' }))
        .status,
    ).toBe(200);
    expect(state.mirrored.mock.calls[0][2]).toMatch(/^avatars-user-1-[a-f0-9-]{36}$/);
    expect(state.writes).toHaveBeenCalledWith(
      { url: 'https://img.queer.guide/avatars-user-1/abc.webp', owner_id: 'user-1' },
      { onConflict: 'url' },
    );
  });
  it('rejects private namespaces and script-capable image documents', async () => {
    expect((await post({ prefix: 'trip-photos', base64: btoa('x'.repeat(100)) })).status).toBe(400);
    expect(
      (
        await post({
          prefix: 'avatars',
          base64: btoa('x'.repeat(100)),
          contentType: 'image/svg+xml',
        })
      ).status,
    ).toBe(400);
    expect(state.mirrored).not.toHaveBeenCalled();
  });
  it('does not let another member delete an upload', async () => {
    state.owned = { url: 'https://img.queer.guide/avatars-other/abc.webp', owner_id: 'other' };
    expect((await post({ action: 'delete', url: state.owned.url })).status).toBe(403);
    expect(state.deleted).not.toHaveBeenCalled();
  });
  it('allows the owner to remove bytes before removing the ownership record', async () => {
    state.owned = { url: 'https://img.queer.guide/avatars-user-1/abc.webp', owner_id: 'user-1' };
    expect((await post({ action: 'delete', url: state.owned.url })).status).toBe(200);
    expect(state.deleted).toHaveBeenCalledWith(state.owned.url);
    expect(state.removed).toHaveBeenCalledWith('url', state.owned.url);
  });
  it('preserves staff ability to remove public media owned by another uploader', async () => {
    state.owned = { url: 'https://img.queer.guide/cms-media-other/abc.webp', owner_id: 'other' };
    state.admin.mockResolvedValue({ userId: 'user-1' });
    expect((await post({ action: 'delete', url: state.owned.url })).status).toBe(200);
    expect(state.deleted).toHaveBeenCalledWith(state.owned.url);
  });
  it('does not issue a deletion for unregistered objects', async () => {
    expect(
      (await post({ action: 'delete', url: 'https://img.queer.guide/logos/abc.png' })).status,
    ).toBe(404);
    expect(state.deleted).not.toHaveBeenCalled();
  });
});
