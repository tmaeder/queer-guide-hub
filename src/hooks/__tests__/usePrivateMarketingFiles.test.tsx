import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { usePrivateMarketingFiles } from '../usePrivateMarketingFiles';

const storage = vi.hoisted(() => ({
  download: vi.fn(async (path: string) => ({ data: new Blob([path]), error: null })),
  createSignedUrls: vi.fn(async (paths: string[]) => ({
    data: paths.map((path) => ({ path, signedUrl: `https://x.supabase.co/sign/${path}` })),
    error: null,
  })),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { storage: { from: () => storage } },
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

describe('usePrivateMarketingFiles', () => {
  it('serves previews as blob URLs (the CSP blocks supabase images) and sheets as signed downloads', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:preview');
    const { result } = renderHook(() => usePrivateMarketingFiles(['a/p.webp'], ['a/s.pdf']), {
      wrapper,
    });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data).toEqual({
      'a/p.webp': 'blob:preview',
      'a/s.pdf': 'https://x.supabase.co/sign/a/s.pdf',
    });
    expect(storage.createSignedUrls).toHaveBeenCalledWith(['a/s.pdf'], 3600, { download: true });
  });
});
