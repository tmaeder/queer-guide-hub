import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useFxRates } from '@/hooks/useFxRates';
import { convertAmount, type SplitMode } from '@/utils/settleUp';
import { qk } from '@/lib/queryKeys';

export interface BudgetItem {
  id: string;
  trip_id: string;
  place_id: string | null;
  paid_by: string;
  split_among: string[];
  title: string;
  amount: number;
  currency: string;
  category: string | null;
  date: string | null;
  receipt_url: string | null;
  /** How `amount` is divided among `split_among`. */
  split_mode: SplitMode;
  /** `{user_id: number}` for shares / percentage / amount; null for evenly. */
  split_shares: Record<string, number> | null;
  /** A repayment from `paid_by` to `split_among[0]` — a transfer, not spending. */
  is_reimbursement: boolean;
  notes: string | null;
  created_at: string;
  updated_at?: string | null;
}

/**
 * Spending totals. Reimbursements are excluded throughout — they move money
 * between members but are not spending. Balances and settlements live in
 * `CostSplitSummary`, which converts every item into one currency first.
 */
export interface BudgetSummary {
  totalByCategory: Record<string, Record<string, number>>;
  totalByCurrency: Record<string, number>;
  /** Single converted total in the requested display currency (when provided). */
  totalConverted: number | null;
  /** Per-category converted totals in the display currency (when provided). */
  totalByCategoryConverted: Record<string, number>;
  /** Number of items skipped during conversion (unknown currency). */
  unconvertedCount: number;
}

export type CreateBudgetInput = Omit<
  BudgetItem,
  'id' | 'created_at' | 'updated_at' | 'split_mode' | 'split_shares' | 'is_reimbursement' | 'notes'
> &
  Partial<Pick<BudgetItem, 'split_mode' | 'split_shares' | 'is_reimbursement' | 'notes'>>;
export type UpdateBudgetInput = Partial<
  Omit<BudgetItem, 'id' | 'created_at' | 'updated_at' | 'trip_id'>
> & {
  id: string;
};

function computeSummary(
  items: BudgetItem[],
  displayCurrency?: string,
  fxRates?: Map<string, number>,
): BudgetSummary {
  const totalByCategory: Record<string, Record<string, number>> = {};
  const totalByCurrency: Record<string, number> = {};
  const totalByCategoryConverted: Record<string, number> = {};
  let totalConverted: number | null = displayCurrency ? 0 : null;
  let unconvertedCount = 0;

  for (const item of items) {
    if (item.is_reimbursement) continue;
    const cat = item.category || 'other';
    const cur = item.currency;
    const amt = Number(item.amount);

    if (!totalByCategory[cat]) totalByCategory[cat] = {};
    totalByCategory[cat][cur] = (totalByCategory[cat][cur] || 0) + amt;

    totalByCurrency[cur] = (totalByCurrency[cur] || 0) + amt;

    if (displayCurrency && fxRates) {
      const converted = convertAmount(amt, cur, displayCurrency, fxRates);
      if (converted == null) {
        unconvertedCount += 1;
      } else {
        totalConverted = (totalConverted ?? 0) + converted;
        totalByCategoryConverted[cat] = (totalByCategoryConverted[cat] || 0) + converted;
      }
    }
  }

  return {
    totalByCategory,
    totalByCurrency,
    totalConverted,
    totalByCategoryConverted,
    unconvertedCount,
  };
}

export function useTripBudget(tripId: string | undefined, displayCurrency?: string) {
  const query = useQuery({
    queryKey: qk.trip.facet(tripId, 'budget'),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('trip_budget_items')
        .select('*')
        .eq('trip_id', tripId!)
        .order('date', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []) as unknown as BudgetItem[];
    },
    enabled: !!tripId,
    staleTime: 2 * 60 * 1000,
  });

  const { data: fxRates } = useFxRates();

  const summary: BudgetSummary = query.data
    ? computeSummary(
        query.data,
        displayCurrency,
        fxRates ? new Map(Object.entries(fxRates)) : undefined,
      )
    : {
        totalByCategory: {},
        totalByCurrency: {},
        totalConverted: displayCurrency ? 0 : null,
        totalByCategoryConverted: {},
        unconvertedCount: 0,
      };

  return { ...query, items: query.data || [], summary };
}

export function useBudgetMutations(tripId: string) {
  const queryClient = useQueryClient();
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: qk.trip.facet(tripId, 'budget') });
  // Postgres raises the split-consistency errors from the validation
  // trigger; surface its message rather than `[object Object]`.
  const asError = (error: { message?: string } | null) =>
    new Error(error?.message || 'Request failed');

  const addBudgetItem = useMutation({
    mutationFn: async (input: CreateBudgetInput) => {
      const { data, error } = await supabase
        .from('trip_budget_items')
        .insert(input)
        .select()
        .single();
      if (error) throw asError(error);
      return data as unknown as BudgetItem;
    },
    onSuccess: invalidate,
  });

  const updateBudgetItem = useMutation({
    mutationFn: async ({ id, ...input }: UpdateBudgetInput) => {
      const { data, error } = await supabase
        .from('trip_budget_items')
        .update(input)
        .eq('id', id)
        .select()
        .single();
      if (error) throw asError(error);
      return data as unknown as BudgetItem;
    },
    onSuccess: invalidate,
  });

  const deleteBudgetItem = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('trip_budget_items').delete().eq('id', id);
      if (error) throw asError(error);
    },
    onSuccess: invalidate,
  });

  return { addBudgetItem, updateBudgetItem, deleteBudgetItem };
}
