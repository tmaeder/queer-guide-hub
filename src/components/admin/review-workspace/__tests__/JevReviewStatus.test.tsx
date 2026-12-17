import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  data: {} as Record<string, unknown>,
  queryFn: undefined as (() => Promise<unknown>) | undefined,
  admin: true,
  rolesLoading: false,
  queryEnabled: undefined as boolean | undefined,
  rpc: vi.fn().mockResolvedValue({ data: { enabled: true }, error: null }),
}));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: state.rpc }));
vi.mock('@/hooks/useAdminRoles', () => ({
  useAdminRoles: () => ({ isAdmin: state.admin, loading: state.rolesLoading }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQuery: (options: { queryFn: () => Promise<unknown>; enabled: boolean }) => {
    state.queryFn = options.queryFn;
    state.queryEnabled = options.enabled;
    return { data: state.data };
  },
  useMutation: () => ({ isPending: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
import { JevReviewStatus } from '../JevReviewStatus';

beforeEach(() => {
  state.data = { enabled: true, counts: { applied: 10, blocked: 100 }, jobs: [] };
  state.rpc.mockClear();
  state.admin = true;
  state.rolesLoading = false;
});
it('waits for role resolution before fetching or displaying cached status', () => {
  state.rolesLoading = true;
  state.data = { enabled: false, pause_reason: { code: 'provider_payment_required' } };
  const { container } = render(<JevReviewStatus alertOnly />);
  expect(state.queryEnabled).toBe(false);
  expect(container).toBeEmptyDOMElement();
});
it('avoids admin-only requests and cached status for non-admin reviewers', () => {
  state.admin = false;
  state.data = { enabled: false, pause_reason: { code: 'provider_payment_required' } };
  const { container } = render(<JevReviewStatus alertOnly />);
  expect(state.queryEnabled).toBe(false);
  expect(state.rpc).not.toHaveBeenCalled();
  expect(container).toBeEmptyDOMElement();
});
it('uses lightweight health instead of detailed status counters for the queue notice', async () => {
  state.data = { enabled: true };
  render(<JevReviewStatus alertOnly />);
  await state.queryFn?.();
  expect(state.rpc).toHaveBeenCalledExactlyOnceWith('get_jev_review_health', {});
});
it('loads individual case status without global counter scans', async () => {
  render(<JevReviewStatus caseId="case" />);
  await state.queryFn?.();
  expect(state.rpc).toHaveBeenCalledExactlyOnceWith('get_jev_review_health', { p_case_id: 'case' });
});
it('shows why a review score did not result in automatic approval', () => {
  state.data.jobs = [{ status: 'blocked', outcome: { reason: 'insufficient_confidence' } }];
  const { rerender, container } = render(<JevReviewStatus caseId="case" blockedOnly />);
  expect(screen.getByText('Automatic approval on hold.')).toBeInTheDocument();
  expect(screen.getByText(/decision did not reach its confidence threshold/)).toBeInTheDocument();

  state.data.jobs = [{ status: 'queued', outcome: {} }];
  rerender(<JevReviewStatus caseId="case" blockedOnly />);
  expect(container).toBeEmptyDOMElement();
});
it('loads full counters only for the explicit automation summary', async () => {
  render(<JevReviewStatus />);
  await state.queryFn?.();
  expect(state.rpc).toHaveBeenCalledExactlyOnceWith('get_jev_review_status', { p_case_id: null });
});
it('surfaces provider payment failure separately from available application budget', () => {
  state.data = {
    enabled: false,
    counts: {},
    jobs: [],
    pause_reason: { code: 'provider_payment_required' },
    production_budget: {
      charged_nano_usd: 3e9,
      reserved_nano_usd: 0,
      cap_nano_usd: 25e9,
      deferred: false,
    },
  };
  const inspect = vi.fn();
  render(<JevReviewStatus alertOnly onInspectAutomation={inspect} />);
  expect(screen.getByRole('status')).toHaveTextContent('provider payment required');
  expect(screen.getByRole('status')).toHaveTextContent('Application budget is separate');
  expect(screen.queryByText(/budget limit/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'View automation' }));
  expect(inspect).toHaveBeenCalledOnce();
});
it.each([
  { enabled: true, pause_reason: { code: 'provider_payment_required' } },
  { enabled: false, pause_reason: { code: 'manual_pause' } },
  { enabled: false },
])('keeps healthy, manually paused and older backends uncluttered: %j', (status) => {
  Object.assign(state.data, status);
  const { container } = render(<JevReviewStatus alertOnly />);
  expect(container).toBeEmptyDOMElement();
});
it('shows automatic failure without inventing a billing cause', () => {
  Object.assign(state.data, { enabled: false, pause_reason: { code: 'automatic_failure' } });
  render(<JevReviewStatus alertOnly />);
  expect(screen.getByRole('status')).toHaveTextContent('Check automation errors');
  expect(screen.queryByText(/TypeSafe billing/)).not.toBeInTheDocument();
});
it('keeps inspection disabled while a review write is pending', () => {
  Object.assign(state.data, {
    enabled: false,
    pause_reason: { code: 'provider_payment_required' },
  });
  const inspect = vi.fn();
  render(<JevReviewStatus alertOnly onInspectAutomation={inspect} inspectionDisabled />);
  fireEvent.click(screen.getByRole('button', { name: 'View automation' }));
  expect(inspect).not.toHaveBeenCalled();
});
it('shows charged plus reserved production usage and distinguishes budget deferral', () => {
  state.data.production_budget = {
    charged_nano_usd: 20e9,
    reserved_nano_usd: 5e9,
    cap_nano_usd: 25e9,
    deferred: true,
  };
  render(<JevReviewStatus />);
  expect(screen.getByText(/Shared production budget:/)).toHaveTextContent(
    '$25.00 / $25.00 this UTC month',
  );
  expect(screen.getByText(/Shared production budget:/)).toHaveTextContent(
    'processing deferred at the budget limit',
  );
});
it('shows the actual evidence blocker without promising an unchanged blocked item will retry', () => {
  state.data.jobs = [
    {
      status: 'blocked',
      attempts: 2,
      next_attempt_at: '2026-10-30T10:00:00Z',
      outcome: { blocker: 'missing_source_url' },
    },
  ];
  render(<JevReviewStatus caseId="case" />);
  expect(screen.getByText('missing source url')).toBeInTheDocument();
  expect(screen.getByText(/Waiting for new evidence/)).toBeInTheDocument();
  expect(screen.queryByText(/Next check:/)).not.toBeInTheDocument();
});
it('shows operational retry reasons and the scheduled retry time', () => {
  state.data.jobs = [
    {
      status: 'retry',
      attempts: 1,
      next_attempt_at: '2026-10-30T10:00:00Z',
      outcome: { retry: 'Jev budget deferred' },
    },
  ];
  render(<JevReviewStatus caseId="case" />);
  expect(screen.getByText('Jev budget deferred')).toBeInTheDocument();
  expect(screen.getByText(/Next check:/)).toBeInTheDocument();
});
it.each(['blocker', 'reason'])(
  'distinguishes a human decision supplied as %s from an evidence blocker',
  (field) => {
    state.data.jobs = [
      {
        status: 'blocked',
        attempts: 1,
        outcome: { [field]: 'visual_evidence_requires_human_review' },
      },
    ];
    render(<JevReviewStatus caseId="case" />);
    expect(screen.getByText('This case requires a human decision.')).toBeInTheDocument();
    expect(screen.queryByText(/Waiting for new evidence/)).not.toBeInTheDocument();
  },
);
it.each(['blocker', 'reason'])('explains the city lifecycle prerequisite from %s', (field) => {
  state.data.jobs = [
    {
      status: 'blocked',
      attempts: 1,
      outcome: { [field]: 'city_lifecycle_requires_human_review' },
    },
  ];
  render(<JevReviewStatus caseId="case" />);
  expect(
    screen.getByText('A person must decide whether this placeholder represents a real place.'),
  ).toBeInTheDocument();
  expect(screen.queryByText('This case requires a human decision.')).not.toBeInTheDocument();
  expect(screen.queryByText(/Waiting for new evidence/)).not.toBeInTheDocument();
});
