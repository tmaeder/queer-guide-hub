import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { SocialSummary } from '@/hooks/useSocialSummary';

let summary: Partial<SocialSummary> | undefined;
vi.mock('@/hooks/useSocialSummary', () => ({
  useSocialSummary: () => ({ data: summary, isLoading: false }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => vi.fn() }));
vi.mock('@/hooks/useUserGroups', () => ({
  useUserGroups: () => ({
    groups: [
      {
        id: 'g1',
        name: 'Queer Hikers',
        description: null,
        image_url: null,
        is_private: false,
        member_count: 3,
      },
    ],
    isLoading: false,
  }),
}));
vi.mock('@/hooks/useGroups', () => ({
  useGroups: () => ({ groups: [], joinGroup: vi.fn(), requestJoin: vi.fn(), leaveGroup: vi.fn() }),
}));
vi.mock('@/components/groups/GroupCard', () => ({
  GroupCard: ({ group }: { group: { name: string } }) => <div>{group.name}</div>,
}));

import { GroupsTab } from '../GroupsTab';

function renderTab(props: Partial<Parameters<typeof GroupsTab>[0]> = {}) {
  return render(
    <MemoryRouter>
      <GroupsTab userId="u1" isOwnProfile={false} {...props} />
    </MemoryRouter>,
  );
}

describe('GroupsTab display choice', () => {
  beforeEach(() => {
    summary = undefined;
  });

  it('visitor: lists groups when the member lists them', () => {
    summary = { groups: 1, groupsDisplay: 'list' };
    renderTab();
    expect(screen.getByText('Queer Hikers')).toBeInTheDocument();
  });

  it('visitor: shows only the number when the member chose number only', () => {
    summary = { groups: 4, groupsDisplay: 'count' };
    renderTab();
    // Interpolation needs the app's i18n instance; the test renders without it.
    expect(screen.getByText(/Member of .* groups/)).toBeInTheDocument();
    expect(screen.queryByText('Queer Hikers')).not.toBeInTheDocument();
  });

  it('visitor: nothing about groups when hidden or not allowed to see', () => {
    summary = { groups: null, groupsDisplay: 'hidden' };
    const { unmount } = renderTab();
    expect(screen.queryByText('Queer Hikers')).not.toBeInTheDocument();
    expect(screen.queryByText(/Member of/)).not.toBeInTheDocument();
    unmount();

    summary = undefined; // RPC returned NULL
    renderTab();
    expect(screen.queryByText('Queer Hikers')).not.toBeInTheDocument();
  });

  it('owner: own view lists; a preview lens applies the choice', () => {
    summary = { groups: 1, groupsDisplay: 'hidden' };
    const ps = { social_visibility: 'public', groups_display: 'hidden' };
    const { unmount } = renderTab({ isOwnProfile: true, lens: 'you', privacySettings: ps });
    expect(screen.getByText('Queer Hikers')).toBeInTheDocument();
    unmount();

    renderTab({ isOwnProfile: true, lens: 'public', privacySettings: ps });
    expect(screen.queryByText('Queer Hikers')).not.toBeInTheDocument();
    expect(screen.getByText(/Groups hidden/)).toBeInTheDocument();
  });
});
