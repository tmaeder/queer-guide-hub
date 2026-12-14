/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ClaimOrRegister from '../ClaimOrRegister';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }),
}));

describe('ClaimOrRegister', () => {
  it.each(['', '/de'])(
    'keeps claim and registration destinations usable for guests in %s',
    (locale) => {
      render(
        <MemoryRouter initialEntries={[`${locale}/claim-or-register`]}>
          <ClaimOrRegister />
        </MemoryRouter>,
      );
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
        'Claim ownership or register something new',
      );
      expect(screen.getByRole('link', { name: 'Request ownership' })).toHaveAttribute(
        'href',
        `${locale}/contact?category=support`,
      );
      for (const [name, path] of [
        ['Find your listing', '/search'],
        ['Sign in or create an account', '/auth'],
        ['Venue or accommodation', '/submit/venue'],
        ['Organisation', '/submit/organization'],
        ['Event', '/submit/event'],
        ['Product or service', '/submit/product'],
        ['Add something new', '/submit'],
      ]) {
        expect(screen.getByRole('link', { name, exact: true })).toHaveAttribute(
          'href',
          path === '/auth' ? path : `${locale}${path}`,
        );
      }
      expect(
        screen.getByText(/does not automatically grant ownership or editing access/),
      ).toBeVisible();
      expect(screen.getByText(/submit them for moderation/)).toBeVisible();
    },
  );
});
