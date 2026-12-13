import { useMemo } from 'react';
import { ArrowRight, Scale } from '@/components/icons';
import { useTranslation } from 'react-i18next';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  computeBalances,
  computePersonTotals,
  convertAmount,
  suggestSettlements,
  type ExpenseItem,
  type Settlement,
} from '@/utils/settleUp';
import { useFxRates } from '@/hooks/useFxRates';
import type { BudgetItem } from '@/hooks/useTripBudget';
import type { TripMember } from '@/hooks/useTrips';
import { formatMoney } from './budget/money';

interface Props {
  items: BudgetItem[];
  members: TripMember[];
  defaultCurrency: string;
  currentUserId?: string;
  /** Offer "Mark paid" on suggested transfers. */
  canRecord?: boolean;
  onSettle?: (settlement: Settlement) => void;
}

/**
 * Balances and suggested transfers for a trip, in the trip's currency.
 *
 * Every item is converted into `defaultCurrency` before balancing, so a
 * trip paid partly in EUR and partly in THB still nets to one set of
 * transfers. Items in a currency with no fx rate are left out and counted.
 *
 * Takes its items from the Budget tab rather than querying them itself:
 * a second query under a different cache key was not invalidated by the
 * expense mutations, so balances lagged every new expense by up to a minute.
 */
export function CostSplitSummary({
  items,
  members,
  defaultCurrency,
  currentUserId,
  canRecord = false,
  onSettle,
}: Props) {
  const { t } = useTranslation();
  const { data: fxRates } = useFxRates();

  const memberLookup = useMemo(() => {
    const m = new Map<string, TripMember>();
    for (const member of members) m.set(member.user_id, member);
    return m;
  }, [members]);

  const { balances, settlements, totals, skippedCount } = useMemo(() => {
    let skipped = 0;
    const expenses: ExpenseItem[] = [];
    const rates = fxRates ?? new Map<string, number>();
    for (const i of items) {
      const amount = Number(i.amount);
      const converted = convertAmount(amount, i.currency, defaultCurrency, rates);
      if (converted == null) {
        skipped += 1;
        continue;
      }
      // Amount-mode shares are absolute amounts in the item's currency;
      // scale them with the amount so they keep summing to it.
      const factor = amount > 0 ? converted / amount : 1;
      const shares =
        i.split_mode === 'amount' && i.split_shares
          ? Object.fromEntries(
              Object.entries(i.split_shares).map(([k, v]) => [k, Number(v) * factor]),
            )
          : (i.split_shares ?? null);
      expenses.push({
        paid_by: i.paid_by,
        split_among: i.split_among ?? [],
        amount: converted,
        split_mode: i.split_mode,
        split_shares: shares,
        is_reimbursement: i.is_reimbursement,
      });
    }
    const b = computeBalances(expenses).sort((x, y) => y.net - x.net);
    return {
      balances: b,
      settlements: suggestSettlements(b),
      totals: new Map(computePersonTotals(expenses).map((p) => [p.user_id, p])),
      skippedCount: skipped,
    };
  }, [items, defaultCurrency, fxRates]);

  if (items.length === 0) return null;

  const displayName = (userId: string): string =>
    memberLookup.get(userId)?.profiles?.display_name || t('trips.budget.unknownMember', 'Unknown');
  const avatarFor = (userId: string): string | undefined =>
    memberLookup.get(userId)?.profiles?.avatar_url ?? undefined;
  const fmt = (amount: number) => formatMoney(amount, defaultCurrency);

  const mine = currentUserId ? balances.find((b) => b.user_id === currentUserId) : undefined;
  const myNet = mine?.net ?? 0;
  const youLine =
    currentUserId && memberLookup.has(currentUserId)
      ? myNet > 0
        ? t('trips.split.youAreOwed', {
            defaultValue: 'You are owed {{amount}}',
            amount: fmt(myNet),
          })
        : myNet < 0
          ? t('trips.split.youOwe', { defaultValue: 'You owe {{amount}}', amount: fmt(-myNet) })
          : t('trips.split.youAreSettled', "You're settled up")
      : null;

  return (
    <section className="mt-8" aria-labelledby="trip-settle-up-heading">
      <div className="flex items-center gap-2 mb-2">
        <Scale size={18} className="text-primary" />
        <h3 id="trip-settle-up-heading" className="text-base font-bold">
          {t('trips.split.title', 'Settle up')}
        </h3>
      </div>
      {youLine && <p className="text-sm font-semibold mb-4">{youLine}</p>}

      {/* Per-member balances: net, with what they paid and their share. */}
      {balances.length > 0 ? (
        <ul className="flex flex-col gap-2 mb-4">
          {balances.map((b) => {
            const pt = totals.get(b.user_id);
            return (
              <li key={b.user_id} className="flex items-center gap-4">
                <Avatar className="h-7 w-7">
                  <AvatarImage src={avatarFor(b.user_id)} />
                  <AvatarFallback>
                    {displayName(b.user_id).slice(0, 1).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <p className="text-sm truncate">{displayName(b.user_id)}</p>
                  {pt && (
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {t('trips.split.paidAndShare', {
                        defaultValue: 'Paid {{paid}} · share {{share}}',
                        paid: fmt(pt.paid),
                        share: fmt(pt.share),
                      })}
                    </p>
                  )}
                </div>
                <p
                  className={
                    b.net > 0
                      ? 'text-sm font-bold tabular-nums'
                      : 'text-sm font-bold tabular-nums text-destructive'
                  }
                >
                  {b.net > 0 ? '+' : '−'}
                  {fmt(Math.abs(b.net))}
                  <span className="sr-only">
                    {' ('}
                    {b.net > 0 ? t('trips.split.isOwed', 'is owed') : t('trips.split.owes', 'owes')}
                    {')'}
                  </span>
                </p>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground mb-4">
          {t('trips.split.allSettled', 'Everyone is settled up.')}
        </p>
      )}

      {settlements.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs text-muted-foreground mb-1">
            {t('trips.split.suggestedTransfers', 'Suggested transfers')}
          </p>
          {settlements.map((s) => (
            <div
              key={`${s.from_user_id}-${s.to_user_id}`}
              className="flex items-center gap-2 p-2 bg-muted rounded-element text-sm"
            >
              <span className="text-sm">{displayName(s.from_user_id)}</span>
              <ArrowRight size={14} className="text-muted-foreground" aria-hidden />
              <span className="sr-only">{t('trips.split.pays', 'pays')}</span>
              <span className="text-sm">{displayName(s.to_user_id)}</span>
              <div className="flex-1" />
              <span className="text-sm font-bold tabular-nums">{fmt(s.amount)}</span>
              {canRecord && onSettle && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onSettle(s)}
                  aria-label={t('trips.split.markPaidAria', {
                    defaultValue: 'Mark {{from}} paying {{to}} {{amount}} as paid',
                    from: displayName(s.from_user_id),
                    to: displayName(s.to_user_id),
                    amount: fmt(s.amount),
                  })}
                >
                  {t('trips.split.markPaid', 'Mark paid')}
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      {skippedCount > 0 && (
        <p className="text-xs text-muted-foreground mt-4 italic">
          {t('trips.split.skipped', {
            count: skippedCount,
            defaultValue: '{{count}} items in other currencies excluded',
          })}
        </p>
      )}
    </section>
  );
}
