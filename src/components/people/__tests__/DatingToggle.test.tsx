import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithProviders, screen } from '@/test/test-utils';
import { DatingToggle } from '../DatingToggle';

const { auth, nav } = vi.hoisted(() => ({
  auth: { user: { id: 'me' } as { id: string } | null },
  nav: vi.fn(),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => nav }));
beforeEach(() => {
  auth.user = { id: 'me' };
  nav.mockReset();
});

describe('DatingToggle', () => {
  it('off: turns dating on, keeping explicit city/trip context and nothing else', () => {
    renderWithProviders(<DatingToggle on={false} />, {
      route: '/meet/members?cityId=c1&tripId=t1&q=private',
    });
    const toggle = screen.getByRole('button', { name: 'Dating' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(nav).toHaveBeenCalledWith('/meet/dating?cityId=c1&tripId=t1');
  });

  it('on: pressed, and turns back to everyone', () => {
    renderWithProviders(<DatingToggle on />, { route: '/meet/dating' });
    const toggle = screen.getByRole('button', { name: 'Dating' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(toggle);
    expect(nav).toHaveBeenCalledWith('/meet/members');
  });

  it('is not shown to signed-out visitors, who cannot use dating', () => {
    auth.user = null;
    renderWithProviders(<DatingToggle on={false} />, { route: '/meet/members' });
    expect(screen.queryByRole('button', { name: 'Dating' })).not.toBeInTheDocument();
  });
});
