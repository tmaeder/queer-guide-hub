import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ListingsModule } from '../modules/ListingsModule';
import type { ListingOwnerClaim } from '@/lib/listingOwnership';

const state = vi.hoisted(() => ({
  claims: [] as ListingOwnerClaim[],
  admin: false,
  userId: 'owner',
  mutate: vi.fn(),
  actionError: null as Error | null,
  options: {
    domain_match: false,
    domain_instant: false,
    listed_email_masked: null as string | null,
    code_available: false,
  },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: unknown, opts?: Record<string, string>) => {
      const text = typeof fallback === 'string' ? fallback : key;
      return opts ? text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => opts[k] ?? '') : text;
    },
  }),
}));
vi.mock('@/components/hub/modules/ClaimOutreachPanel', () => ({
  ClaimOutreachPanel: () => <div>Outreach panel</div>,
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: state.userId } }) }));
vi.mock('@/hooks/useAdminRoles', () => ({
  useAdminRoles: () => ({ isAdmin: state.admin, loading: false }),
}));
vi.mock('@/hooks/useListingOwnership', () => ({
  useListingOwnership: () => ({ data: state.claims, isPending: false, error: null }),
  useListingOwnershipOptions: () => ({ data: state.options }),
  useListingOwnershipAction: () => ({
    mutate: state.mutate,
    isPending: false,
    isSuccess: false,
    error: state.actionError,
  }),
  useOwnedListing: () => ({
    data: {
      name: 'Test venue',
      slug: 'test-venue',
      updated_at: '2026-12-12T12:00:00Z',
      values: { name: 'Test venue', description: 'Before' },
    },
    isPending: false,
    error: null,
  }),
}));

const claim: ListingOwnerClaim = {
  id: 'claim-1',
  user_id: 'owner',
  contact_email: 'owner@example.org',
  entity_type: 'venues',
  entity_id: '10000000-0000-0000-0000-000000000001',
  listing_name: 'Test venue',
  evidence_url: 'https://example.org/team',
  evidence_notes: 'Official owner evidence for review.',
  status: 'pending',
  review_notes: null,
  created_at: '2026-12-12T12:00:00Z',
};
const renderModule = (path = '/hub/listings', review = false) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <ListingsModule review={review} />
    </MemoryRouter>,
  );

beforeEach(() => {
  state.claims = [];
  state.admin = false;
  state.userId = 'owner';
  state.mutate.mockReset();
  state.actionError = null;
  state.options = {
    domain_match: false,
    domain_instant: false,
    listed_email_masked: null,
    code_available: false,
  };
});

