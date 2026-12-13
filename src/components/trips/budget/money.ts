/**
 * Money formatting for the trip expense views. Unlike `formatCurrency`
 * (src/lib/currency.ts), which rounds to whole units for price display,
 * split amounts must show cents — 33.33 vs 33.34 is the whole point.
 */
export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

/** Currencies offered in the expense forms; the trip's own currency is added if missing. */
export const EXPENSE_CURRENCIES = [
  'EUR',
  'USD',
  'GBP',
  'CHF',
  'CAD',
  'AUD',
  'JPY',
  'THB',
  'MXN',
  'BRL',
];

export function currencyOptions(...extra: Array<string | null | undefined>): string[] {
  const out = [...EXPENSE_CURRENCIES];
  for (const c of extra) if (c && !out.includes(c)) out.unshift(c);
  return out;
}

/** Parse a user-typed number, accepting a comma decimal separator. */
export function parseAmount(raw: string): number {
  const n = Number(raw.replace(',', '.').trim());
  return Number.isFinite(n) ? n : NaN;
}
