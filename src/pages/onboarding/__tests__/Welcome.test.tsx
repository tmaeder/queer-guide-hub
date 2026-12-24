/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const mockNavigate = vi.fn();
const mockEmit = vi.fn();
const mockUpdateProfile = vi.fn().mockResolvedValue({ error: null });

let authState: { user: unknown; loading: boolean } = { user: { id: 'u1' }, loading: false };
let profileState: Record<string, unknown> | null = {
  username: 'member1234',
  avatar_config: { skinTone: 'brown' },
};

vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => mockNavigate }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: authState.user,
    loading: authState.loading,
    hasPasskey: false,
    enrollPasskey: vi.fn(),
  }),
}));
vi.mock('@/hooks/useProfile', () => ({
  useProfile: () => ({ profile: profileState, updateProfile: mockUpdateProfile }),
}));
vi.mock('@/hooks/useSignupFunnel', () => ({ useSignupFunnel: () => ({ emit: mockEmit }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
const mockSaveAll = vi.fn().mockResolvedValue(null);
vi.mock('@/lib/unsavedChanges', () => ({ saveAllUnsaved: () => mockSaveAll() }));

// Expose the shell's controls so the steps can be driven.
vi.mock('@/components/ui/StepperShell', () => ({
  StepperShell: ({
    children,
    onNext,
    onSkip,
  }: {
    children: React.ReactNode;
    onNext?: () => void;
    onSkip?: () => void;
  }) => (
    <>
      {children}
      <button data-testid="next" onClick={onNext}>
        next
      </button>
      <button data-testid="skip" onClick={onSkip}>
        skip
      </button>
    </>
  ),
}));

// UsernameSelector hits supabase.functions.invoke.
vi.mock('@/components/auth/UsernameSelector', () => ({
  UsernameSelector: ({ value }: { value: string | null }) => (
    <div data-testid="username-selector">{value}</div>
  ),
}));
vi.mock('@/components/profile/AvatarChooser', () => ({
  AvatarChooser: () => <div data-testid="avatar-pick" />,
}));
vi.mock('@/components/people/InterestPicker', () => ({
  InterestPicker: () => <div data-testid="interest-picker" />,
}));
vi.mock('@/components/profile/ProfileEditor', () => ({
  default: ({ section }: { section: string }) => <div data-testid={`editor-${section}`} />,
}));

import Welcome from '../Welcome';

const renderAt = (path = '/onboarding/welcome') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Welcome />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  authState = { user: { id: 'u1' }, loading: false };
  profileState = { username: 'member1234', avatar_config: { skinTone: 'brown' } };
});

describe('Welcome — profile step', () => {
  it('opens on the profile step, prefilled from what the trigger assigned', () => {
    renderAt();
    expect(screen.getByTestId('username-selector')).toHaveTextContent('member1234');
    expect(screen.getByTestId('avatar-pick')).toBeInTheDocument();
  });

  it('does not write the profile when the user changes nothing', async () => {
    renderAt();
    fireEvent.click(screen.getByTestId('next'));
    await waitFor(() => expect(mockUpdateProfile).not.toHaveBeenCalled());
  });
});

describe('Welcome — finishing', () => {
  it('saves body/dating drafts on Continue and stays put when that fails', async () => {
    renderAt();
    fireEvent.click(screen.getByTestId('next')); // profile -> identity
    await screen.findByTestId('editor-identity');
    mockSaveAll.mockResolvedValueOnce('Could not save');
    fireEvent.click(screen.getByTestId('next'));
    await waitFor(() => expect(mockSaveAll).toHaveBeenCalled());
    expect(screen.getByTestId('editor-identity')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('next'));
    expect(await screen.findByTestId('editor-body')).toBeInTheDocument();
  });

  it('asks interests inside the wizard and ends there (no separate trust step)', async () => {
    // Personalize used to leave the wizard for /onboarding/search, and a
    // content-free "Trust tier" step followed it.
    renderAt();
    fireEvent.click(screen.getByTestId('next')); // profile -> identity
    await screen.findByTestId('editor-identity');
    fireEvent.click(screen.getByTestId('skip')); // identity -> body (skip = this step only)
    await screen.findByTestId('editor-body');
    fireEvent.click(screen.getByTestId('next')); // body -> dating
    await screen.findByTestId('editor-dating');
    fireEvent.click(screen.getByTestId('next')); // dating -> passkey
    fireEvent.click(await screen.findByTestId('next')); // passkey -> interests
    expect(await screen.findByTestId('interest-picker')).toBeInTheDocument();
    expect(screen.queryByText('Open personalization')).not.toBeInTheDocument();
    expect(screen.queryByText(/Trust grows with you/)).not.toBeInTheDocument();
  });

  it('stamps onboarding_completed_at when SKIPPED', async () => {
    // A skipped onboarding is a finished one. Recording only completions
    // would re-show this flow on every OAuth return, forever.
    renderAt();
    fireEvent.click(screen.getByTestId('skip'));

    await waitFor(() => expect(mockUpdateProfile).toHaveBeenCalled());
    expect(mockUpdateProfile.mock.calls[0][0]).toHaveProperty('onboarding_completed_at');
    expect(mockEmit).toHaveBeenCalledWith('onboarding_skipped');
  });

  it('honours ?redirect= instead of always going home', async () => {
    renderAt('/onboarding/welcome?redirect=%2Ftravel');
    fireEvent.click(screen.getByTestId('skip'));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/travel', { replace: true }));
  });

  it('falls back to / with no redirect param', async () => {
    renderAt();
    fireEvent.click(screen.getByTestId('skip'));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/', { replace: true }));
  });

  it('refuses an off-site redirect', async () => {
    renderAt('/onboarding/welcome?redirect=https%3A%2F%2Fevil.com');
    fireEvent.click(screen.getByTestId('skip'));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/', { replace: true }));
  });
});

describe('Welcome — auth gate', () => {
  it('sends an anonymous visitor to /auth', async () => {
    authState = { user: null, loading: false };
    renderAt();
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/auth', { replace: true }));
  });
});
