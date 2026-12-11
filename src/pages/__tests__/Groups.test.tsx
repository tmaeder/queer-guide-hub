/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/components/groups/GroupCard', () => ({
  GroupCard: ({
    group,
    loading,
    variant,
  }: {
    group?: { name: string };
    loading?: boolean;
    variant?: string;
  }) =>
    loading ? (
      <div data-testid="card-skeleton" />
    ) : (
      <div data-testid={`card-${variant ?? 'directory'}`}>{group?.name}</div>
    ),
}));
vi.mock('@/components/groups/GroupDiscoveryOpening', () => ({ GroupDiscoveryOpening: () => null }));
vi.mock('@/components/editorial/PublicPagePhoto', () => ({ PublicPagePhoto: () => null }));
vi.mock('@/components/groups/GroupInvitationReview', () => ({ GroupInvitationReview: () => null }));
vi.mock('@/components/groups/CreateGroupDialog', () => ({ CreateGroupDialog: () => null }));
vi.mock('@/components/groups/GroupFilters', () => ({ GroupFilters: () => null }));
const state = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  groups: [] as Array<Record<string, unknown>>,
  userGroups: [] as Array<Record<string, unknown>>,
  isLoadingUserGroups: false,
}));
vi.mock('@/hooks/useGroups', () => ({
  useGroups: () => ({
    groups: state.groups,
    userGroups: state.userGroups,
    isLoading: false,
    isLoadingUserGroups: state.isLoadingUserGroups,
    createGroup: vi.fn(),
    isCreating: false,
    joinGroup: vi.fn(),
    isJoining: false,
    requestJoin: vi.fn(),
    isRequesting: false,
    leaveGroup: vi.fn(),
    isLeaving: false,
  }),
}));
vi.mock('@/components/layout/AuthGate', () => ({
  AuthGate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock('@/hooks/useRecommendedGroups', () => ({
  useRecommendedGroups: () => ({ groups: [], isLoading: false, isEmpty: true }),
}));

import Groups from '../Groups';

function LocationProbe() {
  const { search } = useLocation();
  return <output data-testid="search">{search}</output>;
}

function renderAt(url = '/meet/groups') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[url]}>
        <Groups />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const g = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  member_count: 3,
  is_private: false,
  ...extra,
});

describe('Groups', () => {
  beforeEach(() => {
    state.user = { id: 'u1' };
    state.groups = [];
    state.userGroups = [];
    state.isLoadingUserGroups = false;
  });

  it('renders without crashing', () => {
    const { container } = renderAt();
    expect(container).toBeTruthy();
  });

  it('opens My Groups from ?tab=mine and writes the tab back to the URL', () => {
    renderAt('/meet/groups?tab=mine');
    expect(screen.getByRole('tab', { name: /My Groups/ })).toHaveAttribute('data-state', 'active');
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Popular/ }));
    expect(screen.getByTestId('search')).toHaveTextContent('?tab=popular');
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Find groups|Discover/ }));
    expect(screen.getByTestId('search')).toBeEmptyDOMElement();
  });

  it('splits My Groups into run / member / requested sections', () => {
    state.userGroups = [
      g('a', 'Zeta Hikers', { user_role: 'member', is_member: true }),
      g('b', 'Alpha Choir', { user_role: 'admin', is_member: true }),
    ];
    state.groups = [
      g('c', 'Book Club', { has_pending_request: true, is_member: false, is_private: true }),
    ];
    renderAt('/meet/groups?tab=mine');
    expect(screen.getByRole('heading', { name: /Groups you run/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Member of/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Waiting for approval/ })).toBeInTheDocument();
    expect(screen.getAllByTestId('card-mine').map((c) => c.textContent)).toEqual([
      'Alpha Choir',
      'Zeta Hikers',
    ]);
    expect(screen.getByTestId('card-directory')).toHaveTextContent('Book Club');
  });

  it('shows skeletons while my groups load, not the empty state', () => {
    state.isLoadingUserGroups = true;
    renderAt('/meet/groups?tab=mine');
    expect(screen.getAllByTestId('card-skeleton').length).toBeGreaterThan(0);
    expect(screen.queryByText('You have not joined a group yet.')).toBeNull();
  });

  it('has a member-specific empty state', () => {
    renderAt('/meet/groups?tab=mine');
    expect(screen.getByText('You have not joined a group yet.')).toBeInTheDocument();
  });

  it('asks a signed-out visitor to sign in instead of silently showing Discover', () => {
    state.user = null;
    renderAt('/meet/groups?tab=mine');
    expect(screen.getByText('Sign in to see your groups')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /My Groups/ })).toBeNull();
  });
});
