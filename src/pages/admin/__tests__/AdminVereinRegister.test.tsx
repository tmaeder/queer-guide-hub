import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('@/lib/featureFlags', () => ({ ASSOCIATION_MEMBERSHIP_ENABLED: true }));

const soon = new Date(Date.now() + 10 * 86_400_000).toISOString();
const row = (o: Record<string, unknown>) => ({
  id: String(o.id),
  user_id: 'u',
  display_name: null,
  email: 'x@example.com',
  kategorie: 'aktiv',
  status: 'active',
  beitrag_modus: 'standard',
  jahresbeitrag_cents: 5000,
  organisation_name: null,
  organization_id: null,
  organization_slug: null,
  consent_public_name: false,
  paid_through: null,
  last_payment_at: null,
  applied_at: '2026-12-01T00:00:00Z',
  admitted_at: '2026-01-01T00:00:00Z',
  revocable_until: '2026-01-31T00:00:00Z',
  decision_note: null,
  ends_at: null,
  revoked_at: null,
  refunded_at: null,
  has_subscription: true,
  ...o,
});
const rows = [
  row({ id: 1, display_name: 'Alex' }),
  row({
    id: 2,
    display_name: 'Sam',
    kategorie: 'foerder',
    jahresbeitrag_cents: 25000,
    admitted_at: new Date().toISOString(),
    revocable_until: soon,
  }),
  row({ id: 3, display_name: 'Kim', status: 'lapsed' }),
  row({ id: 4, display_name: 'Jo', status: 'cancelled' }),
];

vi.mock('@/hooks/useAssociationMembership', () => ({
  formatChf: (c: number) => `CHF ${c / 100}`,
  useBoardMemberships: () => ({ data: rows, isLoading: false, error: null }),
  useDecideMembership: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

import AdminVerein from '../AdminVerein';

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/admin/verein']}>
      <AdminVerein />
    </MemoryRouter>,
  );

describe('AdminVerein register', () => {
  it('shows key figures from the register', () => {
    renderPage();
    // 2 active-category members (Alex active, Kim lapsed); 1 supporting (Sam)
    expect(screen.getByText('Active members (vote)').previousSibling?.textContent).toBe('2');
    expect(screen.getByText('Supporting members').previousSibling?.textContent).toBe('1');
    // Income counts only members in good standing: Alex 50 + Sam 250
    expect(screen.getByText('Annual fees (current members)').previousSibling?.textContent).toBe(
      'CHF 300',
    );
  });

  it('lists only admissions still inside the revocation window', () => {
    renderPage();
    const section = screen.getByRole('heading', { name: /New members/ }).closest('section')!;
    expect(within(section).getByText(/Sam/)).toBeInTheDocument();
    expect(within(section).queryByText(/Alex/)).not.toBeInTheDocument();
    expect(within(section).getByRole('button', { name: 'Revoke admission' })).toBeInTheDocument();
  });

  it('filters and searches the register', () => {
    renderPage();
    const table = () => screen.getByRole('table');
    // default: members (active + lapsed), not the ended one
    expect(within(table()).queryByText('Jo')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Ended/ }));
    expect(within(table()).getByText('Jo')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^All/ }));
    fireEvent.change(screen.getByLabelText('Search the register'), { target: { value: 'kim' } });
    expect(within(table()).getByText('Kim')).toBeInTheDocument();
    expect(within(table()).queryByText('Alex')).not.toBeInTheDocument();
  });

  it('offers the CSV export', () => {
    renderPage();
    expect(screen.getByRole('button', { name: /Export register/ })).toBeEnabled();
  });
});
