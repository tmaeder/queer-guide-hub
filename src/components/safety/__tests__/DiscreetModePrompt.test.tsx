import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const state = vi.hoisted(() => ({
  privacy: {} as Record<string, unknown>,
  updateProfile: vi.fn(async (_u: unknown) => ({ error: null, errorKind: null })),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));
vi.mock('@/hooks/useProfile', () => ({
  useProfile: () => ({
    profile: { privacy_settings: state.privacy },
    updateProfile: state.updateProfile,
  }),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const { DiscreetModePrompt } = await import('../DiscreetModePrompt');

beforeEach(() => {
  state.updateProfile.mockClear();
});

describe('DiscreetModePrompt', () => {
  it('turns it on without dropping the other privacy settings', async () => {
    state.privacy = { profile_visibility: 'friends', quick_exit: true };
    render(<DiscreetModePrompt mode="toggle" reason="Trip reason" />, { wrapper: MemoryRouter });
    fireEvent.click(screen.getByRole('button', { name: /turn on discreet/i }));
    await waitFor(() =>
      expect(state.updateProfile).toHaveBeenCalledWith({
        privacy_settings: {
          profile_visibility: 'friends',
          quick_exit: true,
          discreet_notifications: true,
        },
      }),
    );
  });

  it('shows nothing once discreet notifications are on', () => {
    state.privacy = { discreet_notifications: true };
    const { container } = render(<DiscreetModePrompt mode="toggle" reason="r" />, {
      wrapper: MemoryRouter,
    });
    expect(container).toBeEmptyDOMElement();
  });
});
