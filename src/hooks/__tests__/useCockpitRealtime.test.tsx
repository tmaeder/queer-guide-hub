/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const on = vi.fn();
const ch = { on: (...a: unknown[]) => (on(...a), ch), subscribe: () => ch };
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { channel: () => ch, removeChannel: vi.fn() },
}));

import { useCockpitRealtime } from '../useCockpitRealtime';

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

describe('useCockpitRealtime', () => {
  it('watches the cockpit tables but not workflow_runs (left the realtime publication)', () => {
    renderHook(() => useCockpitRealtime(), { wrapper });
    const tables = on.mock.calls.map((c) => (c[1] as { table: string }).table);
    expect(tables).toEqual(['admin_automation_runs', 'import_jobs_enhanced', 'moderation_flags']);
  });
});
