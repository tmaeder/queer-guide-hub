/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const auth = vi.hoisted(() => ({ user: { id: 'u1' } as { id: string } | null }));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => vi.fn() }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@/hooks/useIntimateProfile', () => ({ useDatingMarks: () => ({ data: undefined }) }));
vi.mock('@/hooks/useUserDirectoryQuery', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/useUserDirectoryQuery')>()),
  useUserDirectoryQuery: () => ({ data: [], isLoading: false }),
}));
vi.mock('@/components/layout/PageLoadingState', () => ({
  PageLoadingState: () => <div>loading</div>,
}));

import UserDirectory from '../UserDirectory';

const renderPage = () =>
  render(
    <MemoryRouter>
      <UserDirectory embedded />
    </MemoryRouter>,
  );

beforeEach(() => {
  auth.user = { id: 'u1' };
});

describe('UserDirectory', () => {
  it('renders the search and the signed-in empty state for a member', () => {
    renderPage();
    expect(screen.getByLabelText(/search members/i)).toBeInTheDocument();
    expect(screen.getByText(/no members found/i)).toBeInTheDocument();
  });

  it('gives a signed-out visitor with nothing to read one sign-in prompt, no search', () => {
    auth.user = null;
    renderPage();
    expect(screen.getByText('Sign in to see members')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /sign in/i })).toHaveLength(1);
    expect(screen.queryByLabelText(/search members/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/browse public profiles/i)).not.toBeInTheDocument();
  });
});
