/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'me', email: 'me@x.co' }, signOut: vi.fn() }),
}));
vi.mock('@/hooks/useSosCount', () => ({ useSosCount: () => ({ ready: true, on: 0, total: 0 }) }));
vi.mock('@/hooks/useProfile', () => ({ useProfile: () => ({ profile: null }) }));
vi.mock('@/hooks/useAdminRoles', () => ({
  useAdminRoles: () => ({ isAdmin: false, isModerator: false }),
}));
vi.mock('@/hooks/useSiteBranding', () => ({ useSiteBranding: () => ({}) }));
vi.mock('@/hooks/useCompactHeader', () => ({ useCompactHeader: () => false }));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => false }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, fallback?: string, opts?: { count?: number }) =>
      (fallback ?? k).replace('{{count}}', String(opts?.count ?? '')),
  }),
}));
vi.mock('@/components/search/UniversalSearchBar', () => ({ UniversalSearchBar: () => null }));
vi.mock('@/components/hub/HubMenu', () => ({ HeaderHub: () => null }));
vi.mock('@/components/auth/AuthDialog', () => ({ AuthDialog: () => null }));
vi.mock('@/components/brand/Wordmark', () => ({ Wordmark: () => null }));

import { Header } from '../Header';

async function openMenu() {
  render(
    <MemoryRouter>
      <Header />
    </MemoryRouter>,
  );
  const trigger = await screen.findByRole('button', { name: 'Open user menu' });
  await userEvent.click(trigger);
}

describe('Header user menu', () => {
  // Hub sections and Visible nearby live in the header Hub menu, not here.
  it('links profile, lists every settings section in place, no Hub entries', async () => {
    await openMenu();
    const menu = screen.getByRole('dialog', { name: 'You' });
    const hrefs = within(menu)
      .getAllByRole('link')
      .map((el) => el.getAttribute('href'));
    expect(hrefs).toContain('/user/me');
    expect(hrefs).not.toContain('/settings');
    expect(hrefs).not.toContain('/hub');
    expect(hrefs).not.toContain('/hub/friends');
    // Sections sit inside collapsed groups: in the DOM, hidden until opened.
    expect(
      within(menu).getByRole('button', { name: 'Notifications', hidden: true }),
    ).toBeInTheDocument();
    expect(
      within(menu).getByRole('button', { name: 'Your account', hidden: true }),
    ).toBeInTheDocument();
  });
});
