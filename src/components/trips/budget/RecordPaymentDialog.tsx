import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TrackLoader } from '@/components/transit/TrackLoader';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useBudgetMutations } from '@/hooks/useTripBudget';
import type { TripMember } from '@/hooks/useTrips';
import { currencyOptions, parseAmount } from './money';

export interface PaymentDraft {
  from: string;
  to: string;
  amount: number;
  currency: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  tripId: string;
  members: TripMember[];
  defaultCurrency: string;
  /** Prefill, e.g. from a suggested transfer. */
  draft?: Partial<PaymentDraft> | null;
}

/**
 * Records a repayment between two members (Spliit's "reimbursement"). It is
 * stored as a budget item with `is_reimbursement = true`, paid by the
 * sender and split to the recipient alone — which moves both balances by
 * the amount — and is left out of every spending total.
 */
export function RecordPaymentDialog(props: Props) {
  const { open, onClose } = props;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>{open && <PaymentForm {...props} />}</DialogContent>
    </Dialog>
  );
}

function PaymentForm({ onClose, tripId, members, defaultCurrency, draft }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { addBudgetItem } = useBudgetMutations(tripId);

  const [from, setFrom] = useState(draft?.from ?? members[0]?.user_id ?? '');
  const [to, setTo] = useState(
    draft?.to ??
      members.find((m) => m.user_id !== (draft?.from ?? members[0]?.user_id))?.user_id ??
      '',
  );
  const [amount, setAmount] = useState(draft?.amount != null ? draft.amount.toFixed(2) : '');
  const [currency, setCurrency] = useState(draft?.currency ?? defaultCurrency);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));

  const name = (id: string) =>
    members.find((m) => m.user_id === id)?.profiles?.display_name ||
    t('trips.budget.unknownMember', 'Unknown');

  const value = parseAmount(amount);
  const canSubmit = !!from && !!to && from !== to && value > 0;

  const submit = async () => {
    if (!canSubmit) return;
    try {
      await addBudgetItem.mutateAsync({
        trip_id: tripId,
        title: t('trips.budget.payment.itemTitle', {
          defaultValue: '{{from}} paid {{to}}',
          from: name(from),
          to: name(to),
        }),
        amount: Math.round(value * 100) / 100,
        currency,
        category: 'other',
        date: date || null,
        paid_by: from,
        split_among: [to],
        is_reimbursement: true,
        place_id: null,
        receipt_url: null,
      });
      toast({ title: t('trips.budget.payment.recorded', 'Payment recorded') });
      onClose();
    } catch (err) {
      toast({
        title: t('trips.budget.payment.failed', "Couldn't record the payment"),
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      });
    }
  };

  const memberSelect = (id: string, value: string, onChange: (v: string) => void) => (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {members.map((m) => (
          <SelectItem key={m.user_id} value={m.user_id}>
            {name(m.user_id)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('trips.budget.payment.title', 'Record a payment')}</DialogTitle>
        <DialogDescription>
          {t(
            'trips.budget.payment.description',
            'Money one member paid another back. It settles balances and is not counted as spending.',
          )}
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-4 mt-2">
        <div className="grid grid-cols-2 gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="payment-from">{t('trips.budget.payment.from', 'From')}</Label>
            {memberSelect('payment-from', from, setFrom)}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="payment-to">{t('trips.budget.payment.to', 'To')}</Label>
            {memberSelect('payment-to', to, setTo)}
          </div>
        </div>
        {from && from === to && (
          <p role="alert" className="text-xs text-destructive">
            {t('trips.budget.payment.samePerson', 'Pick two different people.')}
          </p>
        )}
        <div className="grid grid-cols-2 gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="payment-amount">{t('trips.budget.amount', 'Amount')}</Label>
            <Input
              id="payment-amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="payment-currency">{t('trips.budget.currency', 'Currency')}</Label>
            <Select value={currency} onValueChange={setCurrency}>
              <SelectTrigger id="payment-currency">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {currencyOptions(defaultCurrency, draft?.currency).map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="payment-date">{t('trips.budget.date', 'Date')}</Label>
          <Input
            id="payment-date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
      </div>

      <DialogFooter className="mt-4">
        <Button variant="outline" onClick={onClose}>
          {t('common.cancel', 'Cancel')}
        </Button>
        <Button onClick={submit} disabled={!canSubmit || addBudgetItem.isPending}>
          {addBudgetItem.isPending && <TrackLoader size={16} label="Loading" className="mr-1" />}
          {t('trips.budget.payment.save', 'Record payment')}
        </Button>
      </DialogFooter>
    </>
  );
}
