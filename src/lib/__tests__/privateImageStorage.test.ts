import { beforeEach, expect, it, vi } from 'vitest';
import { uploadStoredFile, signStoredFile, deleteStoredFile } from '../privateImageStorage';
const state = vi.hoisted(() => ({
  invoke: vi.fn(),
  upload: vi.fn(),
  sign: vi.fn(),
  remove: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => state.invoke(...args) },
    storage: {
      from: () => ({ upload: state.upload, createSignedUrl: state.sign, remove: state.remove }),
    },
  },
}));
vi.mock('../uploadImageToR2', () => ({ blobToDataUrl: async () => 'data:image/png;base64,AA==' }));
beforeEach(() => {
  vi.clearAllMocks();
  state.invoke.mockResolvedValue({
    data: { url: 'https://img.queer.guide/private/signed' },
    error: null,
  });
  state.upload.mockResolvedValue({ error: null });
  state.sign.mockResolvedValue({ data: { signedUrl: 'https://storage/document' }, error: null });
  state.remove.mockResolvedValue({ error: null });
});
it('routes mixed-bucket images through private R2 for their full lifecycle', async () => {
  await uploadStoredFile(
    'trip-documents',
    'owner/passport.png',
    new Blob(['fixture'], { type: 'image/png' }),
  );
  expect(await signStoredFile('trip-documents', 'owner/passport.png', 'image/png', 300)).toContain(
    'https://img.queer.guide/private/',
  );
  await deleteStoredFile('trip-documents', 'owner/passport.png', 'image/png');
  expect(state.invoke.mock.calls.map((call) => call[1].body.action)).toEqual([
    'upload',
    'sign',
    'delete',
  ]);
  expect(state.upload).not.toHaveBeenCalled();
  expect(state.sign).not.toHaveBeenCalled();
  expect(state.remove).not.toHaveBeenCalled();
});
it('preserves document upload, signing and deletion', async () => {
  await uploadStoredFile(
    'trip-documents',
    'owner/file.pdf',
    new Blob(['fixture'], { type: 'application/pdf' }),
  );
  expect(await signStoredFile('trip-documents', 'owner/file.pdf', 'application/pdf')).toBe(
    'https://storage/document',
  );
  await deleteStoredFile('trip-documents', 'owner/file.pdf', 'application/pdf');
  expect(state.invoke).not.toHaveBeenCalled();
  expect(state.remove).toHaveBeenCalledWith(['owner/file.pdf']);
});
it('does not fall back to Supabase when private R2 authorization fails', async () => {
  state.invoke.mockResolvedValue({ error: new Error('forbidden') });
  await expect(signStoredFile('user-photos', 'other/photo.png', 'image/png')).rejects.toThrow(
    'forbidden',
  );
  expect(state.sign).not.toHaveBeenCalled();
});
