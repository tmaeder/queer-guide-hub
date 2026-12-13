/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { BudgetItem } from '@/hooks/useTripBudget';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, d?: string | Record<string, unknown>) => {
      if (typeof d === 'string') return d;
      const def = typeof d?.defaultValue === 'string' ? d.defaultValue : k;
      return def.replace(/\{\{(\w+)\}\}/g, (_, v) => String(d?.[v] ?? ''));
    },
  }),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u2' } }) }));
vi.mock('@/hooks/useFxRates', () => ({ useFxRates: () => ({ data: new Map() }) }));
vi.mock('../BookingActivitySection', () => ({ BookingActivitySection: () => null }));
vi.mock('../BundledCheckoutDialog', () => ({ BundledCheckoutDialog: () => null }));
vi.mock('../EstimateCostsDialog', () => ({ EstimateCostsDialog: () => null }));

const base: Omit<BudgetItem, 'id'> = {
  trip_id: 't1',
  place_id: null,
  paid_by: 'u1',
  split_among: ['u1', 'u2'],
  title: 'Dinner',
  amount: 60,
  currency: 'EUR',
  category: 'food',
  date: '2026-12-01',
  receipt_url: null,
  split_mode: 'percentage',
  split_shares: { u1: 25, u2: 75 },
  is_reimbursement: false,
  notes: 'Booked ahead',
  created_at: '2026-12-01T00:00:00Z',
};

const items: BudgetItem[] = [
  { ...base, id: 'e1' },
  {
    ...base,
    id: 'p1',
    title: 'stored title',
    amount: 15,
    paid_by: 'u2',
    split_among: ['u1'],
    split_mode: 'evenly',
    split_shares: null,
    is_reimbursement: true,
    notes: null,
  },
];

vi.mock('@/hooks/useTripBudget', () => ({
  useTripBudget: () => ({
    items,
    summary: {
      totalByCategory: { food: { EUR: 60 } },
      totalByCurrency: { EUR: 60 },
      totalConverted: 60,
      totalByCategoryConverted: { food: 60 },
      unconvertedCount: 0,
    },
    isLoading: false,
  }),
  useBudgetMutations: () => ({
    addBudgetItem: { mutateAsync: vi.fn(), isPending: false },
    updateBudgetItem: { mutateAsync: vi.fn(), isPending: false },
    deleteBudgetItem: { mutate: vi.fn(), isPending: false },
  }),
}));

import { BudgetTab } from '../BudgetTab';

const members = [
  {
    user_id: 'u1',
    accepted_at: '2026-01-01',
    profiles: { display_name: 'Alice', avatar_url: null },
  },
  { user_id: 'u2', accepted_at: '2026-01-01', profiles: { display_name: 'Bob', avatar_url: null } },
] as never;

function renderTab(canEdit: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <BudgetTab tripId="t1" members={members} defaultCurrency="EUR" canEdit={canEdit} />
    </QueryClientProvider>,
  );
}

describe('BudgetTab expense splitting', () => {
  it('shows the split mode, the viewer share, payments, and the balance after payment', () => {
    renderTab(true);
    expect(screen.getByText('By percentage')).toBeInTheDocument();
    // Bob's 75% of 60.
    expect(screen.getByText(/Your share .*45\.00/)).toBeInTheDocument();
    // A payment row is named from its people, not its stored title.
    expect(screen.getByText('Bob paid Alice')).toBeInTheDocument();
    expect(screen.queryByText('stored title')).toBeNull();
    // Bob owed 45, paid 15 back → still owes 30.
    expect(screen.getByText(/You owe/)).toHaveTextContent('30.00');
    expect(screen.getByRole('button', { name: 'Edit Dinner' })).toBeInTheDocument();
    expect(screen.getByText('Mark paid')).toBeInTheDocument();
  });

  it('is read-only for viewers', () => {
    renderTab(false);
    expect(screen.queryByRole('button', { name: 'Edit Dinner' })).toBeNull();
    expect(screen.queryByText('Mark paid')).toBeNull();
    expect(screen.queryByText('Record a payment')).toBeNull();
    // Export stays available to everyone who can see the trip.
    expect(screen.getByText('Export CSV')).toBeInTheDocument();
  });
});
