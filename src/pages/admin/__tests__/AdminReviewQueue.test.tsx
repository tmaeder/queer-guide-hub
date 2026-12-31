import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ReviewDecision, ReviewItem, ReviewFilters } from '@/hooks/useAdminReview';

const state = vi.hoisted(() => ({
  empty: false,
  mobile: false,
  busy: false,
  failed: false,
  refetch: vi.fn(),
  reset: vi.fn(),
  mutate: vi.fn(),
  rows: null as ReviewItem[] | null,
  resolvedGroup: null as ReviewItem | null,
  groupMembers: [] as ReviewItem[],
  groupDecision: null as { item: ReviewItem; submit: () => void } | null,
  total: 2,
  filters: vi.fn(),
  newsLoaded: false,
  automationPaused: false,
  status: null as { open: boolean; changed: boolean; decided_by: string | null } | null,
  removeClosed: vi.fn(),
  toast: { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock('sonner', () => ({ toast: state.toast }));
vi.mock('@/hooks/useReviewStatus', async (original) => ({
  ...(await original<typeof import('@/hooks/useReviewStatus')>()),
  useReviewStatus: (item: { id: string } | null, enabled: boolean) => ({
    data: enabled && item?.id === 'case-0' ? state.status : null,
  }),
}));
const items = ['Chang Moi', 'Tenerife'].map(
  (title, index) =>
    ({
      id: `case-${index}`,
      queue_type: 'review-case',
      content_type: 'city',
      subtitle: '',
      status: 'open',
      confidence_score: null,
      source: '',
      has_diff: false,
      reporter_id: null,
      overdue: false,
      public_impact: false,
      can_reopen: false,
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
    }) satisfies ReviewItem,
);
vi.mock('@/hooks/useAdminReview', () => ({
  DEFAULT_REVIEW_SCOPE: 'human',
  useAdminReview: (filters: ReviewFilters) => {
    state.filters(filters);
    return {
      data: {
        items: state.empty ? [] : (state.rows ?? items),
        total: state.empty ? 0 : state.total,
        human_total: items.length,
        sources: [{ key: 'event-quality', label: 'Event quality', count: 85 }],
        page: 1,
        per_page: 50,
      },
      isError: state.failed,
      error: new Error('Offline'),
      pageComplete: true,
      isLoading: false,
      isFetching: false,
      refetch: state.refetch,
    };
  },
  useReviewDecision: () => ({
    isPending: state.busy,
    error: null,
    reset: state.reset,
    mutate: state.mutate,
  }),
  useRemoveClosedReview: () => state.removeClosed,
  useReviewCohortBulk: () => ({ isPending: false }),
  useReviewMachineActivity: () => ({
    data: { recent: [], sourceHealth: [] },
    isFetching: false,
    refetch: vi.fn(),
  }),
  useSelectedReviewItem: () => ({
    data: state.resolvedGroup,
    members: state.groupMembers,
    isLoading: false,
  }),
}));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => state.mobile }));
vi.mock('@/hooks/useNewsStagingSummaries', () => ({
  useNewsReviewList: () => ({
    newsOf: () => (state.newsLoaded ? {} : null),
    reasonTitleFor: () => 'Check the proposal against the source and decide.',
  }),
}));
vi.mock('@/components/admin/shell/AdminShell', () => ({
  useAdminShell: () => ({ openEditor: vi.fn() }),
}));
vi.mock('@/components/admin/triage/TriageDetailPanel', () => ({
  TriageDetailPanel: ({ onAction }: { onAction: (action: 'approve' | 'reject') => void }) => (
    <>
      <p>Case evidence</p>
      <button onClick={() => onAction('approve')}>Approve legacy review</button>
      <button onClick={() => onAction('reject')}>Reject legacy review</button>
    </>
  ),
}));
vi.mock('@/components/admin/review-workspace/ReviewCaseDetail', () => ({
  ReviewCaseDetail: ({
    item,
    onDecision,
    onEditingChange,
  }: {
    item: ReviewItem;
    onEditingChange: (editing: boolean) => void;
    onDecision: (decision: ReviewDecision) => void;
  }) => (
    <>
      <p>Case evidence</p>
      <button data-review-action="approve" onClick={() => onDecision({ item, action: 'approve' })}>
        Save case decision
      </button>
      <button onClick={() => onEditingChange(true)}>Type in case</button>
    </>
  ),
}));
vi.mock('@/components/admin/review-workspace/ReviewTaskDetail', () => ({
  ReviewTaskDetail: () => <p>Task evidence</p>,
}));
vi.mock('@/components/admin/review-workspace/ProposalGroupDetail', () => ({
  ProposalGroupDetail: ({
    item,
    onDecision,
    onEditingChange,
    onSkip,
  }: {
    item: ReviewItem;
    onDecision: (decision: ReviewDecision) => void;
    onEditingChange: (editing: boolean) => void;
    onSkip: () => void;
  }) => {
    const submit = () =>
      onDecision({
        item,
        action: 'approve',
        payload: { proposal_group: { fingerprint: 'current', selected: ['tags:one'] } },
      });
    state.groupDecision = { item, submit };
    return (
      <>
        <button onClick={() => onEditingChange(true)}>Remove unsuitable tag</button>
        <button onClick={onSkip}>Skip grouped question</button>
        <button onClick={submit}>Save & approve selected tags</button>
      </>
    );
  },
}));
vi.mock('@/components/admin/review-workspace/ReviewAutomationPanel', () => ({
  ReviewAutomationPanel: () => <p>Automation</p>,
}));
vi.mock('@/components/admin/review-workspace/JevReviewStatus', () => ({
  JevReviewStatus: ({ onInspectAutomation }: { onInspectAutomation?: () => void }) =>
    state.automationPaused && onInspectAutomation ? (
      <button onClick={onInspectAutomation}>Inspect paused automation</button>
    ) : null,
}));
vi.mock('@/components/admin/review-workspace/ReviewSyncNotice', () => ({
  ReviewSyncNotice: () => null,
}));
vi.mock('@/components/admin/review-workspace/VenueBundleQueue', () => ({
  VenueBundleQueue: () => <p>Venue bundles</p>,
}));
vi.mock('@/components/admin/review-workspace/KnowledgeReviewQueue', () => ({
  KnowledgeReviewQueue: () => <p>Knowledge</p>,
}));
import { ReviewClosedError } from '@/hooks/useReviewStatus';
import AdminReviewQueue from '../AdminReviewQueue';

beforeEach(() => {
  state.empty = false;
  state.mobile = false;
  state.busy = false;
  state.failed = false;
  state.rows = null;
  state.resolvedGroup = null;
  state.groupMembers = [];
  state.groupDecision = null;
  state.total = 2;
  state.newsLoaded = false;
  state.automationPaused = false;
  state.status = null;
  vi.clearAllMocks();
});
const openQueue = (entry = '/admin') =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <AdminReviewQueue />
    </MemoryRouter>,
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
      ),
    },
  );

