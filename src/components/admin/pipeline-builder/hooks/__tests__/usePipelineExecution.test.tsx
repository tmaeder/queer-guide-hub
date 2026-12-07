/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const single = vi.fn();
const eq = vi.fn(() => ({ single }));
const from = vi.fn((_table: string) => ({ select: () => ({ eq }) }));
const channel = vi.fn();

vi.mock('@/integrations/supabase/untyped', () => ({
  untypedFrom: (table: string) => from(table),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { channel, removeChannel: vi.fn() },
}));

import { usePipelineExecution } from '../usePipelineExecution';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe('usePipelineExecution', () => {
  beforeEach(() => vi.clearAllMocks());

  it('does not query without an active run', () => {
    const { result } = renderHook(() => usePipelineExecution(null, vi.fn()), { wrapper });
    expect(result.current.runStatus).toBeNull();
    expect(from).not.toHaveBeenCalled();
  });

  it('polls pipeline_runs (no Realtime channel) and overlays node states', async () => {
    single.mockResolvedValue({
      data: {
        id: 'r1',
        status: 'running',
        node_states: { n1: { status: 'running', items_in: 3, items_out: 1 } },
      },
      error: null,
    });
    const setNodes = vi.fn();
    const { result } = renderHook(() => usePipelineExecution('r1', setNodes), { wrapper });

    await waitFor(() => expect(result.current.runStatus).toBe('running'));
    expect(from).toHaveBeenCalledWith('pipeline_runs');
    expect(eq).toHaveBeenCalledWith('id', 'r1');
    expect(channel).not.toHaveBeenCalled();

    const updater = setNodes.mock.calls[0][0];
    const [node] = updater([{ id: 'n1', type: 'baseNode', position: { x: 0, y: 0 }, data: {} }]);
    expect(node.data).toMatchObject({ status: 'running', itemsIn: 3, itemsOut: 1 });

    act(() => result.current.clearOverlay());
    expect(result.current.runStatus).toBeNull();
  });
});
