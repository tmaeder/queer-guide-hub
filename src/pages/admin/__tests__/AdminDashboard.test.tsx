import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, it, expect, vi } from 'vitest';
vi.mock('@/hooks/useReviewSyncStatus', () => ({
  useReviewSyncStatus: () => ({
    data: { state: 'current', last_complete_at: '2026-12-26T17:12:00Z', pending_cases: 0 },
    isError: false,
    isLoading: false,
  }),
}));
vi.mock('@/hooks/useAdminRoles', () => ({
  useAdminRoles: () => ({ isAdmin: true, isModerator: false, loading: false }),
}));
vi.mock('@/hooks/knowledge/useKnowledgeReviewIndex', () => ({
  useKnowledgeReviewIndex: () => ({ data: { items: [], batches: [] } }),
}));
const state = vi.hoisted(() => ({
  filters: vi.fn(),
  queueRefetch: vi.fn(),
  machineRefetch: vi.fn(),
  data: {
    items: [],
    total: 0,
    all_total: 25,
    decisions_total: 18,
    ready_total: 5,
    research_total: 7,
    blocked_total: 2,
    case_total: 14,
    human_total: 6,
    findings_total: 7,
    overdue_total: 4,
    safety_total: 3,
    sources: [{ key: 'event-quality', label: 'Event issues', count: 25 }],
    page: 1,
    per_page: 50,
  },
  isError: false,
  isLoading: false,
}));
vi.mock('@/hooks/useAdminReview', () => ({
  // Mirrors the real constant. The page reads it for its default scope AND the sidebar summary
  // passes it, so the two share one request; a mock that drifted from the real value would let
  // the "defaults to decisions" assertion below pass against the wrong scope.
  DEFAULT_REVIEW_SCOPE: 'human',
  useAdminReview: (filters: unknown) => {
    state.filters(filters);
    return { ...state, pageComplete: true, refetch: state.queueRefetch };
  },
  useReviewDecision: () => ({ reset: vi.fn(), mutate: vi.fn(), isPending: false }),
  useSelectedReviewItem: () => ({ data: null, isLoading: false }),
  useRemoveClosedReview: () => vi.fn(),
  useReviewCohortBulk: () => ({ isPending: false, mutate: vi.fn() }),
  useReviewMachineActivity: () => ({
    data: { decided24h: 3025, recent: [], researchEnabled: true },
    isError: false,
    refetch: state.machineRefetch,
  }),
  useReviewRegionRecords: () => ({ data: [], isError: false, isLoading: false }),
}));
vi.mock('@/hooks/useReviewStatus', () => ({
  ReviewClosedError: class extends Error {},
  reviewClosedMessage: () => '',
  useReviewStatus: () => ({ data: null }),
}));
vi.mock('@/hooks/useReviewCleanupStatus', () => ({
  useReviewCleanupStatus: () => ({
    data: { enabled: true, schedule: '1 * * * *', last_run_at: null, last_run_status: null },
    isLoading: false,
    isError: false,
    dataUpdatedAt: 0,
  }),
}));
vi.mock('@/components/admin/triage/TriageDetailPanel', () => ({ TriageDetailPanel: () => null }));
vi.mock('@/components/admin/review-workspace/ReviewTaskDetail', () => ({
  ReviewTaskDetail: () => null,
}));
vi.mock('@/components/admin/review-workspace/JevReviewStatus', () => ({
  JevReviewStatus: () => null,
}));
vi.mock('@/hooks/useNewsStagingSummaries', () => ({
  useNewsReviewList: () => ({
    newsOf: () => undefined,
    reasonTitleFor: () => undefined,
    reasonTitles: undefined,
    groups: null,
  }),
}));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => false }));
vi.mock('@/components/admin/triage/TriageItemRow', () => ({ TriageItemRow: () => null }));
import AdminDashboard from '../AdminDashboard';
describe('admin landing review workspace', () => {
  it('refreshes the visible worklist without starting an automation summary', () => {
    render(
      <MemoryRouter>
        <AdminDashboard />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'More review tools' }));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh review queue' }));
    expect(state.queueRefetch).toHaveBeenCalled();
    expect(state.machineRefetch).not.toHaveBeenCalled();
  });
  it('opens on the cases that need a person, with secondary tools tucked away', () => {
    render(
      <MemoryRouter>
        <AdminDashboard />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Review queue', level: 1 })).toBeInTheDocument();
    expect(state.filters).toHaveBeenLastCalledWith(expect.objectContaining({ scope: 'human' }));
    expect(screen.queryByRole('button', { name: 'Automation' })).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    // Raw scopes, research segments and grouping are off the main bar.
    expect(screen.queryByRole('combobox', { name: 'Source task scope' })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Group by' })).toHaveValue('record');
    expect(screen.queryByRole('button', { name: /^Ready/ })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Search review queue' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Review type' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Review status' })).toHaveValue('human');
    fireEvent.click(screen.getByRole('button', { name: 'Show cases' }));
    fireEvent.click(screen.getByRole('button', { name: 'More review tools' }));
    expect(screen.getByRole('button', { name: 'Quality' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Automation' }));
    expect(
      screen.getByRole('heading', { name: '3,025 machine actions in 24 hours' }),
    ).toBeVisible();
  });
  it('keeps raw source rows reachable from the Automation view', () => {
    render(
      <MemoryRouter initialEntries={['/admin?view=automation']}>
        <AdminDashboard />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole('option', { name: 'All source rows & findings (25)' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Automatic cleanup runs on its registered schedule.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Knowledge drafts (0 pending)' })).toHaveAttribute(
      'href',
      '/admin?queue=knowledge-editorial',
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Source task scope' }), {
      target: { value: 'overdue' },
    });
    expect(state.filters).toHaveBeenLastCalledWith(
      expect.objectContaining({ scope: 'overdue', queues: null }),
    );
  });
  it('groups AI and tag enrichment inside the same queue', () => {
    render(
      <MemoryRouter initialEntries={['/admin?family=enrichment']}>
        <AdminDashboard />
      </MemoryRouter>,
    );
    expect(state.filters).toHaveBeenCalledWith(
      expect.objectContaining({ queues: ['ai-suggestions', 'tag-enrichment'] }),
    );
  });
  it('restores a bookmarked filter and page', () => {
    render(
      <MemoryRouter initialEntries={['/admin?queue=event-quality&page=2&q=Festival']}>
        <AdminDashboard />
      </MemoryRouter>,
    );
    expect(state.filters).toHaveBeenCalledWith(
      expect.objectContaining({ queues: ['event-quality'], search: 'Festival', page: 2 }),
    );
  });
});
