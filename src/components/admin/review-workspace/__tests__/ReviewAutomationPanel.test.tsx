import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ data: undefined as unknown, isError: false }));
vi.mock('@/hooks/useAdminReview', () => ({
  useReviewMachineActivity: () => state,
  useReviewRegionRecords: () => ({ data: [] }),
}));
vi.mock('../JevReviewStatus', () => ({ JevReviewStatus: () => null }));
vi.mock('../ReviewCleanupStatus', () => ({ ReviewCleanupStatus: () => null }));
vi.mock('../KnowledgeReviewQueue', () => ({ KnowledgeReviewQueueLink: () => null }));
import { MemoryRouter } from 'react-router';
import { ReviewAutomationPanel } from '../ReviewAutomationPanel';
beforeEach(() => {
  state.data = undefined;
  state.isError = false;
});
it('shows category stages, blockers and routes each count to its source and scope', () => {
  state.data = {
    decided24h: 12,
    recent: [],
    sourceHealth: [
      {
        source_key: 'general-review',
        label: 'Record correctness',
        cases: 6,
        needs_you: 3,
        ready: 1,
        researching: 2,
        blocked: 3,
        overdue: 4,
        oldest_at: '2026-10-01T12:00:00Z',
        next_attempt_at: null,
        blockers: [{ reason: 'missing_action_candidate', cases: 3 }],
      },
    ],
  };
  const inspect = vi.fn();
  render(
    <MemoryRouter>
      <ReviewAutomationPanel summary={{}} onInspect={inspect} />
    </MemoryRouter>,
  );
  const backlog = within(screen.getByRole('region', { name: 'Category backlog' }));
  fireEvent.click(backlog.getByRole('button', { name: 'Record correctness: Needs review 3' }));
  expect(inspect).toHaveBeenCalledWith('human', 'general-review');
  fireEvent.click(backlog.getByRole('button', { name: 'Record correctness: Researching 2' }));
  expect(inspect).toHaveBeenLastCalledWith('research', 'general-review');
  fireEvent.click(backlog.getByText('What unblocks this category'));
  expect(backlog.getByText(/Find or create the correct canonical record/)).toBeInTheDocument();
  expect(backlog.getByText(/4 overdue/)).toBeInTheDocument();
});
it('does not turn unavailable category counts into an empty queue', () => {
  render(
    <MemoryRouter>
      <ReviewAutomationPanel summary={{}} onInspect={vi.fn()} />
    </MemoryRouter>,
  );
  expect(screen.getByText('Category counts unavailable.')).toBeInTheDocument();
  expect(screen.queryByText('No open categories.')).not.toBeInTheDocument();
});
