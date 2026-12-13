import { describe, it, expect } from 'vitest';
import {
  computeBalances,
  computePersonTotals,
  computeShares,
  suggestSettlements,
  type ExpenseItem,
} from '@/utils/settleUp';

describe('computeBalances', () => {
  it('handles an empty list', () => {
    expect(computeBalances([])).toEqual([]);
  });

  it('splits a single expense equally', () => {
    const items: ExpenseItem[] = [{ paid_by: 'a', split_among: ['a', 'b', 'c'], amount: 30 }];
    const balances = computeBalances(items);
    const byUser = Object.fromEntries(balances.map((b) => [b.user_id, b.net]));
    expect(byUser.a).toBe(20);
    expect(byUser.b).toBe(-10);
    expect(byUser.c).toBe(-10);
  });

  it('nets multiple expenses correctly', () => {
    const items: ExpenseItem[] = [
      { paid_by: 'a', split_among: ['a', 'b'], amount: 20 }, // a +10, b -10
      { paid_by: 'b', split_among: ['a', 'b'], amount: 30 }, // b +15, a -15
    ];
    const balances = computeBalances(items);
    const byUser = Object.fromEntries(balances.map((b) => [b.user_id, b.net]));
    expect(byUser.a).toBe(-5);
    expect(byUser.b).toBe(5);
  });

  it('treats empty split_among as payer-only', () => {
    const items: ExpenseItem[] = [{ paid_by: 'a', split_among: [], amount: 10 }];
    expect(computeBalances(items)).toEqual([]);
  });
});

describe('suggestSettlements', () => {
  it('returns nothing when everyone is even', () => {
    expect(suggestSettlements([])).toEqual([]);
  });

  it('pays off one debt one transfer', () => {
    const balances = [
      { user_id: 'a', net: 10 },
      { user_id: 'b', net: -10 },
    ];
    expect(suggestSettlements(balances)).toEqual([
      { from_user_id: 'b', to_user_id: 'a', amount: 10 },
    ]);
  });

  it('greedy-matches largest debtor to largest creditor', () => {
    const balances = [
      { user_id: 'a', net: 30 },
      { user_id: 'b', net: 10 },
      { user_id: 'c', net: -25 },
      { user_id: 'd', net: -15 },
    ];
    const settlements = suggestSettlements(balances);
    // a is owed 30 → c pays 25, d pays 5; then b owed 10 → d pays 10
    expect(settlements).toHaveLength(3);
    const total = settlements.reduce((s, x) => s + x.amount, 0);
    expect(total).toBe(40);
  });

  it('sums match total creditor balance', () => {
    const balances = [
      { user_id: 'a', net: 12.5 },
      { user_id: 'b', net: 7.5 },
      { user_id: 'c', net: -20 },
    ];
    const out = suggestSettlements(balances);
    const received = new Map<string, number>();
    for (const s of out) {
      received.set(s.to_user_id, (received.get(s.to_user_id) ?? 0) + s.amount);
    }
    expect(received.get('a')).toBe(12.5);
    expect(received.get('b')).toBe(7.5);
  });

  it('ignores sub-cent residuals', () => {
    const balances = [
      { user_id: 'a', net: 0.005 },
      { user_id: 'b', net: -0.005 },
    ];
    expect(suggestSettlements(balances)).toEqual([]);
  });
});

describe('computeShares', () => {
  const sum = (m: Map<string, number>) =>
    Math.round([...m.values()].reduce((a, b) => a + b, 0) * 100) / 100;

  it('splits evenly without losing a cent', () => {
    const s = computeShares({ paid_by: 'a', split_among: ['a', 'b', 'c'], amount: 10 });
    expect([...s.values()]).toEqual([3.34, 3.33, 3.33]);
    expect(sum(s)).toBe(10);
  });

  it('splits by shares', () => {
    const s = computeShares({
      paid_by: 'a',
      split_among: ['a', 'b'],
      amount: 90,
      split_mode: 'shares',
      split_shares: { a: 2, b: 1 },
    });
    expect(s.get('a')).toBe(60);
    expect(s.get('b')).toBe(30);
  });

  it('splits by percentage', () => {
    const s = computeShares({
      paid_by: 'a',
      split_among: ['a', 'b', 'c'],
      amount: 200,
      split_mode: 'percentage',
      split_shares: { a: 50, b: 25, c: 25 },
    });
    expect(s.get('a')).toBe(100);
    expect(s.get('b')).toBe(50);
    expect(s.get('c')).toBe(50);
  });

  it('splits by exact amounts', () => {
    const s = computeShares({
      paid_by: 'a',
      split_among: ['a', 'b'],
      amount: 47.5,
      split_mode: 'amount',
      split_shares: { a: 12.5, b: 35 },
    });
    expect(s.get('a')).toBe(12.5);
    expect(s.get('b')).toBe(35);
  });

  it('a zero share takes no part of the cost', () => {
    const s = computeShares({
      paid_by: 'a',
      split_among: ['a', 'b'],
      amount: 10,
      split_mode: 'shares',
      split_shares: { a: 0, b: 1 },
    });
    expect(s.get('a')).toBe(0);
    expect(s.get('b')).toBe(10);
  });

  it('falls back to an even split when the weights are unusable', () => {
    const s = computeShares({
      paid_by: 'a',
      split_among: ['a', 'b'],
      amount: 10,
      split_mode: 'shares',
      split_shares: {},
    });
    expect(s.get('a')).toBe(5);
    expect(s.get('b')).toBe(5);
  });
});

describe('reimbursements', () => {
  it('a payment moves balances and leaves spending untouched', () => {
    const items: ExpenseItem[] = [
      { paid_by: 'a', split_among: ['a', 'b'], amount: 40 }, // b owes a 20
      { paid_by: 'b', split_among: ['a'], amount: 20, is_reimbursement: true }, // b pays a back
    ];
    expect(computeBalances(items)).toEqual([]);
    const totals = Object.fromEntries(computePersonTotals(items).map((t) => [t.user_id, t]));
    expect(totals.a).toEqual({ user_id: 'a', paid: 40, share: 20 });
    expect(totals.b).toEqual({ user_id: 'b', paid: 0, share: 20 });
  });
});
