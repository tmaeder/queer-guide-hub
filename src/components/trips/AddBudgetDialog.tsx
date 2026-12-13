import { useMemo, useState } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useTranslation } from 'react-i18next';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { useBudgetMutations, type BudgetItem } from '@/hooks/useTripBudget';
import type { TripMember } from '@/hooks/useTrips';
import { computeShares, type SplitMode } from '@/utils/settleUp';
import { currencyOptions, formatMoney, parseAmount } from './budget/money';

const CATEGORIES = [
  'food',
  'transport',
  'accommodation',
  'activities',
  'shopping',
  'other',
] as const;

const SPLIT_MODES: SplitMode[] = ['evenly', 'shares', 'percentage', 'amount'];

interface Props {
  open: boolean;
  onClose: () => void;
  tripId: string;
  /** Accepted trip members — the only people an expense may be split among. */
  members: TripMember[];
  defaultCurrency?: string;
  /** Preselected payer for a new expense. */
  currentUserId?: string;
  /** When set, the dialog edits this expense instead of creating one. */
  item?: BudgetItem | null;
}

const today = () => new Date().toISOString().slice(0, 10);

/** The value a participant starts with when a mode is switched to. */
function defaultShareValue(mode: SplitMode, count: number, amount: number): string {
  if (mode === 'shares') return '1';
  if (mode === 'percentage') return count > 0 ? String(Math.round((100 / count) * 100) / 100) : '';
  if (mode === 'amount')
    return count > 0 && amount > 0 ? String(Math.round((amount / count) * 100) / 100) : '';
  return '';
}

export function AddBudgetDialog(props: Props) {
  const { open, onClose } = props;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        {/* DialogContent unmounts while closed, so the form re-seeds its state
            from props on every open — no stale values from the last expense. */}
        {open && <ExpenseForm key={props.item?.id ?? 'new'} {...props} />}
      </DialogContent>
    </Dialog>
  );
}

