/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';

const state = vi.hoisted(() => ({
  user: null as null | { id: string },
  invitation: { status: 'sent' } as Record<string, unknown>,
  mutate: vi.fn(),
  navigate: vi.fn(),
  result: undefined as undefined | { status: string },
  error: null as Error | null,
  signOut: vi.fn(),
  useMeta: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: unknown, opts?: Record<string, string>) => {
      const text = typeof fallback === 'string' ? fallback : key;
      return opts ? text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => opts[k] ?? '') : text;
    },
  }),
}));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: state.user, loading: false, signOut: state.signOut }),
}));
vi.mock('@/hooks/useMeta', () => ({ useMeta: state.useMeta }));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => state.navigate }));
vi.mock('@/hooks/useListingClaimInvitation', () => ({
  useListingClaimInvitation: () => ({
    data: state.invitation,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useListingClaimInvitationAction: () => ({
    mutate: state.mutate,
    isPending: false,
    data: state.result,
    error: state.error,
  }),
}));

import ClaimInvitation from '../ClaimInvitation';

const TOKEN = 'a'.repeat(64);
function renderPage() {
  return render(
    <MemoryRouter initialEntries={[`/claim/${TOKEN}`]}>
      <Routes>
        <Route path="/claim/:token" element={<ClaimInvitation />} />
      </Routes>
    </MemoryRouter>,
  );
}

const sent = {
  status: 'sent',
  origin: 'self_service',
  entity_type: 'venues',
  listing_name: 'Bar Example',
  listing_slug: 'bar-example',
  masked_email: 'i***@bar.example',
  requires_requester: true,
};

describe('ClaimInvitation', () => {
  beforeEach(() => {
    state.user = null;
    state.invitation = sent;
    state.mutate.mockReset();
    state.navigate.mockReset();
    state.result = undefined;
    state.error = null;
    state.signOut.mockReset();
    state.useMeta.mockReset();
  });

  it('asks a signed-out visitor to sign in and come back', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Bar Example' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in to take over this listing' }));
    expect(state.navigate).toHaveBeenCalledWith(
      `/auth?redirect=${encodeURIComponent(`/claim/${TOKEN}`)}`,
    );
  });

  it('accepts for a signed-in user', () => {
    state.user = { id: 'u1' };
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Take over this listing' }));
    expect(state.mutate).toHaveBeenCalledWith('accept', expect.any(Object));
  });

  it('lets anyone decline without signing in', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: "This wasn't me" }));
    expect(state.mutate).toHaveBeenCalledWith('decline', expect.any(Object));
  });

  it('explains an expired link', () => {
    state.invitation = { ...sent, status: 'expired' };
    renderPage();
    expect(screen.getByText(/This link has expired/)).toBeTruthy();
  });

  it('still lets an expired outreach link be declined', () => {
    state.invitation = { ...sent, origin: 'outreach', status: 'expired' };
    renderPage();
    expect(screen.getByText(/This link has expired/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "This isn't mine" }));
    expect(state.mutate).toHaveBeenCalledWith('decline', expect.any(Object));
  });

  it('offers no decline on an expired self-service link', () => {
    state.invitation = { ...sent, status: 'expired' };
    renderPage();
    expect(screen.queryByRole('button', { name: "This wasn't me" })).toBeNull();
    expect(screen.queryByRole('button', { name: "This isn't mine" })).toBeNull();
  });

  it('labels the outreach decline the way the email does', () => {
    state.invitation = { ...sent, origin: 'outreach', requires_requester: false };
    renderPage();
    expect(screen.getByRole('button', { name: "This isn't mine" })).toBeTruthy();
    expect(screen.queryByRole('button', { name: "This wasn't me" })).toBeNull();
  });

  it('explains private acceptance and lets a wrong recipient switch accounts', () => {
    state.invitation = {
      ...sent,
      origin: 'outreach',
      private_invitation: true,
      requires_requester: false,
    };
    state.user = { id: 'other' };
    state.error = new Error('Sign in with the verified email that received this invitation');
    renderPage();
    expect(screen.getByText(/stay off the public listing/)).toBeTruthy();
    expect(screen.queryByText(/the address on this listing/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(state.signOut).toHaveBeenCalled();
  });

  it('explains an unknown link', () => {
    state.invitation = { status: 'invalid' };
    renderPage();
    expect(screen.getByText(/This link does not work/)).toBeTruthy();
  });

  it('reports a pending claim after accepting', () => {
    state.user = { id: 'u1' };
    state.result = { status: 'pending' };
    renderPage();
    expect(screen.getByText(/checks every claim/)).toBeTruthy();
  });

  it('ignores a second click while the first request is in flight', () => {
    state.user = { id: 'u1' };
    renderPage();
    const button = screen.getByRole('button', { name: 'Take over this listing' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(state.mutate).toHaveBeenCalledTimes(1);
  });

  it('keeps the page out of search', () => {
    renderPage();
    expect(state.useMeta).toHaveBeenCalledWith({ noIndex: true });
  });

  it('explains a wrong-account error and offers to sign out', () => {
    state.user = { id: 'u1' };
    state.error = new Error('Open this link with the account that requested it');
    renderPage();
    expect(screen.getByRole('alert').textContent).toMatch(/different account/);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(state.signOut).toHaveBeenCalled();
  });

  it('shows other accept errors as they are', () => {
    state.user = { id: 'u1' };
    state.error = new Error('Something else went wrong');
    renderPage();
    expect(screen.getByRole('alert').textContent).toBe('Something else went wrong');
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  });
});
