import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import UsernameRedirect from '../UsernameRedirect';

const auth = vi.hoisted(() => ({ user: { id: 'me' } as { id: string } | null }));
const lookup = vi.hoisted(() => ({ isPending: false, data: 'user-42' as string | null }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));
vi.mock('@/hooks/useUsernameUserId', () => ({ useUsernameUserId: () => lookup }));

function Where() {
  const location = useLocation();
  return <p data-testid="at">{location.pathname + location.search}</p>;
}
const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/u/:username" element={<UsernameRedirect />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );

describe('UsernameRedirect', () => {
  beforeEach(() => {
    auth.user = { id: 'me' };
    lookup.data = 'user-42';
  });
  it('forwards a known handle to the profile', () => {
    renderAt('/u/sam');
    expect(screen.getByTestId('at')).toHaveTextContent('/user/user-42');
  });
  it('sends signed-out scanners to sign in and back', () => {
    auth.user = null;
    renderAt('/u/sam');
    expect(screen.getByTestId('at')).toHaveTextContent('/auth?redirect=%2Fu%2Fsam');
  });
  it('says so when the handle is unknown', () => {
    lookup.data = null;
    renderAt('/u/nobody');
    expect(screen.getByRole('heading')).toHaveTextContent('No member with this username');
  });
});
