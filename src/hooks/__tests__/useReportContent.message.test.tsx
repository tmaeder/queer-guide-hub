import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const rpc = vi.fn(async (_name: string, _args: Record<string, unknown>) => ({
  data: 'flag-1',
  error: null,
}));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedRpc: (name: string, args: Record<string, unknown>) => rpc(name, args),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: vi.fn() } }));

const { useReportContent } = await import('../useReportContent');

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('useReportContent — messages', () => {
  it('sends the shared text and franking key to report_message', async () => {
    const { result } = renderHook(() => useReportContent(), { wrapper });
    result.current.mutate({
      contentType: 'message',
      contentId: 'm1',
      reason: 'Harassment or hate',
      details: '  ',
      evidence: { content: 'the text', frankingKey: 'fk' },
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpc).toHaveBeenCalledWith('report_message', {
      p_message_id: 'm1',
      p_reason: 'Harassment or hate',
      p_details: null,
      p_content: 'the text',
      p_franking_key: 'fk',
    });
  });

  it('sends earlier messages as p_context only when included', async () => {
    rpc.mockClear();
    const { result } = renderHook(() => useReportContent(), { wrapper });
    result.current.mutate({
      contentType: 'message',
      contentId: 'm2',
      reason: 'Other',
      evidence: {
        content: 'x',
        context: [
          { messageId: 'm0', content: 'before', frankingKey: 'k0' },
          { messageId: 'm1', content: 'plain' },
        ],
      },
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpc.mock.calls[0][1]).toMatchObject({
      p_context: [
        { message_id: 'm0', content: 'before', franking_key: 'k0' },
        { message_id: 'm1', content: 'plain', franking_key: null },
      ],
    });
  });
});
