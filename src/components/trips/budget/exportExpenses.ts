import type { BudgetItem } from '@/hooks/useTripBudget';
import type { TripMember } from '@/hooks/useTrips';
import type { ExportColumnDef } from '@/utils/excelExport';
import { computeShares } from '@/utils/settleUp';

/**
 * CSV columns for a trip's expenses: one row per expense or payment, plus
 * one column per member holding that member's share in the item's currency.
 * Shares come from the same `computeShares` the balances use, so the sheet
 * and the Settle-up view can never disagree.
 */
export function expenseExportColumns(
  members: TripMember[],
  labels: {
    date: string;
    title: string;
    category: string;
    amount: string;
    currency: string;
    paidBy: string;
    splitMode: string;
    type: string;
    expense: string;
    payment: string;
    notes: string;
    unknown: string;
  },
): ExportColumnDef<BudgetItem>[] {
  const name = (id: string) =>
    members.find((m) => m.user_id === id)?.profiles?.display_name || labels.unknown;

  const shareCache = new WeakMap<BudgetItem, Map<string, number>>();
  const sharesOf = (item: BudgetItem) => {
    let s = shareCache.get(item);
    if (!s) {
      s = computeShares({ ...item, amount: Number(item.amount) });
      shareCache.set(item, s);
    }
    return s;
  };

  return [
    { header: labels.date, accessor: (i) => i.date ?? '' },
    {
      header: labels.type,
      accessor: (i) => (i.is_reimbursement ? labels.payment : labels.expense),
    },
    { header: labels.title, accessor: (i) => i.title },
    {
      header: labels.category,
      accessor: (i) => (i.is_reimbursement ? '' : (i.category ?? 'other')),
    },
    { header: labels.amount, accessor: (i) => Number(i.amount).toFixed(2) },
    { header: labels.currency, accessor: (i) => i.currency },
    { header: labels.paidBy, accessor: (i) => name(i.paid_by) },
    { header: labels.splitMode, accessor: (i) => (i.is_reimbursement ? '' : i.split_mode) },
    ...members.map<ExportColumnDef<BudgetItem>>((m) => ({
      header: name(m.user_id),
      accessor: (i) => {
        const v = sharesOf(i).get(m.user_id);
        return v == null ? '' : v.toFixed(2);
      },
    })),
    { header: labels.notes, accessor: (i) => i.notes ?? '' },
  ];
}
