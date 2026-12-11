import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { UserFriend } from '@/hooks/useUserFriends';

let friends: UserFriend[] = [];
const useUserFriends = vi.fn((_id?: string, _enabled?: boolean) => ({ friends, isLoading: false }));
vi.mock('@/hooks/useUserFriends', () => ({
  useUserFriends: (id?: string, enabled?: boolean) => useUserFriends(id, enabled),
}));

import { FriendsSection } from '../FriendsSection';

function renderSection(props: Partial<Parameters<typeof FriendsSection>[0]>) {
  return render(
    <MemoryRouter>
      <FriendsSection
        userId="u1"
        isOwnProfile={false}
        display={{ mode: 'list', count: 2 }}
        {...props}
      />
    </MemoryRouter>,
  );
}

describe('FriendsSection', () => {
  beforeEach(() => {
    friends = [];
    useUserFriends.mockClear();
  });

  it('lists friends with links to their profiles', () => {
    friends = [
      { user_id: 'f1', display_name: 'Alex', username: 'alex', avatar_url: null },
      { user_id: 'f2', display_name: null, username: 'sam', avatar_url: null },
    ];
    renderSection({});
    expect(screen.getByRole('link', { name: /Alex/ })).toHaveAttribute('href', '/user/f1');
    expect(screen.getByRole('link', { name: /sam/ })).toHaveAttribute('href', '/user/f2');
    expect(useUserFriends).toHaveBeenCalledWith('u1', true);
  });

  it('number only: shows the count and never fetches the list', () => {
    renderSection({ display: { mode: 'count', count: 7 } });
    expect(screen.getByText(/friends\./)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(useUserFriends).toHaveBeenCalledWith('u1', false);
  });

  it('hidden: no friends and no list request', () => {
    renderSection({ display: { mode: 'hidden', count: null } });
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(useUserFriends).toHaveBeenCalledWith('u1', false);
  });

  it('owner preview explains that others see fewer friends', () => {
    friends = [{ user_id: 'f1', display_name: 'Alex', username: null, avatar_url: null }];
    renderSection({ isOwnProfile: true, previewing: true });
    expect(screen.getByText(/share their own friends/)).toBeInTheDocument();
  });
});