function ExpenseForm({
  onClose,
  tripId,
  members,
  defaultCurrency = 'EUR',
  currentUserId,
  item,
}: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { addBudgetItem, updateBudgetItem } = useBudgetMutations(tripId);
  const editing = !!item;

  const initialPayer =
    currentUserId && members.some((m) => m.user_id === currentUserId)
      ? currentUserId
      : members[0]?.user_id || '';

  const [title, setTitle] = useState(item?.title ?? '');
  const [amount, setAmount] = useState(item ? String(item.amount) : '');
  const [currency, setCurrency] = useState(item?.currency ?? defaultCurrency);
  const [category, setCategory] = useState<string>(item?.category || 'other');
  const [date, setDate] = useState(item ? item.date || '' : today());
  const [paidBy, setPaidBy] = useState(item?.paid_by ?? initialPayer);
  const [splitAmong, setSplitAmong] = useState<string[]>(
    item?.split_among ?? members.map((m) => m.user_id),
  );
  const [splitMode, setSplitMode] = useState<SplitMode>(
    (item?.split_mode as SplitMode) || 'evenly',
  );
  const [shareInputs, setShareInputs] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(item?.split_shares ?? {}).map(([k, v]) => [k, String(v)])),
  );
  const [notes, setNotes] = useState(item?.notes ?? '');

  const amountValue = parseAmount(amount);

  const changeMode = (mode: SplitMode) => {
    setSplitMode(mode);
    const seeded: Record<string, string> = {};
    for (const id of splitAmong) {
      seeded[id] = defaultShareValue(mode, splitAmong.length, amountValue);
    }
    setShareInputs(seeded);
  };

  const toggleSplitMember = (userId: string) => {
    const adding = !splitAmong.includes(userId);
    setSplitAmong(adding ? [...splitAmong, userId] : splitAmong.filter((id) => id !== userId));
    if (adding && splitMode === 'shares') {
      setShareInputs((s) => ({ ...s, [userId]: s[userId] || '1' }));
    }
  };

  const shareValues = useMemo(() => {
    const out: Record<string, number> = {};
    for (const id of splitAmong) out[id] = parseAmount(shareInputs[id] ?? '');
    return out;
  }, [splitAmong, shareInputs]);

  const shareSum = Object.values(shareValues).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
  const sharesValid = Object.values(shareValues).every((v) => Number.isFinite(v) && v >= 0);

  // Mode-specific consistency — mirrors trg_trip_budget_items_validate so
  // the user sees the problem before the database refuses the row.
  let splitError: string | null = null;
  if (splitAmong.length === 0) {
    splitError = t('trips.budget.split.needPeople', 'Pick at least one person to split with.');
  } else if (splitMode !== 'evenly') {
    if (!sharesValid) {
      splitError = t('trips.budget.split.invalidValue', 'Every value must be zero or more.');
    } else if (splitMode === 'shares' && shareSum <= 0) {
      splitError = t('trips.budget.split.sharesZero', 'Shares must add up to more than zero.');
    } else if (splitMode === 'percentage' && Math.abs(shareSum - 100) > 0.01) {
      splitError = t('trips.budget.split.percentOff', {
        defaultValue: 'Percentages add up to {{sum}}%, not 100%.',
        sum: Math.round(shareSum * 100) / 100,
      });
    } else if (
      splitMode === 'amount' &&
      amountValue > 0 &&
      Math.abs(shareSum - amountValue) > 0.01
    ) {
      const diff = Math.round((amountValue - shareSum) * 100) / 100;
      splitError =
        diff > 0
          ? t('trips.budget.split.amountLeft', {
              defaultValue: '{{amount}} still to assign.',
              amount: formatMoney(diff, currency),
            })
          : t('trips.budget.split.amountOver', {
              defaultValue: '{{amount}} more than the total.',
              amount: formatMoney(-diff, currency),
            });
    }
  }

  // Live preview of what each person owes with the current inputs.
  const preview = useMemo(() => {
    if (!(amountValue > 0) || splitAmong.length === 0 || splitError)
      return new Map<string, number>();
    return computeShares({
      paid_by: paidBy,
      split_among: splitAmong,
      amount: amountValue,
      split_mode: splitMode,
      split_shares: splitMode === 'evenly' ? null : shareValues,
    });
  }, [amountValue, splitAmong, splitError, paidBy, splitMode, shareValues]);

  const canSubmit =
    title.trim().length > 0 && amountValue > 0 && !!paidBy && splitAmong.length > 0 && !splitError;

  const pending = addBudgetItem.isPending || updateBudgetItem.isPending;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    // Keep members' order so split_among is stable across edits.
    const orderedSplit = members.map((m) => m.user_id).filter((id) => splitAmong.includes(id));
    const payload = {
      title: title.trim(),
      amount: Math.round(amountValue * 100) / 100,
      currency,
      category,
      date: date || null,
      paid_by: paidBy,
      split_among: orderedSplit,
      split_mode: splitMode,
      split_shares:
        splitMode === 'evenly'
          ? null
          : Object.fromEntries(orderedSplit.map((id) => [id, shareValues[id]])),
      notes: notes.trim() || null,
    };
    try {
      if (item) {
        await updateBudgetItem.mutateAsync({ id: item.id, ...payload });
        toast({ title: t('trips.budget.expenseUpdated', 'Expense updated') });
      } else {
        await addBudgetItem.mutateAsync({
          trip_id: tripId,
          ...payload,
          is_reimbursement: false,
          place_id: null,
          receipt_url: null,
        });
        toast({ title: t('trips.budget.expenseAdded', 'Expense added') });
      }
      onClose();
    } catch (err) {
      toast({
        title: item
          ? t('trips.budget.updateFailed', "Couldn't save the expense")
          : t('trips.budget.addFailed', 'Failed to add expense'),
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      });
    }
  };

  const memberName = (m: TripMember) =>
    m.profiles?.display_name || t('trips.budget.unknownMember', 'Unknown');

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {editing
            ? t('trips.budget.editExpense', 'Edit expense')
            : t('trips.budget.addExpense', 'Add Expense')}
        </DialogTitle>
      </DialogHeader>

      <div className="flex flex-col gap-4 mt-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="budget-title">{t('trips.budget.titleLabel', 'Title')}</Label>
          <Input
            id="budget-title"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('trips.budget.titlePlaceholder', 'e.g. Dinner at Rainbow Cafe')}
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="budget-amount">{t('trips.budget.amount', 'Amount')}</Label>
            <Input
              id="budget-amount"
              required
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="budget-currency">{t('trips.budget.currency', 'Currency')}</Label>
            <Select value={currency} onValueChange={setCurrency}>
              <SelectTrigger id="budget-currency">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {currencyOptions(defaultCurrency, item?.currency).map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="budget-category">{t('trips.budget.category', 'Category')}</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger id="budget-category">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {t(`trips.budget.categories.${c}`, c.charAt(0).toUpperCase() + c.slice(1))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="budget-date">{t('trips.budget.date', 'Date')}</Label>
            <Input
              id="budget-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="budget-paid-by">{t('trips.budget.paidByLabel', 'Paid by')}</Label>
          <Select value={paidBy} onValueChange={setPaidBy}>
            <SelectTrigger id="budget-paid-by">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {members.map((m) => (
                <SelectItem key={m.user_id} value={m.user_id}>
                  <span className="flex items-center gap-2">
                    <Avatar className="h-5 w-5 text-xs2">
                      {m.profiles?.avatar_url && <AvatarImage src={m.profiles.avatar_url} alt="" />}
                      <AvatarFallback className="text-xs2">
                        {memberName(m)[0]?.toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    {memberName(m)}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="budget-split-mode">{t('trips.budget.split.label', 'Split')}</Label>
          <Select value={splitMode} onValueChange={(v) => changeMode(v as SplitMode)}>
            <SelectTrigger id="budget-split-mode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SPLIT_MODES.map((mode) => (
                <SelectItem key={mode} value={mode}>
                  {t(`trips.budget.split.mode.${mode}`, {
                    defaultValue: {
                      evenly: 'Evenly',
                      shares: 'By shares',
                      percentage: 'By percentage',
                      amount: 'By amount',
                    }[mode],
                  })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-xs text-muted-foreground font-semibold mb-2">
            {t('trips.budget.splitAmong', 'Split among')}
          </legend>
          <ul className="flex flex-col gap-2">
            {members.map((m) => {
              const selected = splitAmong.includes(m.user_id);
              const owed = preview.get(m.user_id);
              return (
                <li key={m.user_id} className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleSplitMember(m.user_id)}
                    className={cn(
                      'flex-1 min-w-0 inline-flex items-center gap-2 rounded-full pl-1 pr-4 py-1 text-sm min-h-11 cursor-pointer transition-colors border',
                      selected
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background border-border hover:bg-muted',
                    )}
                  >
                    <Avatar className="h-6 w-6">
                      {m.profiles?.avatar_url && <AvatarImage src={m.profiles.avatar_url} alt="" />}
                      <AvatarFallback className="text-2xs">
                        {memberName(m)[0]?.toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <span className="truncate">{memberName(m)}</span>
                  </button>
                  {selected && splitMode !== 'evenly' && (
                    <div className="flex items-center gap-1 shrink-0">
                      <Input
                        aria-label={t('trips.budget.split.valueFor', {
                          defaultValue: 'Value for {{name}}',
                          name: memberName(m),
                        })}
                        inputMode="decimal"
                        className="w-20 text-right tabular-nums"
                        value={shareInputs[m.user_id] ?? ''}
                        onChange={(e) =>
                          setShareInputs((s) => ({ ...s, [m.user_id]: e.target.value }))
                        }
                      />
                      <span className="w-8 text-xs text-muted-foreground">
                        {splitMode === 'percentage' ? '%' : splitMode === 'amount' ? currency : '×'}
                      </span>
                    </div>
                  )}
                  {selected && owed != null && (
                    <span className="w-20 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                      {formatMoney(owed, currency)}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {splitError && (
            <p role="alert" className="text-xs text-destructive">
              {splitError}
            </p>
          )}
        </fieldset>

        <div className="flex flex-col gap-2">
          <Label htmlFor="budget-notes">{t('trips.budget.notes', 'Notes')}</Label>
          <Textarea
            id="budget-notes"
            value={notes}
            maxLength={2000}
            rows={2}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </div>

      <DialogFooter className="mt-4">
        <Button variant="outline" onClick={onClose}>
          {t('common.cancel', 'Cancel')}
        </Button>
        <Button onClick={handleSubmit} disabled={!canSubmit || pending}>
          {pending && <TrackLoader size={16} label="Loading" className="mr-1" />}
          {editing
            ? t('trips.budget.saveExpense', 'Save')
            : t('trips.budget.addExpense', 'Add Expense')}
        </Button>
      </DialogFooter>
    </>
  );
}
