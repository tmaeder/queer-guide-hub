import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ReviewDecision, ReviewItem } from '@/hooks/useAdminReview';

const state = vi.hoisted(() => ({
  empty: false,
  mobile: false,
  busy: false,
  failed: false,
  refetch: vi.fn(),
  reset: vi.fn(),
  mutate: vi.fn(),
}));
const items = ['Chang Moi', 'Tenerife'].map((title, index) => ({
  id: `case-${index}`,
  queue_type: 'review-case',
  title,
  source_label: 'Record correctness',
  entity_table: 'cities',
  entity_id: `city-${index}`,
  risk: 'integrity',
  created_at: '2026-12-01',
  human_reason: 'machine_failed',
  meta: {
    review_case: {
      id: `case-${index}`,
      family: 'city_identity',
      stage: 'blocked',
      fingerprint: 'current',
    },
  },
}));
vi.mock('@/hooks/useAdminReview', () => ({
  DEFAULT_REVIEW_SCOPE: 'human',
  useAdminReview: () => ({
    data: {
      items: state.empty ? [] : items,
      total: state.empty ? 0 : items.length,
      human_total: items.length,
      sources: [],
      page: 1,
      per_page: 50,
    },
    isError: state.failed,
    error: new Error('Offline'),
    isLoading: false,
    isFetching: false,
    refetch: state.refetch,
  }),
  useReviewDecision: () => ({
    isPending: state.busy,
    error: null,
    reset: state.reset,
    mutate: state.mutate,
  }),
  useReviewCohortBulk: () => ({ isPending: false }),
  useReviewMachineActivity: () => ({
    data: { recent: [], sourceHealth: [] },
    isFetching: false,
    refetch: vi.fn(),
  }),
  useSelectedReviewItem: () => ({ data: null, isLoading: false }),
}));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => state.mobile }));
vi.mock('@/hooks/useNewsStagingSummaries', () => ({
  useNewsReviewList: () => ({ newsOf: () => null, reasonTitleFor: () => '' }),
}));
vi.mock('@/components/admin/shell/AdminShell', () => ({
  useAdminShell: () => ({ openEditor: vi.fn() }),
}));
vi.mock('@/components/admin/triage/TriageDetailPanel', () => ({
  TriageDetailPanel: () => <p>Case evidence</p>,
}));
vi.mock('@/components/admin/review-workspace/ReviewCaseDetail', () => ({
  ReviewCaseDetail: ({
    item,
    onDecision,
  }: {
    item: ReviewItem;
    onDecision: (decision: ReviewDecision) => void;
  }) => (
    <>
      <p>Case evidence</p>
      <button data-review-action="approve" onClick={() => onDecision({ item, action: 'approve' })}>
        Save case decision
      </button>
    </>
  ),
}));
vi.mock('@/components/admin/review-workspace/ReviewTaskDetail', () => ({
  ReviewTaskDetail: () => <p>Task evidence</p>,
}));
vi.mock('@/components/admin/review-workspace/ReviewAutomationPanel', () => ({
  ReviewAutomationPanel: () => <p>Automation</p>,
}));
vi.mock('@/components/admin/review-workspace/KnowledgeReviewQueue', () => ({
  KnowledgeReviewQueue: () => <p>Knowledge</p>,
}));
import AdminReviewQueue from '../AdminReviewQueue';

beforeEach(() => {
  state.empty = false;
  state.mobile = false;
  state.busy = false;
  state.failed = false;
  vi.clearAllMocks();
});
const openQueue = (entry = '/admin') =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <AdminReviewQueue />
    </MemoryRouter>,
  );

it('lets the active group collapse without discarding the selected preview', () => {
  openQueue();
  const group = screen.getByRole('button', { name: /Is this a city, town or village/ });
  fireEvent.click(group);
  expect(group).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('button', { name: 'Chang Moi, City' })).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Chang Moi' })).toBeVisible();
  fireEvent.click(group);
  expect(screen.getByRole('button', { name: 'Chang Moi, City' })).toBeVisible();
});

it('keeps cached cases and preview visible when a background refresh fails', () => {
  state.failed = true;
  openQueue();
  expect(screen.getByRole('alert')).toHaveTextContent('Showing previously loaded cases');
  expect(screen.getByRole('button', { name: 'Chang Moi, City' })).toBeVisible();
  expect(screen.getByText('Case evidence')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(state.refetch).toHaveBeenCalledOnce();
});

it('locks selection, filters, editing and keyboard navigation while a decision saves', () => {
  state.busy = true;
  openQueue();
  expect(screen.getByRole('button', { name: 'Tenerife, City' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  expect(screen.getByLabelText('Review type')).toBeDisabled();
  expect(screen.getByLabelText('Review status')).toBeDisabled();
  fireEvent.keyDown(document.body, { key: 'j' });
  expect(screen.getByRole('heading', { name: 'Chang Moi' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Tenerife' })).not.toBeInTheDocument();
});

it('submits once for rapid clicks and permits retry after failure', () => {
  openQueue();
  const approve = screen.getByRole('button', { name: 'Save case decision' });
  fireEvent.click(approve);
  fireEvent.click(approve);
  expect(state.mutate).toHaveBeenCalledOnce();
  state.mutate.mock.calls[0][1].onSettled();
  fireEvent.click(approve);
  expect(state.mutate).toHaveBeenCalledTimes(2);
});

it('ignores held approval keys so auto-advance cannot approve unseen cases', () => {
  openQueue();
  fireEvent.keyDown(document.body, { key: 'a', repeat: true });
  expect(state.mutate).not.toHaveBeenCalled();
  fireEvent.keyDown(document.body, { key: 'a' });
  expect(state.mutate).toHaveBeenCalledOnce();
});

it('returns to the last viewed case when leaving a phone preview', () => {
  state.mobile = true;
  openQueue();
  fireEvent.click(screen.getByRole('button', { name: 'Tenerife, City' }));
  expect(screen.getByRole('heading', { name: 'Tenerife' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Back to list' }));
  expect(screen.getByRole('button', { name: 'Tenerife, City' })).toHaveAttribute(
    'aria-current',
    'true',
  );
});

it('says nothing needs you only when the unfiltered human queue is empty', () => {
  state.empty = true;
  openQueue();
  expect(screen.getByRole('heading', { name: 'Nothing needs you' })).toBeVisible();
});
it.each(['/admin?q=missing', '/admin?queue=event-quality', '/admin?scope=research'])(
  'keeps an empty filtered view distinct from an empty human queue: %s',
  (entry) => {
    state.empty = true;
    openQueue(entry);
    expect(screen.getByRole('heading', { name: 'No matching cases' })).toBeVisible();
    expect(screen.queryByText('Nothing needs you')).not.toBeInTheDocument();
  },
);
