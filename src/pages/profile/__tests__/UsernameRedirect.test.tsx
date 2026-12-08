import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import UsernameRedirect from '../UsernameRedirect';

const auth = vi.hoisted(() => ({ user: { id: 'me' } as { id: string } | null }));
const lookup = vi.hoisted(() => ({ isPending: false, data: 'user-42' as string | null }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));
vi.mock('@/hooks/useUsernameUserId', () => ({ useUsernameUserId: () => lookup }));
const page = vi.hoisted(() => ({
  isPending: false,
  data: null as { user_id: string; username: string } | null,
}));
const hits = vi.hoisted(() => [] as string[][]);
vi.mock('@/hooks/useProfilePage', () => ({
  usePublicLinkPage: () => page,
  recordProfileHit: (...args: string[]) => hits.push(args),
}));
vi.mock('../PublicLinkPage', () => ({
  PublicLinkPage: ({ page: p }: { page: { username: string } }) => <h1>public @{p.username}</h1>,
}));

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
    page.data = null;
    hits.length = 0;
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
  it('shows a signed-out visitor the public link page when the member turned it on', () => {
    auth.user = null;
    page.data = { user_id: 'user-42', username: 'sam' };
    renderAt('/u/sam?qr=1');
    expect(screen.getByRole('heading')).toHaveTextContent('public @sam');
    expect(hits).toEqual([['user-42', 'qr']]);
  });
  it('counts a QR scan for a member and forwards', () => {
    renderAt('/u/sam?qr=1');
    expect(screen.getByTestId('at')).toHaveTextContent('/user/user-42');
    expect(hits).toEqual([['user-42', 'qr']]);
  });
  it('says so when the handle is unknown', () => {
    lookup.data = null;
    renderAt('/u/nobody');
    expect(screen.getByRole('heading')).toHaveTextContent('No member with this username');
  });
});
