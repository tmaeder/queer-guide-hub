/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ClaimOrRegister from '../ClaimOrRegister';

const auth = vi.hoisted(() => ({ user: null as { id: string } | null, loading: false }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }),
}));

function renderGuide(locale = '') {
  render(
    <MemoryRouter initialEntries={[`${locale}/claim-or-register`]}>
      <ClaimOrRegister />
    </MemoryRouter>,
  );
}

function authDestination(name: string) {
  const href = screen.getByRole('link', { name }).getAttribute('href');
  const url = new URL(href!, 'https://queer.guide');
  expect(url.pathname).toBe('/auth');
  return url.searchParams;
}

beforeEach(() => {
  auth.user = null;
  auth.loading = false;
});

describe('ClaimOrRegister membership journey', () => {
  it.each(['', '/de'])('returns new and existing members to their guide in %s', (locale) => {
    renderGuide(locale);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Claim ownership or register something new',
    );
    const signup = authDestination('Join Queer Guide');
    expect(signup.get('mode')).toBe('signup');
    expect(signup.get('redirect')).toBe(`${locale}/claim-or-register#your-route`);
    const signin = authDestination('Sign in');
    expect(signin.get('mode')).toBeNull();
    expect(signin.get('redirect')).toBe(`${locale}/claim-or-register#your-route`);
    expect(authDestination('Sign in to claim a listing').get('redirect')).toBe(`${locale}/search`);
    expect(authDestination('Sign in to add something new').get('redirect')).toBe(
      `${locale}/submit`,
    );
    for (const [name, destination] of [
      ['Venue or accommodation', '/submit/venue'],
      ['Organisation', '/submit/organization'],
      ['Event', '/submit/event'],
      ['Product or service', '/submit/product'],
    ] as const) {
      expect(authDestination(name).get('redirect')).toBe(`${locale}${destination}`);
    }
    expect(screen.getByRole('link', { name: 'Get help with a claim' })).toHaveAttribute(
      'href',
      `${locale}/contact?category=support`,
    );
  });

  it.each(['', '/de'])('gives signed-in members direct next steps in %s', (locale) => {
    auth.user = { id: 'member' };
    renderGuide(locale);
    expect(screen.getByRole('heading', { name: 'Your member account is ready' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Join Queer Guide' })).not.toBeInTheDocument();
    for (const [name, destination] of [
      ['Find a listing to claim', '/search'],
      ['My listings', '/hub/listings'],
      ['Add something new', '/submit'],
      ['Event', '/submit/event'],
    ] as const) {
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', `${locale}${destination}`);
    }
    expect(screen.getByRole('link', { name: 'Choose your route' })).toHaveAttribute(
      'href',
      '#your-route',
    );
  });

  it('illustrates both sequences with credited everyday photographs and honest review expectations', () => {
    renderGuide();
    const claim = screen.getByRole('region', { name: 'Claim an existing listing' });
    const registration = screen.getByRole('region', { name: 'Register something new' });
    expect(claim.querySelector('ol')).toHaveAttribute('start', '2');
    expect(registration.querySelector('ol')).toHaveAttribute('start', '2');
    expect(screen.getByRole('heading', { name: 'Show your connection' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Send it for review' })).toBeVisible();
    expect(screen.getByText(/Some claims need admin review/)).toBeVisible();
    expect(screen.getByText(/submit them for moderation/)).toBeVisible();
    expect(screen.getAllByRole('img')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Anthony Dalesandro / Pexels' })).toHaveAttribute(
      'href',
      'https://www.pexels.com/photo/friendly-cafe-owners-behind-the-counter-34164498/',
    );
    expect(screen.getByRole('link', { name: 'Pavel Danilyuk / Pexels' })).toHaveAttribute(
      'href',
      'https://www.pexels.com/photo/smiling-friends-playing-board-game-on-table-8111365/',
    );
  });
});
