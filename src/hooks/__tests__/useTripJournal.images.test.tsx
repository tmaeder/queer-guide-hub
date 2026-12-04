import { beforeEach, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTripJournalMutations } from '../useTripJournal';
const state = vi.hoisted(() => ({
  upload: vi.fn(),
  remove: vi.fn(),
  insert: vi.fn(),
  deleteRow: vi.fn(),
}));
vi.mock('@/lib/privateImageStorage', () => ({
  uploadPrivateImage: state.upload,
  deletePrivateImage: state.remove,
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'owner' } }) }));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedFrom: () => ({ insert: state.insert, delete: () => ({ eq: state.deleteRow }) }),
}));
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}
  >
    {children}
  </QueryClientProvider>
);
beforeEach(() => {
  vi.clearAllMocks();
  state.upload.mockResolvedValue(undefined);
  state.remove.mockResolvedValue(undefined);
  state.insert.mockResolvedValue({ error: null });
  state.deleteRow.mockResolvedValue({ error: null });
});
it('cleans already uploaded photos when a later upload fails', async () => {
  state.upload.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('upload failed'));
  const { result } = renderHook(() => useTripJournalMutations('trip'), { wrapper });
  await expect(
    result.current.addEntry.mutateAsync({
      body: 'Journal',
      mood: 'good',
      photos: [new File(['1'], 'one.webp'), new File(['2'], 'two.webp')],
    }),
  ).rejects.toThrow('upload failed');
  expect(state.remove).toHaveBeenCalledWith('trip-photos', state.upload.mock.calls[0][1]);
  expect(state.insert).not.toHaveBeenCalled();
});
it('cleans private bytes when journal metadata cannot be saved', async () => {
  state.insert.mockResolvedValue({ error: new Error('metadata failed') });
  const { result } = renderHook(() => useTripJournalMutations('trip'), { wrapper });
  await expect(
    result.current.addEntry.mutateAsync({
      body: 'Journal',
      mood: 'good',
      photos: [new File(['1'], 'one.webp')],
    }),
  ).rejects.toThrow('metadata failed');
  expect(state.remove).toHaveBeenCalledWith('trip-photos', state.upload.mock.calls[0][1]);
});
it('propagates row deletion failures after removing referenced private photos', async () => {
  state.deleteRow.mockResolvedValue({ error: new Error('row deletion failed') });
  const { result } = renderHook(() => useTripJournalMutations('trip'), { wrapper });
  await expect(
    result.current.deleteEntry.mutateAsync({ id: 'entry', photo_paths: ['trip/owner/photo.webp'] }),
  ).rejects.toThrow('row deletion failed');
  expect(state.remove).toHaveBeenCalledExactlyOnceWith('trip-photos', 'trip/owner/photo.webp');
});
