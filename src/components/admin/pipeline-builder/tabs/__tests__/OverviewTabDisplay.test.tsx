/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';

const fixture = vi.hoisted(() => ({
  rows: [
    {
      id: 'a',
      name: 'active-failed',
      kind: 'pipeline',
      is_enabled: true,
      is_template: false,
      last_run_status: 'failed',
    },
    {
      id: 'b',
      name: 'disabled-failed',
      kind: 'workflow',
      is_enabled: false,
      is_template: false,
      last_run_status: 'failed',
    },
    {
      id: 'c',
      name: 'template-failed',
      kind: 'pipeline',
      is_enabled: true,
      is_template: true,
      last_run_status: 'failed',
    },
    {
      id: 'd',
      name: 'active-ok',
      kind: 'workflow',
      is_enabled: true,
      is_template: false,
      last_run_status: 'completed',
    },
  ],
  isError: false,
  refetch: vi.fn(),
  write: vi.fn(() => {
    throw new Error('Unexpected mutation in overview display test');
  }),
}));
vi.mock('../../hooks/usePipelineHistory', () => ({
  useUnifiedPipelineOverview: () => ({
    data: fixture.rows,
    isLoading: false,
    isError: fixture.isError,
    refetch: fixture.refetch,
  }),
  usePipelineRunCounts24h: () => ({ data: { total: 8 } }),
  useCircuitBreakers: () => ({ data: [{ state: 'open' }] }),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: fixture.write } },
}));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedFrom: fixture.write,
  untypedSupabase: { rpc: fixture.write },
}));
vi.mock('@/components/admin/primitives/AdminStatTile', () => ({
  AdminStatTile: ({ label, value }: { label: string; value: unknown }) => (
    <section aria-label={label}>{String(value)}</section>
  ),
}));
vi.mock('@/components/admin/primitives/AdminSimpleTable', () => ({
  AdminSimpleTable: ({ rows }: { rows: { name: string }[] }) => (
    <section aria-label="Pipeline and workflow definitions">
      {rows.map((row) => (
        <p key={row.name}>{row.name}</p>
      ))}
    </section>
  ),
}));
import OverviewTab from '../OverviewTab';

const show = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <OverviewTab />
      </MemoryRouter>
    </QueryClientProvider>,
  );
afterEach(() => {
  cleanup();
  fixture.isError = false;
  vi.clearAllMocks();
});

describe('pipeline overview display', () => {
  it('counts and filters only enabled non-template definitions whose last run failed', () => {
    show();
    expect(screen.getByRole('region', { name: 'Active · last run failed' }).textContent).toBe('1');
    const table = screen.getByRole('region', { name: 'Pipeline and workflow definitions' });
    expect(within(table).getByText('disabled-failed')).toBeTruthy();
    expect(within(table).getByText('template-failed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /failing\s*1/i }));
    const filtered = screen.getByRole('region', { name: 'Pipeline and workflow definitions' });
    expect(filtered.textContent).toBe('active-failed');
    expect(
      screen.getByText(
        'Open circuits stay listed after cooldown until another request tests recovery.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Review queue' }).getAttribute('href')).toBe(
      '/admin?queue=dedup-review',
    );
    expect(fixture.write).not.toHaveBeenCalled();
  });
  it('hides stale rows and action controls when the overview cannot load, then allows read retry', () => {
    fixture.isError = true;
    show();
    expect(screen.getByRole('alert').textContent).toContain('Could not load pipeline history');
    expect(screen.queryByRole('region', { name: 'Pipeline and workflow definitions' })).toBeNull();
    expect(screen.queryByText('active-failed')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(fixture.refetch).toHaveBeenCalledTimes(1);
    expect(fixture.write).not.toHaveBeenCalled();
  });
});
