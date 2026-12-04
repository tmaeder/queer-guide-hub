/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({
  handler: null as null | ((r: Request) => Promise<Response>),
  user: true,
  allowed: true,
  row: { id: 'private-fixture', name: 'owner/photo.webp' } as Record<string, string> | null,
  rpc: vi.fn(),
  upload: vi.fn(),
  sign: vi.fn(),
  remove: vi.fn(),
}));
vi.mock('../../supabase/functions/_shared/supabase-client.ts', () => ({
  getServiceClient: () => ({
    auth: { getUser: async () => ({ data: { user: state.user ? { id: 'owner' } : null } }) },
    from: () => ({
      select: () => ({
        eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.row, error: null }) }) }),
      }),
    }),
  }),
  getUserClient: () => ({ rpc: (...args: unknown[]) => state.rpc(...args) }),
  corsResponse: () => new Response(null, { status: 204 }),
  jsonResponse: (body: unknown, status: number) => new Response(JSON.stringify(body), { status }),
  errorResponse: (error: string, status: number) =>
    new Response(JSON.stringify({ error }), { status }),
}));
vi.mock('../../supabase/functions/_shared/private-image-r2.ts', () => ({
  uploadPrivateImage: (...args: unknown[]) => state.upload(...args),
  signPrivateImage: (...args: unknown[]) => state.sign(...args),
  deletePrivateImage: (...args: unknown[]) => state.remove(...args),
}));
const invoke = (body: Record<string, unknown>) =>
  state.handler!(
    new Request('https://example.test', {
      method: 'POST',
      headers: { Authorization: 'Bearer user-session' },
      body: JSON.stringify({ bucket: 'user-photos', path: 'owner/photo.webp', ...body }),
    }),
  );
beforeEach(async () => {
  state.user = true;
  state.allowed = true;
  state.row = { id: 'private-fixture', name: 'owner/photo.webp' };
  state.rpc.mockReset().mockImplementation(async () => ({ data: state.allowed, error: null }));
  state.upload.mockReset().mockResolvedValue(state.row);
  state.sign.mockReset().mockResolvedValue('https://img.queer.guide/private/signed');
  state.remove.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal('Deno', { serve: (fn: typeof state.handler) => (state.handler = fn) });
  vi.resetModules();
  const entrypoint = '../../supabase/functions/private-images-r2/index.ts';
  await import(entrypoint);
});
afterEach(() => vi.unstubAllGlobals());
it('denies anonymous callers before authorization or R2 work', async () => {
  state.user = false;
  expect((await invoke({ action: 'upload' })).status).toBe(401);
  expect(state.rpc).not.toHaveBeenCalled();
  expect(state.upload).not.toHaveBeenCalled();
});
it('uses caller permissions for upload, signing and deletion', async () => {
  state.allowed = false;
  for (const action of ['upload', 'sign', 'delete'])
    expect((await invoke({ action })).status).toBe(403);
  expect(state.upload).not.toHaveBeenCalled();
  expect(state.sign).not.toHaveBeenCalled();
  expect(state.remove).not.toHaveBeenCalled();
  expect(state.rpc).toHaveBeenCalledWith('can_access_private_image', {
    p_bucket: 'user-photos',
    p_name: 'owner/photo.webp',
    p_action: 'read',
  });
});
it('uploads using authenticated owner identity and keeps signed responses uncached', async () => {
  const response = await invoke({
    action: 'upload',
    dataUrl: 'data:image/webp;base64,' + btoa('fixture'),
    owner_id: 'attacker',
  });
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(state.upload).toHaveBeenCalledWith(
    'user-photos',
    'owner/photo.webp',
    'owner',
    expect.any(Uint8Array),
    'image/webp',
  );
});
it('rejects traversal, nonimage bytes and invalid actions before writing', async () => {
  for (const body of [
    { action: 'sign', path: '../private' },
    { action: 'sign', path: 'owner/' + String.fromCharCode(0) + 'photo.webp' },
    { action: 'upload', dataUrl: 'data:text/html;base64,eA==' },
    { action: 'rename' },
  ])
    expect((await invoke(body)).status).toBe(400);
  expect(state.upload).not.toHaveBeenCalled();
});
it('does not mint a link for missing registry records', async () => {
  state.row = null;
  expect((await invoke({ action: 'sign' })).status).toBe(404);
  expect(state.sign).not.toHaveBeenCalled();
});
it('removes private bytes only after delete permission succeeds', async () => {
  expect((await invoke({ action: 'delete' })).status).toBe(200);
  expect(state.remove).toHaveBeenCalledWith(state.row);
});