describe('listing ownership workspace', () => {
  it('submits official evidence with canonical listing identity', async () => {
    renderModule(`/hub/listings?type=venues&id=${claim.entity_id}&name=Test+venue`);
    await userEvent.type(
      screen.getByLabelText('Official evidence URL'),
      'https://example.org/team',
    );
    await userEvent.type(
      screen.getByLabelText('Your role and how we can verify it'),
      'I run this venue; official team page confirms my role.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Request verification' }));
    expect(state.mutate).toHaveBeenCalledWith({
      kind: 'request',
      type: 'venues',
      id: claim.entity_id,
      evidenceUrl: 'https://example.org/team',
      notes: 'I run this venue; official team page confirms my role.',
    });
  });

  it.each(['pending', 'rejected', 'revoked', 'withdrawn'] as const)(
    'never offers editing for %s claims',
    (status) => {
      state.claims = [{ ...claim, status }];
      renderModule();
      expect(screen.queryByRole('button', { name: 'Edit listing' })).toBeNull();
    },
  );

  it('saves only changed fields with optimistic version and claim id', async () => {
    state.claims = [{ ...claim, status: 'verified' }];
    renderModule();
    await userEvent.click(screen.getByRole('button', { name: 'Edit listing' }));
    await userEvent.clear(screen.getByLabelText('Description'));
    await userEvent.type(screen.getByLabelText('Description'), 'Owner update');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(state.mutate).toHaveBeenCalledWith(
      {
        kind: 'update',
        claimId: claim.id,
        changes: { description: 'Owner update' },
        updatedAt: '2026-12-12T12:00:00Z',
      },
      expect.any(Object),
    );
  });

  it('requires explicit confirmation before withdrawing verified ownership', async () => {
    state.claims = [{ ...claim, status: 'verified' }];
    renderModule();
    await userEvent.click(screen.getByRole('button', { name: 'Withdraw claim' }));
    expect(state.mutate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm withdrawal' }));
    expect(state.mutate).toHaveBeenCalledWith({ kind: 'withdraw', claimId: claim.id });
  });

  it('shows outreach only to admins on the review page', () => {
    state.admin = true;
    const { unmount } = renderModule('/admin/ownership', true);
    expect(screen.getByText('Outreach panel')).toBeInTheDocument();
    unmount();
    renderModule('/hub/listings', false);
    expect(screen.queryByText('Outreach panel')).not.toBeInTheDocument();
  });

  it('hides outreach from non-admins on the review page', () => {
    renderModule('/admin/ownership', true);
    expect(screen.queryByText('Outreach panel')).not.toBeInTheDocument();
  });

  it('requires review findings and blocks staff self-approval', async () => {
    state.claims = [claim];
    state.admin = true;
    renderModule('/admin/ownership', true);
    await userEvent.type(
      screen.getByLabelText('Verification findings / reason'),
      'Confirmed via official contact.',
    );
    expect(screen.getByRole('button', { name: 'Verify owner' })).toBeDisabled();
  });

  it('lets independent admin review supplied evidence', async () => {
    state.claims = [claim];
    state.admin = true;
    state.userId = 'admin';
    renderModule('/admin/ownership', true);
    expect(screen.getByRole('button', { name: 'Verify owner' })).toBeDisabled();
    await userEvent.type(
      screen.getByLabelText('Verification findings / reason'),
      'Confirmed via official contact.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Verify owner' }));
    expect(state.mutate).toHaveBeenCalledWith({
      kind: 'review',
      claimId: claim.id,
      decision: 'verified',
      notes: 'Confirmed via official contact.',
    });
    expect(screen.getByRole('link', { name: 'Review official evidence' })).toHaveAttribute(
      'rel',
      'noopener noreferrer',
    );
  });

  it('rejects unsupported or malformed claim links', () => {
    renderModule('/hub/listings?type=countries&id=bad');
    expect(screen.getByRole('alert')).toHaveTextContent('Invalid listing link');
    expect(screen.queryByRole('button', { name: 'Request verification' })).toBeNull();
  });

  it('shows server permission and conflict failures', () => {
    state.claims = [{ ...claim, status: 'verified' }];
    state.actionError = new Error('Listing changed. Reload before saving.');
    renderModule();
    expect(screen.getByRole('alert')).toHaveTextContent('Listing changed. Reload before saving.');
  });

  it('links review rows to the listing slug, not its id', () => {
    state.admin = true;
    state.claims = [{ ...claim, listing_slug: 'test-venue' }];
    renderModule('/admin/ownership', true);
    const link = screen.getByRole('link', { name: 'View listing' });
    expect(link.getAttribute('href')).toContain('/venues/test-venue');
    expect(link.getAttribute('href')).not.toContain(claim.entity_id);
  });

  const claimPath = `/hub/listings?type=venues&id=${claim.entity_id}&name=Test+venue`;

  it('offers one-click verification when the email domain matches instantly', async () => {
    state.options = { ...state.options, domain_match: true, domain_instant: true };
    renderModule(claimPath);
    await userEvent.click(screen.getByRole('button', { name: 'Verify with my email domain' }));
    expect(state.mutate).toHaveBeenCalledWith({
      kind: 'domainClaim',
      type: 'venues',
      id: claim.entity_id,
    });
  });

  it('sends a domain claim for admin review when the match is not instant', async () => {
    state.options = { ...state.options, domain_match: true, domain_instant: false };
    renderModule(claimPath);
    expect(screen.queryByRole('button', { name: 'Verify with my email domain' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Claim with my email domain' }));
    expect(state.mutate).toHaveBeenCalledWith({
      kind: 'domainClaim',
      type: 'venues',
      id: claim.entity_id,
    });
  });

  it('hides the domain button when the domain does not match', () => {
    renderModule(claimPath);
    expect(screen.queryByRole('button', { name: /email domain/ })).toBeNull();
  });

  it('offers to email a link to the listed address', async () => {
    state.options = {
      domain_match: false,
      domain_instant: false,
      listed_email_masked: 'i***@bar.example',
      code_available: true,
    };
    renderModule(claimPath);
    await userEvent.click(screen.getByRole('button', { name: 'Email a link to i***@bar.example' }));
    expect(state.mutate).toHaveBeenCalledWith({
      kind: 'requestCode',
      type: 'venues',
      id: claim.entity_id,
    });
  });

  it('hides the email-link block when the listing has no email', () => {
    renderModule(claimPath);
    expect(screen.queryByRole('button', { name: /Email a link/ })).toBeNull();
  });
});
