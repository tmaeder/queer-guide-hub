import { useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  ArrowRight,
  Pencil,
  Download,
  Banknote,
  Utensils,
  Car,
  Home,
  Ticket,
  ShoppingBag,
  Package,
  Wallet,
  Sparkles,
} from '@/components/icons';
import { useTranslation } from 'react-i18next';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { PageLoadingState } from '@/components/layout/PageLoadingState';
import { useToast } from '@/hooks/use-toast';
import { useTripBudget, useBudgetMutations, type BudgetItem } from '@/hooks/useTripBudget';
import type { TripMember } from '@/hooks/useTrips';
import { AddBudgetDialog } from './AddBudgetDialog';
import { CostSplitSummary } from './CostSplitSummary';
import { RecordPaymentDialog, type PaymentDraft } from './budget/RecordPaymentDialog';
import { expenseExportColumns } from './budget/exportExpenses';
import { formatMoney } from './budget/money';
import { exportToCsv } from '@/utils/csvExport';
import { computeShares } from '@/utils/settleUp';
import { EstimateCostsDialog } from './EstimateCostsDialog';
import { BookingActivitySection } from './BookingActivitySection';
import { BundledCheckoutDialog } from './BundledCheckoutDialog';
import { useAuth } from '@/hooks/useAuth';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogDescription,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';

/** Inline SVG donut — replaces the recharts PieChart (the legend badges below
 * it already carry the exact values; slices keep a native <title> readout). */
function DonutChart({
  data,
  format,
}: {
  data: Array<{ name: string; value: number; color: string }>;
  format: (v: number) => string;
}) {
  const total = data.reduce((sum, d) => sum + d.value, 0);
  if (total <= 0) return null;
  const OUTER = 80;
  const INNER = 50;
  const PAD_DEG = 2;
  const pt = (r: number, deg: number): [number, number] => [
    100 + r * Math.cos((deg * Math.PI) / 180),
    100 + r * Math.sin((deg * Math.PI) / 180),
  ];
  // Precompute each slice's start angle (scan) so nothing is reassigned after
  // render — a running `let` here trips react-hooks/immutability.
  const starts: number[] = [];
  data.reduce((angle, d) => {
    starts.push(angle);
    return angle + (d.value / total) * 360;
  }, -90);
  const slices = data.map((d, i) => {
    const sweep = (d.value / total) * 360;
    const cursor = starts[i];
    // Cap just under a full turn so a single-category donut still draws.
    const a0 = cursor + PAD_DEG / 2;
    const a1 = cursor + Math.min(sweep - PAD_DEG / 2, 359.98 - PAD_DEG);
    const large = a1 - a0 > 180 ? 1 : 0;
    const [x0, y0] = pt(OUTER, a0);
    const [x1, y1] = pt(OUTER, a1);
    const [x2, y2] = pt(INNER, a1);
    const [x3, y3] = pt(INNER, a0);
    return {
      ...d,
      path: `M${x0.toFixed(2)},${y0.toFixed(2)} A${OUTER},${OUTER} 0 ${large} 1 ${x1.toFixed(2)},${y1.toFixed(2)} L${x2.toFixed(2)},${y2.toFixed(2)} A${INNER},${INNER} 0 ${large} 0 ${x3.toFixed(2)},${y3.toFixed(2)} Z`,
    };
  });
  return (
    <svg
      viewBox="0 0 200 200"
      className="mx-auto block h-full"
      role="img"
      aria-label="Spending by category"
    >
      {slices.map((sl) => (
        <path key={sl.name} d={sl.path} fill={sl.color}>
          <title>{`${sl.name}: ${format(sl.value)}`}</title>
        </path>
      ))}
    </svg>
  );
}

const CATEGORY_ICONS: Record<string, typeof Utensils> = {
  food: Utensils,
  transport: Car,
  accommodation: Home,
  activities: Ticket,
  shopping: ShoppingBag,
  other: Package,
};

const formatAmount = formatMoney;

