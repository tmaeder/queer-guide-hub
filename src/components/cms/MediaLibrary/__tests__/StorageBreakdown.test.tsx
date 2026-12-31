/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { StorageBreakdown } from '../StorageBreakdown';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));
describe('StorageBreakdown', () => {
  it('uses complete server totals above the REST row cap', async () => {
    rpc.mockResolvedValue({
      error: null,
      data: {
        totalFiles: 399877,
        totalBytes: 700000,
        totalOptimized: 200000,
        buckets: [],
        formats: [],
      },
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={qc}>
        <StorageBreakdown />
      </QueryClientProvider>,
    );
    expect(await screen.findByText((399877).toLocaleString())).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith('admin_media_storage_summary');
  });
});
