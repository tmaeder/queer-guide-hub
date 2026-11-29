import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
const { rows, requests } = vi.hoisted(() => ({
  rows: {} as Record<string, Record<string, unknown>[]>,
  requests: [] as { table: string; columns: string; filters: [string, unknown][] }[],
}));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedRpc: vi.fn(),
  untypedFrom: (table: string) => {
    const request = { table, columns: '', filters: [] as [string, unknown][] };
    requests.push(request);
    const builder = {
      select: (columns: string) => {
        request.columns = columns;
        return builder;
      },
      eq: (key: string, value: unknown) => {
        request.filters.push([key, value]);
        return builder;
      },
      order: () => builder,
      limit: () => builder,
      then: (resolve: (result: unknown) => void) =>
        Promise.resolve({
          data: (rows[table] ?? []).filter((row) =>
            request.filters.every(([k, v]) => row[k] === v),
          ),
          error: null,
        }).then(resolve),
    };
    return builder;
  },
}));
import { useKnowledgeEditorial } from '../useKnowledgeEditorial';
import { useKnowledgeReviewIndex } from '../useKnowledgeReviewIndex';
import { useKnowledgeDiagramApproval } from '../useKnowledgeDiagramApproval';
function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {children}
    </QueryClientProvider>
  );
}
beforeEach(() => {
  requests.length = 0;
  rows.knowledge_editorial_entries = [
    { id: 'entry-a', entity_type: 'unified_tags', entity_id: 'a', batch_id: 'batch' },
    { id: 'entry-b', entity_type: 'personalities', entity_id: 'b', batch_id: 'batch' },
  ];
  rows.knowledge_editorial_proposals = [
    { id: 'new', entry_id: 'entry-a', status: 'approved', checked_at: '2026-11-29T10:00:00Z' },
    { id: 'old', entry_id: 'entry-a', status: 'draft' },
    { id: 'other', entry_id: 'entry-b', status: 'draft' },
  ];
  rows.knowledge_editorial_batches = [{ id: 'batch' }];
  rows.knowledge_editorial_events = [
    {
      action: 'worker_error',
      batch_id: 'batch',
      proposal_id: 'new',
      created_at: '2026-11-28T10:00:00Z',
      detail: { reason: 'Old failure' },
    },
  ];
});
describe('private knowledge review queries', () => {
  it('reads diagram rights only from the matching batch approval event', async () => {
    rows.knowledge_editorial_events.push({
      batch_id: 'batch',
      action: 'approve_diagrams',
      detail: {
        approved_manifest: { diagrams: [{ id: 'recorded-figure', licence: 'CC BY 4.0' }] },
      },
    });
    const { result } = renderHook(() => useKnowledgeDiagramApproval('batch'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([{ id: 'recorded-figure', licence: 'CC BY 4.0' }]);
    const request = requests.find((x) => x.table === 'knowledge_editorial_events');
    expect(request?.filters).toContainEqual(['batch_id', 'batch']);
    expect(request?.filters).toContainEqual(['action', 'approve_diagrams']);
  });

  it('loads only the requested entity’s drafts and matching batch', async () => {
    const { result } = renderHook(
      () => useKnowledgeEditorial({ kind: 'unified_tags', entityId: 'a' }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.entries.map((x) => x.id)).toEqual(['entry-a']);
    expect(result.current.data?.proposals.map((x) => x.id)).toEqual(['new', 'old']);
    expect(
      requests.find((x) => x.table === 'knowledge_editorial_proposals')?.filters,
    ).toContainEqual(['entry_id', 'entry-a']);
    expect(requests.find((x) => x.table === 'knowledge_editorial_entries')?.filters).toContainEqual(
      ['entity_type', 'unified_tags'],
    );
  });
  it('uses the latest proposal, drops resolved failures, and omits prose from list queries', async () => {
    const { result } = renderHook(() => useKnowledgeReviewIndex(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.items[0].proposal?.id).toBe('new');
    expect(result.current.data?.items[0].workerError).toBeUndefined();
    const selected = requests.find((x) => x.table === 'knowledge_editorial_proposals')?.columns;
    expect(selected).not.toContain('*');
    expect(selected).not.toContain('patch');
    expect(selected).not.toContain('sources');
  });
});
