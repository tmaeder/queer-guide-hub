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
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: unknown, opts?: Record<string, string>) => {
      const text = typeof fallback === 'string' ? fallback : key;
      return opts ? text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => opts[k] ?? '') : text;
    },
  }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: state.user, loading: false }) }));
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
    error: null,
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
  });

  it('asks a signed-out visitor to sign in and come back', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Bar Example' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in to manage this listing' }));
    expect(state.navigate).toHaveBeenCalledWith(`/auth?redirect=/claim/${TOKEN}`);
  });

  it('accepts for a signed-in user', () => {
    state.user = { id: 'u1' };
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Manage this listing' }));
    expect(state.mutate).toHaveBeenCalledWith('accept');
  });

  it('lets anyone decline without signing in', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: "This wasn't me" }));
    expect(state.mutate).toHaveBeenCalledWith('decline');
  });

  it('explains an expired link', () => {
    state.invitation = { ...sent, status: 'expired' };
    renderPage();
    expect(screen.getByText('This link has expired')).toBeTruthy();
  });

  it('explains an unknown link', () => {
    state.invitation = { status: 'invalid' };
    renderPage();
    expect(screen.getByText('This link is not valid')).toBeTruthy();
  });

  it('reports a pending claim after accepting', () => {
    state.user = { id: 'u1' };
    state.result = { status: 'pending' };
    renderPage();
    expect(screen.getByText(/An admin will review it/)).toBeTruthy();
  });
});
