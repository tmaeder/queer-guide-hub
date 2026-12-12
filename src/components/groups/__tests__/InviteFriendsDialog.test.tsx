import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { InviteFriendsDialog } from '../InviteFriendsDialog';

const { inviteFriends } = vi.hoisted(() => ({ inviteFriends: vi.fn() }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/useUserRelationships', () => ({
  useUserRelationships: () => ({ getFriends: () => [{ user_id: 'me', target_user_id: 'friend' }] }),
}));
vi.mock('@/hooks/useFriendProfiles', () => ({
  useFriendProfiles: () => [{ user_id: 'friend', display_name: 'Robin', avatar_url: null }],
}));
vi.mock('@/hooks/useGroupInvites', () => ({
  useGroupInvites: () => ({ inviteFriends, isInviting: false, createInviteLink: vi.fn() }),
}));

describe('InviteFriendsDialog', () => {
  it('keeps selected friends on failure and closes only after successful retry', async () => {
    inviteFriends.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce([]);
    render(<InviteFriendsDialog groupId="group" />);
    fireEvent.click(screen.getByRole('button', { name: 'Invite friends' }));
    fireEvent.click(await screen.findByText('Robin'));
    fireEvent.click(screen.getByRole('button', { name: /^Send .*invites$/ }));
    await waitFor(() => expect(inviteFriends).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Send .*invites$/ })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: /^Send .*invites$/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(inviteFriends).toHaveBeenLastCalledWith({ groupId: 'group', userIds: ['friend'] });
  });
});
