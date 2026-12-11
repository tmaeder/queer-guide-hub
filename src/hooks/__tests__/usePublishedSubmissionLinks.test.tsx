import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

type Row = { id: string; slug: string | null; duplicate_of_id: string | null };
const TABLES: Record<string, Row[]> = {
  events: [
    { id: 'e1', slug: 'live-party', duplicate_of_id: null },
    { id: 'e2', slug: 'old-copy', duplicate_of_id: 'e3' },
    { id: 'e3', slug: 'middle', duplicate_of_id: 'e4' },
    { id: 'e4', slug: 'survivor', duplicate_of_id: null },
  ],
  venues: [{ id: 'v1', slug: 'berghain', duplicate_of_id: null }],
};

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        in: (_col: string, ids: string[]) =>
          Promise.resolve({
            data: (TABLES[table] ?? []).filter((r) => ids.includes(r.id)),
            error: null,
          }),
      }),
    }),
  },
}));

import { usePublishedSubmissionLinks } from '../usePublishedSubmissionLinks';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

describe('usePublishedSubmissionLinks', () => {
  it('links each published record, following merges to the surviving entry', async () => {
    const { result } = renderHook(
      () =>
        usePublishedSubmissionLinks([
          { promoted_to_id: 'e1', promoted_to_table: 'events' },
          { promoted_to_id: 'e2', promoted_to_table: 'events' },
          { promoted_to_id: 'v1', promoted_to_table: 'venues' },
          { promoted_to_id: 'gone', promoted_to_table: 'events' },
          { promoted_to_id: 'x1', promoted_to_table: 'unknown_table' },
          { promoted_to_id: null, promoted_to_table: null },
        ]),
      { wrapper },
    );
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data).toEqual({
      e1: '/events/live-party',
      e2: '/events/survivor',
      v1: '/venues/berghain',
    });
  });
});
