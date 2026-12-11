import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders, screen } from '@/test/test-utils';
import { PeopleViewSwitch } from '../PeopleViewSwitch';

const { auth } = vi.hoisted(() => ({ auth: { user: { id: 'me' } as { id: string } | null } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));
beforeEach(() => {
  auth.user = { id: 'me' };
});

describe('PeopleViewSwitch', () => {
  it('links the two People views and marks the current one', () => {
    renderWithProviders(<PeopleViewSwitch view="dating" />, { route: '/meet/dating' });
    const nav = screen.getByRole('navigation', { name: 'People view' });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Dating' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Everyone' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Everyone' })).toHaveAttribute('href', '/meet/members');
  });

  it('keeps explicit city and trip context, and drops anything else', () => {
    renderWithProviders(<PeopleViewSwitch view="everyone" />, {
      route: '/de/meet/members?cityId=city-1&tripId=t1&q=private',
    });
    expect(screen.getByRole('link', { name: 'Dating' }).getAttribute('href')).toBe(
      '/de/meet/dating?cityId=city-1&tripId=t1',
    );
  });

  it('is not shown to signed-out visitors, who cannot use Dating', () => {
    auth.user = null;
    renderWithProviders(<PeopleViewSwitch view="everyone" />, { route: '/meet/members' });
    expect(screen.queryByRole('navigation', { name: 'People view' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Dating' })).not.toBeInTheDocument();
  });
});
