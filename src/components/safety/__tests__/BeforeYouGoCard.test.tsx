import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const state = vi.hoisted(() => ({
  privacy: {} as Record<string, unknown>,
  sessions: [] as { is_current: boolean }[],
  devices: [] as { thisDevice: boolean }[],
  updateProfile: vi.fn(async (_u: unknown) => ({ error: null, errorKind: null })),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));
vi.mock('@/hooks/useProfile', () => ({
  useProfile: () => ({
    profile: { privacy_settings: state.privacy },
    updateProfile: state.updateProfile,
  }),
}));
vi.mock('@/hooks/useAccountSecurity', () => ({
  useSignedInSessions: () => ({ list: { data: state.sessions } }),
}));
vi.mock('@/hooks/useMessageDevices', () => ({
  useMessageDevices: () => ({ list: { data: state.devices } }),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const { BeforeYouGoCard } = await import('../BeforeYouGoCard');

beforeEach(() => {
  state.updateProfile.mockClear();
  state.sessions = [{ is_current: true }];
  state.devices = [{ thisDevice: true }];
});

describe('BeforeYouGoCard', () => {
  it('turns on quick exit without dropping other privacy settings', async () => {
    state.privacy = { discreet_notifications: true, profile_visibility: 'friends' };
    render(<BeforeYouGoCard />, { wrapper: MemoryRouter });
    // Discreet is already on: one Done, one Turn on (quick exit).
    const turnOn = screen.getAllByRole('button', { name: /turn on/i });
    expect(turnOn).toHaveLength(1);
    fireEvent.click(turnOn[0]);
    await waitFor(() =>
      expect(state.updateProfile).toHaveBeenCalledWith({
        privacy_settings: {
          discreet_notifications: true,
          profile_visibility: 'friends',
          quick_exit: true,
        },
      }),
    );
  });

  it('points to Settings when other browsers can reach the account', () => {
    state.privacy = { discreet_notifications: true, quick_exit: true };
    state.sessions = [{ is_current: true }, { is_current: false }];
    render(<BeforeYouGoCard />, { wrapper: MemoryRouter });
    expect(screen.getByRole('link', { name: /review/i })).toHaveAttribute(
      'href',
      expect.stringContaining('/settings/security'),
    );
  });

  it('shows all done when everything is set', () => {
    state.privacy = { discreet_notifications: true, quick_exit: true };
    render(<BeforeYouGoCard />, { wrapper: MemoryRouter });
    expect(screen.getAllByText('Done')).toHaveLength(3);
  });
});
