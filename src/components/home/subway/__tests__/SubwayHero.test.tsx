import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const auth = vi.hoisted(() => ({ user: null as null | { id: string }, loading: false }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('../HeroSearch', () => ({ HeroSearch: () => <input aria-label="Search" /> }));
vi.mock('../HomeCityFeature', () => ({ HomeCityFeature: () => null }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }),
}));

import { SubwayHero } from '../SubwayHero';

describe('homepage registration', () => {
  beforeEach(() => {
    auth.user = null;
    auth.loading = false;
  });

  it('offers a free account with a useful destination, preserving browsing links', () => {
    render(
      <MemoryRouter>
        <SubwayHero />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Create free account' })).toHaveAttribute(
      'href',
      '/auth?mode=signup&source=home_hero&redirect=%2Fhub%2Fsaved',
    );
    expect(screen.getByText('Save places and events. Build your next trip.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Browse places' })).toHaveAttribute('href', '/venues');
  });

  it('does not prompt members to register again', () => {
    auth.user = { id: 'member' };
    render(
      <MemoryRouter>
        <SubwayHero />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('link', { name: 'Create free account' })).not.toBeInTheDocument();
  });

  it('keeps signup on the shared auth route in another language', () => {
    render(
      <MemoryRouter initialEntries={['/de']}>
        <SubwayHero />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Create free account' })).toHaveAttribute(
      'href',
      '/auth?mode=signup&source=home_hero&redirect=%2Fhub%2Fsaved',
    );
  });

  it('waits for auth before showing the registration prompt', () => {
    auth.loading = true;
    render(
      <MemoryRouter>
        <SubwayHero />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('link', { name: 'Create free account' })).not.toBeInTheDocument();
  });
});