interface Props {
  tripId: string;
  members: TripMember[];
  defaultCurrency: string;
  /** Owners and editors may add, edit and delete; viewers get a read-only list. */
  canEdit?: boolean;
  /** Used for the export file name. */
  tripTitle?: string;
}

export function BudgetTab({ tripId, members, defaultCurrency, canEdit = true, tripTitle }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { items, summary, isLoading } = useTripBudget(tripId, defaultCurrency);
  const { deleteBudgetItem } = useBudgetMutations(tripId);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<BudgetItem | null>(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentDraft, setPaymentDraft] = useState<Partial<PaymentDraft> | null>(null);
  const [estimateOpen, setEstimateOpen] = useState(false);
  const [bundleOpen, setBundleOpen] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const { user } = useAuth();

  // Only accepted members can pay or share a cost (the database refuses
  // anyone else); pending invitees are left out of every picker.
  const people = useMemo(() => {
    const accepted = members.filter((m) => m.accepted_at);
    return accepted.length > 0 ? accepted : members;
  }, [members]);

  // Monochrome — categories are distinguished by a foreground opacity ramp
  // (the former chromatic per-category hues were removed in the monochrome
  // strip) plus their legend labels.
  const brand = 'hsl(var(--foreground))';
  const categoryColors: Record<string, string> = {
    food: 'hsl(var(--foreground) / 0.82)',
    transport: 'hsl(var(--foreground) / 0.64)',
    accommodation: brand,
    activities: 'hsl(var(--foreground) / 0.46)',
    shopping: 'hsl(var(--foreground) / 0.28)',
    other: 'hsl(var(--muted-foreground))',
  };

  const memberName = (userId: string) => {
    const m = members.find((mb) => mb.user_id === userId);
    return m?.profiles?.display_name || t('trips.budget.unknownMember');
  };

  const memberAvatar = (userId: string) => {
    const m = members.find((mb) => mb.user_id === userId);
    return m?.profiles?.avatar_url || undefined;
  };

  const categoryLabel = (cat: string) =>
    t(`trips.budget.categories.${cat}`, {
      defaultValue: cat.charAt(0).toUpperCase() + cat.slice(1),
    });

  const splitModeLabel = (mode: string) =>
    t(`trips.budget.split.mode.${mode}`, {
      defaultValue:
        (
          {
            evenly: 'Evenly',
            shares: 'By shares',
            percentage: 'By percentage',
            amount: 'By amount',
          } as Record<string, string>
        )[mode] ?? mode,
    });

  const openNewExpense = () => {
    setEditingItem(null);
    setDialogOpen(true);
  };
  const openEdit = (item: BudgetItem) => {
    setEditingItem(item);
    setDialogOpen(true);
  };
  const openPayment = (draft: Partial<PaymentDraft> | null) => {
    setPaymentDraft(draft);
    setPaymentOpen(true);
  };

  const handleDelete = (id: string) => {
    deleteBudgetItem.mutate(id, {
      onSuccess: () => toast({ title: t('trips.budget.deleted') }),
      onError: (err) =>
        toast({
          title: t('trips.budget.deleteFailed'),
          description: err instanceof Error ? err.message : String(err),
          variant: 'destructive',
        }),
    });
    setDeleteConfirmId(null);
  };

  const handleExport = () => {
    const columns = expenseExportColumns(members, {
      date: t('trips.budget.date', 'Date'),
      title: t('trips.budget.titleLabel', 'Title'),
      category: t('trips.budget.category', 'Category'),
      amount: t('trips.budget.amount', 'Amount'),
      currency: t('trips.budget.currency', 'Currency'),
      paidBy: t('trips.budget.paidByLabel', 'Paid by'),
      splitMode: t('trips.budget.split.label', 'Split'),
      type: t('trips.budget.export.type', 'Type'),
      expense: t('trips.budget.export.expense', 'Expense'),
      payment: t('trips.budget.export.payment', 'Payment'),
      notes: t('trips.budget.notes', 'Notes'),
      unknown: t('trips.budget.unknownMember', 'Unknown'),
    });
    const slug = (tripTitle || 'trip')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    exportToCsv([...items].reverse(), columns, `${slug || 'trip'}-expenses.csv`);
  };

  const dialogs = (
    <>
      <AddBudgetDialog
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setEditingItem(null);
        }}
        tripId={tripId}
        members={people}
        defaultCurrency={defaultCurrency}
        currentUserId={user?.id}
        item={editingItem}
      />
      <RecordPaymentDialog
        open={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        tripId={tripId}
        members={people}
        defaultCurrency={defaultCurrency}
        draft={paymentDraft}
      />
      <EstimateCostsDialog
        open={estimateOpen}
        onClose={() => setEstimateOpen(false)}
        tripId={tripId}
        members={people}
        currentUserId={user?.id}
      />
    </>
  );

  if (isLoading) return <PageLoadingState count={3} variant="list" />;

  const expenses = items.filter((i) => !i.is_reimbursement);
  const payments = items.filter((i) => i.is_reimbursement);

  const primaryCurrency = defaultCurrency;
  const chartData = Object.entries(summary.totalByCategory)
    .map(([cat, currencies]) => ({
      name: categoryLabel(cat),
      value:
        summary.totalByCategoryConverted[cat] ??
        currencies[primaryCurrency] ??
        Object.values(currencies)[0] ??
        0,
      color: categoryColors[cat] || categoryColors.other,
    }))
    .filter((d) => d.value > 0);

  const itemsByCategory: Record<string, BudgetItem[]> = {};
  for (const item of expenses) {
    const cat = item.category || 'other';
    if (!itemsByCategory[cat]) itemsByCategory[cat] = [];
    itemsByCategory[cat].push(item);
  }

  if (items.length === 0) {
    return (
      <>
        <div className="text-center py-6 md:py-10 px-4 border-[1.5px] border-dashed border-border rounded-container">
          <div
            className="w-14 h-14 rounded-element flex items-center justify-center mx-auto mb-1.5"
            style={{ backgroundColor: `${brand}1a` }}
          >
            <Wallet size={26} style={{ color: brand }} />
          </div>
          <h6 className="font-bold mb-0.5 text-lg">{t('trips.budget.emptyTitle')}</h6>
          <p className="text-sm text-muted-foreground mb-4 max-w-[360px] mx-auto">
            {t('trips.budget.emptyDescription')}
          </p>
          {canEdit && (
            <div className="flex gap-1 justify-center flex-wrap">
              <Button variant="brand" onClick={openNewExpense}>
                <Plus size={16} className="mr-1.5" />
                {t('trips.budget.addExpense')}
              </Button>
              <Button variant="outline" onClick={() => setEstimateOpen(true)}>
                <Sparkles size={16} className="mr-1.5" />
                {t('trips.budget.estimateCosts', { defaultValue: 'Estimate costs' })}
              </Button>
            </div>
          )}
        </div>
        {dialogs}
      </>
    );
  }

  const renderRow = (item: BudgetItem) => {
    const recipient = item.split_among[0];
    const myShare =
      !item.is_reimbursement && user?.id && item.split_among.includes(user.id)
        ? computeShares({ ...item, amount: Number(item.amount) }).get(user.id)
        : undefined;
    return (
      <Card key={item.id} className="mb-1">
        <CardContent>
          <div className="flex items-center gap-[0.3125rem]">
            <Avatar className="w-8 h-8 text-13">
              {memberAvatar(item.paid_by) && <AvatarImage src={memberAvatar(item.paid_by)} />}
              <AvatarFallback>{memberName(item.paid_by)[0]?.toUpperCase()}</AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold truncate">
                {item.is_reimbursement
                  ? t('trips.budget.payment.itemTitle', {
                      defaultValue: '{{from}} paid {{to}}',
                      from: memberName(item.paid_by),
                      to: memberName(recipient),
                    })
                  : item.title}
              </p>
              <div className="flex items-center gap-1 flex-wrap text-muted-foreground">
                {item.date && <span className="text-xs">{item.date}</span>}
                {!item.is_reimbursement && (
                  <span className="text-xs">
                    {t('trips.budget.paidByName', {
                      defaultValue: 'Paid by {{name}}',
                      name: memberName(item.paid_by),
                    })}
                  </span>
                )}
                {!item.is_reimbursement && item.split_among.length > 1 && (
                  <Badge variant="outline">
                    {t('trips.budget.splitWays', { count: item.split_among.length })}
                  </Badge>
                )}
                {!item.is_reimbursement && item.split_mode !== 'evenly' && (
                  <Badge variant="outline">{splitModeLabel(item.split_mode)}</Badge>
                )}
                {myShare != null && (
                  <span className="text-xs tabular-nums">
                    {t('trips.budget.yourShareOf', {
                      defaultValue: 'Your share {{amount}}',
                      amount: formatAmount(myShare, item.currency),
                    })}
                  </span>
                )}
              </div>
              {item.notes && (
                <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{item.notes}</p>
              )}
            </div>
            <span className="text-sm font-bold tabular-nums">
              {formatAmount(Number(item.amount), item.currency)}
            </span>
            {canEdit && !item.is_reimbursement && (
              <Button
                variant="ghost"
                className="h-7 w-7 p-0 opacity-60 hover:opacity-100 transition-opacity duration-fast"
                onClick={() => openEdit(item)}
                aria-label={t('trips.budget.editAria', {
                  defaultValue: 'Edit {{title}}',
                  title: item.title,
                })}
              >
                <Pencil size={14} />
              </Button>
            )}
            {canEdit && (
              <Button
                variant="ghost"
                className="h-7 w-7 p-0 opacity-45 hover:opacity-100 hover:text-destructive transition-[opacity,color] duration-fast"
                onClick={() => setDeleteConfirmId(item.id)}
                aria-label={t('trips.budget.deleteAria')}
              >
                <Trash2 size={14} />
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    );
  };

  return (
    <div>
      {/* Toolbar */}
      <div className="flex flex-wrap gap-2 mb-4">
        {canEdit && (
          <>
            <Button variant="brand" size="sm" onClick={openNewExpense}>
              <Plus size={14} className="mr-1.5" />
              {t('trips.budget.addExpense')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => openPayment(null)}>
              <Banknote size={14} className="mr-1.5" />
              {t('trips.budget.payment.title', 'Record a payment')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setEstimateOpen(true)}>
              <Sparkles size={14} className="mr-1.5" />
              {t('trips.budget.estimateCosts', { defaultValue: 'Estimate costs' })}
            </Button>
          </>
        )}
        <Button variant="outline" size="sm" onClick={handleExport}>
          <Download size={14} className="mr-1.5" />
          {t('trips.budget.exportCsv', 'Export CSV')}
        </Button>
      </div>

      {/* Summary card */}
      <Card>
        <CardContent>
          <div className="flex items-center justify-between mb-1">
            <span className="uppercase tracking-[0.06em] font-bold text-muted-foreground text-xs2">
              {t('trips.budget.totalSpend')}
            </span>
            <Badge variant="secondary">
              {t('trips.budget.membersCount', { count: people.length })}
            </Badge>
          </div>
          <div className="flex items-baseline gap-4 flex-wrap">
            {Object.keys(summary.totalByCurrency).length > 1 && summary.totalConverted != null ? (
              <>
                <span className="text-2xl md:text-headline font-bold tabular-nums">
                  {formatAmount(summary.totalConverted, defaultCurrency)}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  (
                  {Object.entries(summary.totalByCurrency)
                    .map(([cur, total]) => formatAmount(total, cur))
                    .join(' + ')}
                  )
                </span>
              </>
            ) : Object.keys(summary.totalByCurrency).length > 0 ? (
              Object.entries(summary.totalByCurrency).map(([cur, total]) => (
                <span key={cur} className="text-2xl md:text-headline font-bold tabular-nums">
                  {formatAmount(total, cur)}
                </span>
              ))
            ) : (
              <span className="text-2xl md:text-headline font-bold tabular-nums">
                {formatAmount(0, defaultCurrency)}
              </span>
            )}
          </div>
          <span className="text-xs text-muted-foreground block mt-0.5">
            {t('trips.budget.itemsCount', { count: expenses.length })}
            {summary.unconvertedCount > 0 &&
              ` · ${t('trips.budget.unconvertedItems', { count: summary.unconvertedCount, defaultValue: '{{count}} item(s) skipped (unknown currency)' })}`}
          </span>
        </CardContent>
      </Card>

      {/* Pie chart */}
      {chartData.length > 0 && (
        <Card className="mt-4">
          <CardContent>
            <span className="uppercase tracking-[0.06em] font-bold text-muted-foreground text-xs2 block mb-1">
              {t('trips.budget.spendingByCategory')}
            </span>
            <div style={{ height: 200 }}>
              <DonutChart data={chartData} format={(v) => formatAmount(v, primaryCurrency)} />
            </div>
            <div className="flex flex-wrap gap-[0.375rem] justify-center mt-2">
              {chartData.map((d) => (
                <Badge key={d.name} variant="outline">
                  <span className="inline-flex items-center gap-0.5">
                    <span
                      className="inline-block w-2 h-2 rounded-full"
                      style={{ backgroundColor: d.color }}
                    />
                    {d.name}: {formatAmount(d.value, primaryCurrency)}
                  </span>
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <CostSplitSummary
        items={items}
        members={members}
        defaultCurrency={defaultCurrency}
        currentUserId={user?.id}
        canRecord={canEdit}
        onSettle={(s) =>
          openPayment({
            from: s.from_user_id,
            to: s.to_user_id,
            amount: s.amount,
            currency: defaultCurrency,
          })
        }
      />

      {/* Expenses grouped by category */}
      {Object.entries(itemsByCategory).map(([cat, catItems]) => {
        const Icon = CATEGORY_ICONS[cat] || Package;
        const color = categoryColors[cat] || categoryColors.other;
        const catTotal: Record<string, number> = {};
        for (const item of catItems) {
          catTotal[item.currency] = (catTotal[item.currency] || 0) + Number(item.amount);
        }

        return (
          <div key={cat} className="mt-4">
            <div className="flex items-center justify-between mb-[0.3125rem]">
              <div className="flex items-center gap-1">
                <div
                  className="w-7 h-7 rounded-badge flex items-center justify-center"
                  style={{ backgroundColor: `${color}1f` }}
                >
                  <Icon size={14} style={{ color }} />
                </div>
                <span className="font-bold text-sm">{categoryLabel(cat)}</span>
              </div>
              <div className="flex gap-1">
                {Object.entries(catTotal).map(([cur, total]) => (
                  <span key={cur} className="text-sm font-bold text-muted-foreground tabular-nums">
                    {formatAmount(total, cur)}
                  </span>
                ))}
              </div>
            </div>

            {catItems.map(renderRow)}
          </div>
        );
      })}

      {/* Payments between members */}
      {payments.length > 0 && (
        <div className="mt-4">
          <div className="flex items-center gap-1 mb-[0.3125rem]">
            <div className="w-7 h-7 rounded-badge flex items-center justify-center bg-muted">
              <ArrowRight size={14} />
            </div>
            <span className="font-bold text-sm">{t('trips.budget.payments', 'Payments')}</span>
          </div>
          {payments.map(renderRow)}
        </div>
      )}

      <div className="mt-4">
        <Button variant="outline" size="sm" onClick={() => setBundleOpen(true)}>
          <Wallet size={14} className="mr-1.5" />
          {t('trips.budget.bundleBookings', 'Bundle bookings')}
        </Button>
      </div>

      <BookingActivitySection tripId={tripId} />

      <BundledCheckoutDialog open={bundleOpen} onOpenChange={setBundleOpen} tripId={tripId} />

      {dialogs}

      {/* Delete confirmation */}
      <Dialog open={!!deleteConfirmId} onOpenChange={(open) => !open && setDeleteConfirmId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('trips.budget.deleteTitle')}</DialogTitle>
            <DialogDescription>{t('trips.budget.deleteConfirm')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirmId(null)}>
              {t('trips.card.cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteConfirmId && handleDelete(deleteConfirmId)}
            >
              {t('trips.card.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
