/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const { useFxMock } = vi.hoisted(() => ({ useFxMock: vi.fn() }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, d?: string | Record<string, unknown>) => {
      if (typeof d === 'string') return d;
      const def = typeof d?.defaultValue === 'string' ? d.defaultValue : k;
      return def.replace(/\{\{(\w+)\}\}/g, (_, v) => String(d?.[v] ?? ''));
    },
  }),
}));
vi.mock('@/hooks/useFxRates', () => ({ useFxRates: useFxMock }));

import { CostSplitSummary } from '../CostSplitSummary';
import type { BudgetItem } from '@/hooks/useTripBudget';

const members = [
  { user_id: 'u1', profiles: { display_name: 'Alice', avatar_url: null } },
  { user_id: 'u2', profiles: { display_name: 'Bob', avatar_url: null } },
  { user_id: 'u3', profiles: { display_name: 'Cleo', avatar_url: null } },
] as never;

function item(over: Partial<BudgetItem>): BudgetItem {
  return {
    id: Math.random().toString(36).slice(2),
    trip_id: 't1',
    place_id: null,
    paid_by: 'u1',
    split_among: ['u1', 'u2', 'u3'],
    title: 'x',
    amount: 30,
    currency: 'EUR',
    category: 'food',
    date: null,
    receipt_url: null,
    split_mode: 'evenly',
    split_shares: null,
    is_reimbursement: false,
    notes: null,
    created_at: '2026-12-01T00:00:00Z',
    ...over,
  };
}

beforeEach(() => {
  useFxMock.mockReset();
  useFxMock.mockReturnValue({
    data: new Map([
      ['EUR', 1.1],
      ['USD', 1],
    ]),
  });
});

describe('CostSplitSummary', () => {
  it('renders nothing without items', () => {
    const { container } = render(
      <CostSplitSummary items={[]} members={members} defaultCurrency="EUR" />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('shows the viewer their position and suggested transfers', () => {
    render(
      <CostSplitSummary
        items={[item({})]}
        members={members}
        defaultCurrency="EUR"
        currentUserId="u2"
      />,
    );
    expect(screen.getByText(/You owe/)).toHaveTextContent('10.00');
    expect(screen.getByText('Suggested transfers')).toBeInTheDocument();
  });

  it('applies a shares split to the balances', () => {
    render(
      <CostSplitSummary
        items={[
          item({
            amount: 40,
            split_among: ['u1', 'u2'],
            split_mode: 'shares',
            split_shares: { u1: 1, u2: 3 },
          }),
        ]}
        members={members}
        defaultCurrency="EUR"
        currentUserId="u1"
      />,
    );
    // Bob's share is 30 of 40, so Alice (who paid) is owed 30.
    expect(screen.getByText(/You are owed/)).toHaveTextContent('30.00');
  });

  it('a recorded payment settles the debt and is not counted as spending', () => {
    render(
      <CostSplitSummary
        items={[
          item({ amount: 20, split_among: ['u1', 'u2'] }),
          item({ paid_by: 'u2', split_among: ['u1'], amount: 10, is_reimbursement: true }),
        ]}
        members={members}
        defaultCurrency="EUR"
        currentUserId="u2"
      />,
    );
    expect(screen.getByText("You're settled up")).toBeInTheDocument();
    expect(screen.getByText('Everyone is settled up.')).toBeInTheDocument();
    expect(screen.queryByText('Suggested transfers')).toBeNull();
  });

  it('offers Mark paid only when recording is allowed, and passes the transfer', () => {
    const onSettle = vi.fn();
    const { rerender } = render(
      <CostSplitSummary items={[item({})]} members={members} defaultCurrency="EUR" />,
    );
    expect(screen.queryByText('Mark paid')).toBeNull();
    rerender(
      <CostSplitSummary
        items={[item({})]}
        members={members}
        defaultCurrency="EUR"
        canRecord
        onSettle={onSettle}
      />,
    );
    fireEvent.click(screen.getAllByText('Mark paid')[0]);
    expect(onSettle).toHaveBeenCalledWith(
      expect.objectContaining({ to_user_id: 'u1', amount: 10 }),
    );
  });

  it('converts other currencies and discloses the ones it cannot convert', () => {
    render(
      <CostSplitSummary
        items={[
          item({ amount: 11, currency: 'USD', split_among: ['u1', 'u2'] }),
          item({ amount: 5, currency: 'XYZ', split_among: ['u1', 'u2'] }),
        ]}
        members={members}
        defaultCurrency="EUR"
        currentUserId="u2"
      />,
    );
    // 11 USD at USD=1, EUR=1.1 → 10 EUR; Bob owes half.
    expect(screen.getByText(/You owe/)).toHaveTextContent('5.00');
    expect(screen.getByText(/1 items in other currencies excluded/)).toBeInTheDocument();
  });
});
