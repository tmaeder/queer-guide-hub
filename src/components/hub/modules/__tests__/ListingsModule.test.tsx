/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const state = vi.hoisted(() => ({
  claims: [] as Array<Record<string, unknown>>,
  domainMatch: false,
  mutate: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: unknown) => (typeof fallback === 'string' ? fallback : key),
  }),
}));
vi.mock('@/components/routing/LocalizedLink', () => ({
  LocalizedLink: ({
    to,
    children,
    className,
  }: {
    to: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'admin-1' }, loading: false }),
}));
vi.mock('@/hooks/useAdminRoles', () => ({
  useAdminRoles: () => ({ isAdmin: true, loading: false }),
}));
vi.mock('@/hooks/useListingOwnership', () => ({
  useListingOwnership: () => ({
    data: state.claims,
    isPending: false,
    error: null,
    refetch: vi.fn(),
  }),
  useOwnedListing: () => ({ data: undefined, isLoading: false }),
  useListingOwnershipOptions: () => ({ data: { domain_match: state.domainMatch } }),
  useListingOwnershipAction: () => ({
    mutate: state.mutate,
    isPending: false,
    isSuccess: false,
    error: null,
  }),
}));

import type React from 'react';
import { ListingsModule } from '../ListingsModule';

const claim = {
  id: 'c1',
  entity_type: 'venues',
  entity_id: '11111111-1111-1111-1111-111111111111',
  user_id: 'u2',
  contact_email: 'owner@bar.example',
  listing_name: 'Bar Example',
  evidence_url: 'https://bar.example/team',
  evidence_notes: 'I run this bar, see the team page.',
  status: 'pending',
  review_notes: null,
  created_at: '2026-12-13T00:00:00Z',
  listing_slug: 'bar-example',
};

describe('ListingsModule', () => {
  beforeEach(() => {
    state.claims = [];
    state.domainMatch = false;
    state.mutate.mockReset();
  });

  it('links review rows to the listing slug, not its id', () => {
    state.claims = [claim];
    render(
      <MemoryRouter>
        <ListingsModule review />
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', { name: 'View listing' });
    expect(link.getAttribute('href')).toContain('/venues/bar-example');
    expect(link.getAttribute('href')).not.toContain(claim.entity_id);
  });

  it('offers one-click verification when the email domain matches', () => {
    state.domainMatch = true;
    render(
      <MemoryRouter
        initialEntries={[
          '/hub/listings?type=venues&id=22222222-2222-2222-2222-222222222222&name=Bar%20Example',
        ]}
      >
        <ListingsModule />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Verify with my email domain' }));
    expect(state.mutate).toHaveBeenCalledWith({
      kind: 'domainClaim',
      type: 'venues',
      id: '22222222-2222-2222-2222-222222222222',
    });
  });

  it('hides the domain button when the domain does not match', () => {
    render(
      <MemoryRouter
        initialEntries={[
          '/hub/listings?type=venues&id=22222222-2222-2222-2222-222222222222&name=Bar%20Example',
        ]}
      >
        <ListingsModule />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: 'Verify with my email domain' })).toBeNull();
  });
});
