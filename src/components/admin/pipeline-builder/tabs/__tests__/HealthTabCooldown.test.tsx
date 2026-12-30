/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const fixture = vi.hoisted(() => ({
  checkedAt: Date.parse('2027-01-01T12:00:00Z'),
  rows: [
    { id: 'ended', api_name: 'Ended cooldown', state: 'open', open_until: '2027-01-01T11:00:00Z' },
    { id: 'equal', api_name: 'Equal cooldown', state: 'open', open_until: '2027-01-01T12:00:00Z' },
    {
      id: 'future',
      api_name: 'Future cooldown',
      state: 'open',
      open_until: '2027-01-01T13:00:00Z',
    },
    { id: 'closed', api_name: 'Closed', state: 'closed', open_until: '2027-01-01T11:00:00Z' },
    { id: 'half', api_name: 'Half open', state: 'half_open', open_until: '2027-01-01T11:00:00Z' },
    { id: 'absent', api_name: 'No timestamp', state: 'open', open_until: null },
    { id: 'invalid', api_name: 'Invalid timestamp', state: 'open', open_until: 'not-a-date' },
  ].map((row) => ({ ...row, failure_count: 3, threshold: 3, success_count: 10 })),
  backend: vi.fn(() => {
    throw new Error('Unexpected backend access in display test');
  }),
}));

vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({}) }));
vi.mock('../../hooks/usePipelineHistory', () => ({
  useCircuitBreakers: () => ({ data: fixture.rows, dataUpdatedAt: fixture.checkedAt }),
  useStagingStats: () => ({ data: [] }),
  usePipelineDefinitionsList: () => ({ data: [] }),
}));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedFrom: fixture.backend,
  untypedSupabase: { rpc: fixture.backend },
}));
vi.mock('@/components/admin/import-hub/DuplicatesPanel', () => ({
  DuplicatesPanel: () => null,
}));
import HealthTab from '../HealthTab';

function show() {
  return render(
    <MemoryRouter>
      <HealthTab />
    </MemoryRouter>,
  );
}
afterEach(() => {
  cleanup();
  fixture.checkedAt = Date.parse('2027-01-01T12:00:00Z');
  vi.clearAllMocks();
});

describe('circuit breaker cooldown display', () => {
  it('reports the observed cooldown state without mislabelling closed, half-open, or invalid records', () => {
    show();
    expect(
      screen.getAllByText('Cooldown ended at last check. The next request can test recovery.'),
    ).toHaveLength(2);
    expect(screen.getAllByText(/At last check, blocked until/)).toHaveLength(1);
    expect(screen.getByText(/At last check, blocked until/).textContent).toContain(
      new Date('2027-01-01T13:00:00Z').toLocaleString(),
    );
    expect(screen.queryByText(/Invalid Date/)).toBeNull();
    expect(screen.getByText('5 open')).toBeTruthy();
    expect(fixture.backend).not.toHaveBeenCalled();
  });
  it('does not claim a cooldown result without a timestamp for the last successful check', () => {
    fixture.checkedAt = 0;
    show();
    expect(screen.queryByText(/cooldown ended|blocked until/i)).toBeNull();
    expect(screen.getByText('5 open')).toBeTruthy();
    expect(fixture.backend).not.toHaveBeenCalled();
  });
});
