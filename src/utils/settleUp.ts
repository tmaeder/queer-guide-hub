/**
 * Settle-up math for trip expenses.
 *
 * Each budget item carries `paid_by` (single payer), `split_among` (the
 * people sharing the cost) and a `split_mode` saying how the cost is divided
 * among them (see `computeShares`). We compute a per-user net balance:
 *   paid - owed
 * A positive number means the network owes you; negative means you owe.
 *
 * `suggestSettlements` then greedy-matches the largest creditor with the
 * largest debtor — O(n log n) per group. That isn't always the fewest
 * transfers possible (NP-hard in general), but it hits the minimum for
 * typical trip sizes and is stable / easy to read.
 */

export type SplitMode = 'evenly' | 'shares' | 'percentage' | 'amount';

export interface ExpenseItem {
  paid_by: string;
  split_among: string[];
  amount: number;
  /** Defaults to `evenly` when absent. */
  split_mode?: SplitMode | string | null;
  /** `{user_id: number}` for shares / percentage / amount. */
  split_shares?: Record<string, number> | null;
  /**
   * A repayment from `paid_by` to `split_among[0]`. It moves balances like
   * any expense but is not spending, so `computePersonTotals` skips it.
   */
  is_reimbursement?: boolean | null;
}

export interface PersonTotals {
  user_id: string;
  /** What this person paid for the group (reimbursements excluded). */
  paid: number;
  /** This person's share of the group's spending (reimbursements excluded). */
  share: number;
}

export interface Balance {
  user_id: string;
  net: number;
}

export interface Settlement {
  from_user_id: string;
  to_user_id: string;
  amount: number;
}

/**
 * Convert an amount from one currency to another using `rate_to_usd` quotes
 * (the shape of the `fx_rates` table).
 *
 * Returns `null` when either currency is missing from the rate map — the
 * caller decides whether to drop, warn, or fall back. We never silently
 * use `1.0` as a "fallback rate" because that would lie about the value.
 *
 * `from === to` is a fast-path that skips the rate lookup entirely so a
 * single-currency trip works even before fx_rates is loaded.
 */
export function convertAmount(
  amount: number,
  from: string,
  to: string,
  ratesToUsd: Map<string, number>,
): number | null {
  if (from === to) return amount;
  const fromRate = ratesToUsd.get(from);
  const toRate = ratesToUsd.get(to);
  if (fromRate == null || toRate == null || toRate === 0) return null;
  return amount * (fromRate / toRate);
}

/**
 * What each participant owes for one item, in the item's own currency.
 *
 * Every mode reduces to weights: evenly = 1 each, shares = the share
 * counts, percentage = the percentages, amount = the amounts. The amount is
 * then divided in whole cents with the largest-remainder method, so the
 * shares always add up to exactly the amount (3 people splitting 10.00 get
 * 3.34 / 3.33 / 3.33, never 3.33 x 3 with a lost cent).
 *
 * Missing or non-positive weights fall back to an even split rather than
 * dropping the cost: a cost owed by nobody silently vanishes from every
 * balance, which is worse than a slightly wrong split someone can see.
 */
export function computeShares(item: ExpenseItem): Map<string, number> {
  const out = new Map<string, number>();
  const participants = item.split_among.length > 0 ? item.split_among : [item.paid_by];
  const mode = item.split_mode ?? 'evenly';
  const shares = item.split_shares ?? null;

  let weights = participants.map((p) => {
    if (mode === 'evenly' || !shares) return 1;
    const w = Number(shares[p]);
    return Number.isFinite(w) && w > 0 ? w : 0;
  });
  let totalWeight = weights.reduce((a, b) => a + b, 0);
  if (!(totalWeight > 0)) {
    weights = participants.map(() => 1);
    totalWeight = participants.length;
  }

  const cents = Math.round(item.amount * 100);
  const raw = weights.map((w) => (cents * w) / totalWeight);
  const floors = raw.map((r) => Math.floor(r));
  let remainder = cents - floors.reduce((a, b) => a + b, 0);
  // Hand out the leftover cents to the largest fractional parts; ties go to
  // the earlier participant so the result is deterministic.
  const order = raw
    .map((r, i) => ({ i, frac: r - floors[i] }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (remainder <= 0) break;
    floors[i] += 1;
    remainder -= 1;
  }

  participants.forEach((p, i) => {
    out.set(p, (out.get(p) ?? 0) + floors[i] / 100);
  });
  return out;
}

/** In a given currency. Mixing currencies is the caller's problem. */
export function computeBalances(items: ExpenseItem[]): Balance[] {
  const net = new Map<string, number>();

  for (const item of items) {
    if (!item.paid_by || item.amount <= 0) continue;

    net.set(item.paid_by, (net.get(item.paid_by) ?? 0) + item.amount);
    for (const [p, share] of computeShares(item)) {
      net.set(p, (net.get(p) ?? 0) - share);
    }
  }

  const out: Balance[] = [];
  for (const [user_id, raw] of net) {
    // Round to cents so tiny float drift doesn't leave 0.0001 balances.
    const rounded = Math.round(raw * 100) / 100;
    if (rounded !== 0) out.push({ user_id, net: rounded });
  }
  return out;
}

/**
 * Greedy matching. Creditors sorted desc, debtors sorted asc; peel from
 * both ends until everyone is settled (within a 1-cent tolerance).
 */
export function suggestSettlements(balances: Balance[]): Settlement[] {
  const creditors = balances
    .filter((b) => b.net > 0.01)
    .map((b) => ({ ...b }))
    .sort((a, b) => b.net - a.net);
  const debtors = balances
    .filter((b) => b.net < -0.01)
    .map((b) => ({ ...b, net: -b.net }))
    .sort((a, b) => b.net - a.net);

  const settlements: Settlement[] = [];
  let i = 0;
  let j = 0;
  while (i < creditors.length && j < debtors.length) {
    const give = Math.min(creditors[i].net, debtors[j].net);
    settlements.push({
      from_user_id: debtors[j].user_id,
      to_user_id: creditors[i].user_id,
      amount: Math.round(give * 100) / 100,
    });
    creditors[i].net -= give;
    debtors[j].net -= give;
    if (creditors[i].net < 0.01) i++;
    if (debtors[j].net < 0.01) j++;
  }
  return settlements;
}

/**
 * Per-person spending: what each person paid for the group and what their
 * share of it was. Reimbursements are transfers between members, not
 * spending, so they are excluded here (they still count in balances).
 */
export function computePersonTotals(items: ExpenseItem[]): PersonTotals[] {
  const totals = new Map<string, PersonTotals>();
  const get = (id: string) => {
    let t = totals.get(id);
    if (!t) {
      t = { user_id: id, paid: 0, share: 0 };
      totals.set(id, t);
    }
    return t;
  };
  for (const item of items) {
    if (item.is_reimbursement || !item.paid_by || item.amount <= 0) continue;
    get(item.paid_by).paid += item.amount;
    for (const [p, share] of computeShares(item)) get(p).share += share;
  }
  return [...totals.values()].map((t) => ({
    ...t,
    paid: Math.round(t.paid * 100) / 100,
    share: Math.round(t.share * 100) / 100,
  }));
}