it('keeps a fallback group on its selected row and skips its sibling suggestions', () => {
  const first: ReviewItem = {
    ...items[0],
    id: 'one',
    title: 'First suggestion',
    queue_type: 'tags',
    meta: { review_case: { family: 'record' } },
  };
  const sibling = { ...first, id: 'two', title: 'Second suggestion' };
  state.rows = [first, sibling, items[1]];
  state.groupMembers = [first, sibling];
  state.resolvedGroup = {
    ...first,
    id: 'group',
    queue_type: 'review-group',
    meta: { review_group: { kind: 'tags' } },
  };
  openQueue();
  expect(screen.getByRole('heading', { name: 'Which tags fit this content?' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'First suggestion, City' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Skip grouped question' }));
  expect(screen.getByRole('button', { name: 'Tenerife, City' })).toHaveAttribute(
    'aria-current',
    'true',
  );
});

it('saves grouped selection while navigation is locked for local edits', () => {
  state.rows = [
    {
      ...items[0],
      queue_type: 'review-group',
      subtitle: '2 suggested tags',
      meta: { review_group: { kind: 'tags' } },
    } as unknown as ReviewItem,
  ];
  openQueue();
  expect(screen.getByRole('button', { name: 'Chang Moi, City' })).toHaveTextContent(
    'Which tags fit this content? · 2 suggested tags',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Remove unsuitable tag' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save & approve selected tags' }));
  expect(state.mutate).toHaveBeenCalledWith(
    expect.objectContaining({
      payload: { proposal_group: { fingerprint: 'current', selected: ['tags:one'] } },
    }),
    expect.any(Object),
  );
});

it('does not show a previously hydrated group for a newly selected unrelated suggestion', () => {
  const first: ReviewItem = {
    ...items[0],
    id: 'one',
    title: 'Same event',
    queue_type: 'tags',
    meta: { review_case: { family: 'record' } },
  };
  const second: ReviewItem = {
    ...first,
    id: 'two',
    entity_id: 'other-event',
  };
  state.rows = [first, second];
  state.groupMembers = [first];
  state.resolvedGroup = {
    ...first,
    id: 'old-group',
    queue_type: 'review-group',
    meta: { review_group: { kind: 'tags' } },
  };
  openQueue('/admin?selected=tags:two');
  expect(screen.getByRole('heading', { name: 'Could not load selected case' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save & approve selected tags' })).toBeNull();
  expect(state.mutate).not.toHaveBeenCalled();
});

it('rejects a late callback from a saved group after auto-advance to another same-title group', () => {
  const first: ReviewItem = {
    ...items[0],
    id: 'group-one',
    title: 'Same event',
    queue_type: 'review-group',
    meta: { review_group: { kind: 'tags' } },
  };
  const second: ReviewItem = {
    ...first,
    id: 'group-two',
    entity_id: 'other-event',
  };
  state.rows = [first, second];
  openQueue();
  expect(state.groupDecision?.item.id).toBe('group-one');
  const previous = state.groupDecision!;
  fireEvent.click(screen.getByRole('button', { name: 'Save & approve selected tags' }));
  const callbacks = state.mutate.mock.calls[0][1];
  act(() => {
    callbacks.onSuccess();
    callbacks.onSettled();
  });
  expect(state.groupDecision?.item.id).toBe('group-two');
  act(() => previous.submit());
  expect(state.mutate).toHaveBeenCalledTimes(1);
  expect(state.toast.warning).toHaveBeenCalledWith(
    'The selected case changed. Review the current case before deciding.',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save & approve selected tags' }));
  expect(state.mutate).toHaveBeenCalledTimes(2);
  expect(state.mutate.mock.calls[1][0].item.id).toBe('group-two');
});

const closed = { open: false, changed: false, decided_by: 'automation' };
it('leaves a case that was decided automatically and opens the next one', () => {
  state.status = closed;
  openQueue('/admin?selected=case-0');
  expect(state.toast.info).toHaveBeenCalledExactlyOnceWith(
    'This case was already decided automatically. Chang Moi',
  );
  expect(state.removeClosed).toHaveBeenCalledExactlyOnceWith(items[0]);
  expect(screen.getByRole('heading', { name: 'Tenerife' })).toBeVisible();
});

it('keeps unsaved text on screen and offers the next case', () => {
  const view = openQueue('/admin?selected=case-0');
  fireEvent.click(screen.getByRole('button', { name: 'Type in case' }));
  state.status = closed;
  view.rerender(
    <MemoryRouter initialEntries={['/admin?selected=case-0']}>
      <AdminReviewQueue />
    </MemoryRouter>,
  );
  expect(screen.getByRole('alert')).toHaveTextContent('already decided automatically');
  expect(state.toast.info).not.toHaveBeenCalled();
  expect(screen.getByRole('heading', { name: 'Chang Moi' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Next case' }));
  expect(screen.getByRole('heading', { name: 'Tenerife' })).toBeVisible();
});

it('moves on when the save finds the case already decided, and keeps it on another error', () => {
  openQueue('/admin?selected=case-0');
  fireEvent.click(screen.getByRole('button', { name: 'Save case decision' }));
  const options = state.mutate.mock.calls[0][1];
  act(() => {
    options.onError(new Error('Offline'));
    options.onSettled();
  });
  expect(state.toast.error).toHaveBeenCalledWith('Offline');
  expect(screen.getByRole('heading', { name: 'Chang Moi' })).toBeVisible();
  act(() => {
    options.onError(new ReviewClosedError('automation'));
    options.onSettled();
  });
  expect(state.toast.info).toHaveBeenCalledOnce();
  expect(screen.getByRole('heading', { name: 'Tenerife' })).toBeVisible();
});

it('opens automation diagnostics directly from a pause notice', () => {
  state.automationPaused = true;
  openQueue();
  fireEvent.click(screen.getByRole('button', { name: 'Inspect paused automation' }));
  expect(
    screen.queryByRole('button', { name: 'Inspect paused automation' }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Back to reviews' })).toBeVisible();
});

it.each(['approve', 'reject'] as const)('confirms legacy safety only on %s action', (action) => {
  state.rows = [
    {
      ...items[0],
      queue_type: 'quality-city',
      meta: { field: 'safety_notes' },
      risk_flags: { confirm_may_be_required: true },
    } as unknown as ReviewItem,
  ];
  openQueue();
  expect(screen.queryByRole('textbox', { name: /note/i })).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', {
      name: action === 'approve' ? 'Approve legacy review' : 'Reject legacy review',
    }),
  );
  expect(state.mutate).toHaveBeenCalledWith(
    expect.objectContaining({
      action,
      confirm: action === 'approve' ? true : undefined,
      payload: expect.objectContaining({ namesake_confirmed: action === 'approve' }),
    }),
    expect.any(Object),
  );
});

it('shows a flat list without page-local category headers', () => {
  openQueue();
  expect(screen.queryByRole('button', { name: /Is this a city, town or village/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Chang Moi, City' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Chang Moi, City' })).toHaveTextContent(
    'Is this a city, town or village?',
  );
  expect(screen.getByRole('button', { name: 'Chang Moi, City' })).toHaveAccessibleDescription(
    'Is this a city, town or village?',
  );
  expect(screen.getByRole('heading', { name: 'Chang Moi' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Tenerife, City' }));
  expect(screen.getByRole('heading', { name: 'Tenerife' })).toBeVisible();
});

it('shows the paginated list total even when the summary counts other cases', () => {
  state.total = 120;
  openQueue('/admin');
  expect(screen.getByText('120 in this list')).toBeVisible();
});

it('filters the complete queue and resets pagination and selected evidence', () => {
  state.total = 120;
  openQueue('/admin?page=3&sort=age&selected=case-1');
  fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
  fireEvent.change(screen.getByLabelText('Review type'), { target: { value: 'event-quality' } });
  expect(state.filters).toHaveBeenLastCalledWith(
    expect.objectContaining({ queues: ['event-quality'], sort: 'age', page: 1 }),
  );
  expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
  expect(screen.getByRole('heading', { name: 'Chang Moi' })).toBeVisible();
});

it('sorts across pages and retains the selected type and search', () => {
  state.total = 120;
  openQueue('/admin?queue=event-quality&q=night&page=3&selected=case-1');
  fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
  fireEvent.change(screen.getByLabelText('Sort reviews'), { target: { value: 'age' } });
  expect(state.filters).toHaveBeenLastCalledWith(
    expect.objectContaining({ queues: ['event-quality'], search: 'night', sort: 'age', page: 1 }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  expect(state.filters).toHaveBeenLastCalledWith(
    expect.objectContaining({ queues: ['event-quality'], search: 'night', sort: 'age', page: 2 }),
  );
});

it('preserves server ordering across types for list and keyboard navigation', () => {
  state.rows = [
    items[0],
    {
      ...items[0],
      id: 'event',
      entity_table: 'events',
      title: 'Pride opening',
      meta: { review_case: { ...items[0].meta.review_case, family: 'venue' } },
    },
    items[1],
  ] as unknown as ReviewItem[];
  state.total = 3;
  openQueue('/admin?sort=age');
  const rows = within(screen.getByRole('region', { name: 'Review worklist' })).getAllByRole(
    'button',
    { name: /, (City|Event)/ },
  );
  expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
    'Chang Moi, City',
    'Pride opening, Event',
    'Tenerife, City',
  ]);
  expect(screen.queryByText('Page actions')).toBeNull();
  fireEvent.keyDown(document.body, { key: 'j' });
  expect(screen.getByRole('heading', { name: 'Pride opening' })).toBeVisible();
});

it('keeps the news review question visible after its summary loads', () => {
  state.newsLoaded = true;
  state.rows = [
    {
      ...items[0],
      title: 'News story',
      queue_type: 'news-quality',
      entity_table: 'news_articles',
      meta: {},
    },
  ] as unknown as ReviewItem[];
  openQueue();
  expect(screen.getByRole('button', { name: /News story/ })).toHaveTextContent(
    'Article meets quality requirements?',
  );
  expect(screen.queryByText('Check the proposal against the source and decide.')).toBeNull();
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
  expect(screen.getByRole('button', { name: 'Filters' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'More review tools' })).toBeDisabled();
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

it('keeps independent tasks for one record together and lets staff select each task', () => {
  state.rows = items
    .slice(0, 2)
    .map((item) => ({ ...item, record_key: 'cities:one', entity_id: 'one' }));
  openQueue('/admin?group=city&content=cities&issue=identity');
  expect(screen.getByText('2 tasks for this record')).toBeInTheDocument();
  expect(state.filters).toHaveBeenLastCalledWith(
    expect.objectContaining({ group: 'city', content: 'cities', issue: 'identity' }),
  );
  fireEvent.click(screen.getByText('Record correctness · ' + items[1].title));
  expect(screen.getByText('Record correctness · ' + items[1].title)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

it('keeps venue grouping across automation and returns to normal review filters', () => {
  openQueue('/admin?view=places&content=cities');
  fireEvent.click(screen.getByRole('button', { name: 'More review tools' }));
  fireEvent.click(screen.getByRole('button', { name: 'Automation' }));
  fireEvent.click(screen.getByRole('button', { name: 'Back to reviews' }));
  expect(screen.getByText('Venue bundles')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Back to reviews' }));
  expect(state.filters).toHaveBeenLastCalledWith(
    expect.objectContaining({ group: 'record', content: 'cities' }),
  );
});

it('lets reviewers focus on one case, move forward, and restore the same selection', () => {
  openQueue();
  fireEvent.click(screen.getByRole('button', { name: 'Review 2' }));
  expect(screen.queryByRole('region', { name: 'Review worklist' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Next case' }));
  expect(screen.getByRole('heading', { name: 'Tenerife' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Show list' }));
  expect(screen.getByRole('button', { name: 'Tenerife, City' })).toHaveAttribute(
    'aria-current',
    'true',
  );
});

it.each(['/admin?family=merge', '/admin?queue=editorial'])(
  'uses the visible count as the filter name on %s',
  (entry) => {
    openQueue(entry);
    const button = screen.getByRole('button', { name: 'Filters (1)' });
    expect(button).toHaveTextContent('Filters (1)');
    expect(button).not.toHaveAttribute('aria-label');
    fireEvent.click(button);
    fireEvent.click(screen.getByRole('button', { name: 'Reset all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show cases' }));
    expect(screen.getByRole('button', { name: 'Filters' })).toBeVisible();
  },
);

it('counts only saved decisions and offers skipped cases again', () => {
  openQueue();
  fireEvent.click(screen.getByRole('button', { name: 'Review 2' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save case decision' }));
  expect(screen.getByText('1 of 2')).toBeVisible();
  act(() => {
    const callbacks = state.mutate.mock.calls[0][1];
    callbacks.onSuccess(null);
    callbacks.onSettled();
  });
  expect(state.toast.success).toHaveBeenCalledWith('Decision saved: Chang Moi', {
    position: 'top-left',
  });
  expect(screen.getByText('2 of 2')).toBeVisible();
  fireEvent.keyDown(document.body, { key: 's' });
  expect(screen.getByText('Round complete')).toBeVisible();
  expect(screen.getByText('1 saved · 1 skipped')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Review skipped' }));
  expect(screen.getByText('1 of 1')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Tenerife' })).toBeVisible();
  expect(state.mutate).toHaveBeenCalledTimes(1);
});
it('limits mobile rounds to ten and lets reviewers go back without deciding', () => {
  state.mobile = true;
  state.rows = Array.from({ length: 12 }, (_, i) => ({
    ...items[0],
    id: 'row-' + i,
    title: 'Row ' + i,
  }));
  openQueue();
  fireEvent.click(screen.getByRole('button', { name: 'Review 10' }));
  fireEvent.keyDown(document.body, { key: 's' });
  expect(screen.getByText('2 of 10')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Previous case' }));
  expect(screen.getByText('1 of 10')).toBeVisible();
  expect(state.mutate).not.toHaveBeenCalled();
});

it('keeps the same case after a failed save and restores it after undo', () => {
  state.rows = [{ ...items[0], can_reopen: true }, items[1]];
  openQueue();
  fireEvent.click(screen.getByRole('button', { name: 'Review 2' }));
  const save = screen.getByRole('button', { name: 'Save case decision' });
  fireEvent.click(save);
  act(() => {
    const callbacks = state.mutate.mock.calls[0][1];
    callbacks.onError(new Error('Offline'));
    callbacks.onSettled();
  });
  expect(screen.getByText('1 of 2')).toBeVisible();
  fireEvent.click(save);
  act(() => {
    const callbacks = state.mutate.mock.calls[1][1];
    callbacks.onSuccess(null);
    callbacks.onSettled();
  });
  expect(screen.getByText('2 of 2')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  act(() => state.mutate.mock.calls[2][1].onSuccess());
  expect(screen.getByText('1 of 2')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Chang Moi' })).toBeVisible();
});

it('starts the next cases in one click without recycling skipped cases', () => {
  state.rows = Array.from({ length: 12 }, (_, i) => ({
    ...items[0],
    id: 'next-' + i,
    title: 'Case ' + (i + 1),
  }));
  state.total = 12;
  openQueue();
  fireEvent.click(screen.getByRole('button', { name: 'Review 10' }));
  for (let i = 0; i < 10; i++) fireEvent.keyDown(document.body, { key: 's' });
  expect(screen.getByText('0 saved · 10 skipped')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Review next 2' }));
  expect(screen.getByRole('heading', { name: 'Case 11' })).toBeVisible();
  expect(screen.getByText('1 of 2')).toBeVisible();
  fireEvent.keyDown(document.body, { key: 's' });
  fireEvent.keyDown(document.body, { key: 's' });
  expect(screen.queryByRole('button', { name: /Review next/ })).toBeNull();
  expect(screen.getByText('0 saved · 2 skipped')).toBeVisible();
  expect(state.mutate).not.toHaveBeenCalled();
});
