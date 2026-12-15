import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const mockSignInWithOAuth = vi.fn();
const mockEmit = vi.fn();

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ signInWithOAuth: mockSignInWithOAuth }),
}));

vi.mock('@/hooks/useSignupFunnel', () => ({
  useSignupFunnel: () => ({ emit: mockEmit }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_k: string, d: string) => d }),
}));

import { OAuthButtons } from '../OAuthButtons';

describe('OAuthButtons', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    window.history.replaceState({}, '', '/auth');
  });

  it('should render the Apple button only (Google is not enabled in Supabase)', () => {
    render(<OAuthButtons />);
    expect(screen.getByText('Continue with Apple')).toBeInTheDocument();
    expect(screen.queryByText('Continue with Google')).not.toBeInTheDocument();
  });

  it('should call signInWithOAuth with apple on click', async () => {
    mockSignInWithOAuth.mockResolvedValue({ error: null });
    render(<OAuthButtons />);
    fireEvent.click(screen.getByText('Continue with Apple'));
    expect(mockSignInWithOAuth).toHaveBeenCalledWith('apple');
  });

  it('should emit oauth_start event', async () => {
    mockSignInWithOAuth.mockResolvedValue({ error: null });
    render(<OAuthButtons />);
    fireEvent.click(screen.getByText('Continue with Apple'));
    expect(mockEmit).toHaveBeenCalledWith('oauth_start', { provider: 'apple' });
  });

  it('keeps the requested destination across Apple sign-in', () => {
    window.history.replaceState({}, '', '/auth?redirect=%2Fde%2Fevents%3Fcity%3DBerlin');
    mockSignInWithOAuth.mockResolvedValue({ error: null });
    render(<OAuthButtons />);
    fireEvent.click(screen.getByText('Continue with Apple'));
    expect(window.sessionStorage.getItem('qg:auth:return_path')).toBe('/de/events?city=Berlin');
  });

  it('clears stale destinations when given an unsafe redirect', () => {
    window.sessionStorage.setItem('qg:auth:return_path', '/old-trip');
    window.history.replaceState({}, '', '/auth?redirect=https%3A%2F%2Fevil.example');
    mockSignInWithOAuth.mockResolvedValue({ error: null });
    render(<OAuthButtons />);
    fireEvent.click(screen.getByText('Continue with Apple'));
    expect(window.sessionStorage.getItem('qg:auth:return_path')).toBeNull();
  });

  it('should call onError when sign-in fails', async () => {
    const onError = vi.fn();
    mockSignInWithOAuth.mockResolvedValue({ error: { message: 'Popup closed' } });
    render(<OAuthButtons onError={onError} />);
    fireEvent.click(screen.getByText('Continue with Apple'));
    await waitFor(() => expect(onError).toHaveBeenCalledWith('Popup closed'));
  });

  it('should disable the button while loading', async () => {
    let resolve: (value: unknown) => void;
    mockSignInWithOAuth.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    render(<OAuthButtons />);
    fireEvent.click(screen.getByText('Continue with Apple'));
    expect(screen.getByText('Continue with Apple').closest('button')).toBeDisabled();
    resolve!({ error: null });
  });
});
