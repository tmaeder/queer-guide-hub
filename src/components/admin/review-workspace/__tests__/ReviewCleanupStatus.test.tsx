import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
const state = vi.hoisted(() => ({
  data: {
    enabled: true,
    schedule: '1 * * * *',
    last_run_at: '2026-12-14T12:01:00Z',
    last_run_status: 'success',
  },
  dataUpdatedAt: Date.parse('2026-12-14T12:40:00Z'),
  isLoading: false,
  isError: false,
}));
vi.mock('@/hooks/useReviewCleanupStatus', () => ({ useReviewCleanupStatus: () => state }));
import { ReviewCleanupStatus } from '../ReviewCleanupStatus';
beforeEach(() => {
  state.dataUpdatedAt = Date.parse('2026-12-14T12:40:00Z');
  state.data.last_run_status = 'success';
});
it('does not flag healthy hourly cleanup as stale after fifteen minutes', () => {
  render(
    <MemoryRouter>
      <ReviewCleanupStatus />
    </MemoryRouter>,
  );
  expect(
    screen.getByText('Automatic cleanup runs on its registered schedule.'),
  ).toBeInTheDocument();
  expect(screen.getByText(/Next scheduled run/)).toBeInTheDocument();
  expect(screen.queryByText('Automatic cleanup needs attention.')).not.toBeInTheDocument();
});
it('flags a missed scheduled run after its grace period', () => {
  state.dataUpdatedAt = Date.parse('2026-12-14T13:20:00Z');
  render(
    <MemoryRouter>
      <ReviewCleanupStatus />
    </MemoryRouter>,
  );
  expect(screen.getByText('Automatic cleanup needs attention.')).toBeInTheDocument();
});
it('still reports an actual failure immediately', () => {
  state.data.last_run_status = 'error';
  render(
    <MemoryRouter>
      <ReviewCleanupStatus />
    </MemoryRouter>,
  );
  expect(screen.getByText('Automatic cleanup needs attention.')).toBeInTheDocument();
});
