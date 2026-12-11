/**
 * @vitest-environment jsdom
 */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { authState } = vi.hoisted(() => ({
  authState: { user: { id: 'user-1' } as { id: string } | null, loading: false },
}));

vi.mock('@/components/meet/MeetNav', () => ({ MeetNavBar: () => null }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => authState }));
vi.mock('@/hooks/useMeta', () => ({ useMeta: () => {} }));
vi.mock('@/hooks/useIntentLocation', () => ({
  useIntentLocation: () => ({ cityId: undefined, loading: false }),
}));
vi.mock('../UserDirectory', () => ({ default: () => <div>member directory</div> }));

import Community from '../Community';

function renderMembers(path = '/meet/members') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Community tab="members" />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  authState.user = { id: 'user-1' };
});

describe('Community members (/meet/members) — the Everyone view of People', () => {
  it('shares the People heading and switch with Dating, and keeps city context on it', async () => {
    renderMembers('/meet/members?cityId=c1');
    expect(screen.getByRole('heading', { level: 1, name: 'People' })).toBeInTheDocument();
    const views = screen.getByRole('navigation', { name: 'People view' });
    expect(views).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Everyone' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Dating' })).toHaveAttribute(
      'href',
      '/meet/dating?cityId=c1',
    );
    expect(await screen.findByText('member directory')).toBeInTheDocument();
  });

  it('shows signed-out visitors the directory without a Dating switch', async () => {
    authState.user = null;
    renderMembers();
    expect(screen.getByRole('heading', { level: 1, name: 'People' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'People view' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Dating' })).not.toBeInTheDocument();
    expect(await screen.findByText('member directory')).toBeInTheDocument();
  });
});
