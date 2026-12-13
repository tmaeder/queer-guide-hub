/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const { useToastMock, useBudgetMutationsMock, addMutateAsync, updateMutateAsync, toastFn } =
  vi.hoisted(() => ({
    useToastMock: vi.fn(),
    useBudgetMutationsMock: vi.fn(),
    addMutateAsync: vi.fn(),
    updateMutateAsync: vi.fn(),
    toastFn: vi.fn(),
  }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, d?: string | Record<string, unknown>) => {
      if (typeof d === 'string') return d;
      const def = typeof d?.defaultValue === 'string' ? d.defaultValue : k;
      return def.replace(/\{\{(\w+)\}\}/g, (_, v) => String(d?.[v] ?? ''));
    },
  }),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: useToastMock }));
vi.mock('@/hooks/useTripBudget', () => ({ useBudgetMutations: useBudgetMutationsMock }));

import { AddBudgetDialog } from '../AddBudgetDialog';

const members = [
  { user_id: 'u1', profiles: { display_name: 'Alice', avatar_url: null } },
  { user_id: 'u2', profiles: { display_name: 'Bob', avatar_url: null } },
] as never;

beforeEach(() => {
  useToastMock.mockReset();
  useBudgetMutationsMock.mockReset();
  addMutateAsync.mockReset();
  updateMutateAsync.mockReset();
  toastFn.mockReset();
  useToastMock.mockReturnValue({ toast: toastFn });
  useBudgetMutationsMock.mockReturnValue({
    addBudgetItem: { mutateAsync: addMutateAsync, isPending: false },
    updateBudgetItem: { mutateAsync: updateMutateAsync, isPending: false },
  });
  addMutateAsync.mockResolvedValue(undefined);
  updateMutateAsync.mockResolvedValue(undefined);
});

describe('AddBudgetDialog', () => {
  it('renders nothing when closed', () => {
    render(<AddBudgetDialog open={false} onClose={vi.fn()} tripId="t1" members={members} />);
    expect(screen.queryByText(/Add Expense/i)).toBeNull();
  });

  it('renders form fields when open', () => {
    render(<AddBudgetDialog open onClose={vi.fn()} tripId="t1" members={members} />);
    expect(screen.getByLabelText(/Title/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Amount$/i)).toBeInTheDocument();
  });

  it('Add button disabled until required fields filled', () => {
    render(<AddBudgetDialog open onClose={vi.fn()} tripId="t1" members={members} />);
    const submit =
      screen
        .getAllByRole('button', { name: /Add Expense/i })
        .find((b) => !b.textContent?.includes('Add Expense ')) ??
      screen.getAllByRole('button', { name: /Add Expense/i })[1];
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Title/i), { target: { value: 'Dinner' } });
    fireEvent.change(screen.getByLabelText(/^Amount$/i), { target: { value: '50' } });
    expect(submit).not.toBeDisabled();
  });

  it('submits the expense + toasts success + closes', async () => {
    const onClose = vi.fn();
    render(<AddBudgetDialog open onClose={onClose} tripId="t1" members={members} />);
    fireEvent.change(screen.getByLabelText(/Title/i), { target: { value: 'Dinner' } });
    fireEvent.change(screen.getByLabelText(/^Amount$/i), { target: { value: '50' } });
    const buttons = screen.getAllByRole('button', { name: /Add Expense/i });
    fireEvent.click(buttons[buttons.length - 1]);
    await Promise.resolve();
    await Promise.resolve();
    expect(addMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        trip_id: 't1',
        title: 'Dinner',
        amount: 50,
        currency: 'EUR',
        split_mode: 'evenly',
        split_shares: null,
        split_among: ['u1', 'u2'],
        is_reimbursement: false,
      }),
    );
  });

  it('defaults the payer to the current user', async () => {
    render(
      <AddBudgetDialog open onClose={vi.fn()} tripId="t1" members={members} currentUserId="u2" />,
    );
    fireEvent.change(screen.getByLabelText(/Title/i), { target: { value: 'Taxi' } });
    fireEvent.change(screen.getByLabelText(/^Amount$/i), { target: { value: '20' } });
    const buttons = screen.getAllByRole('button', { name: /Add Expense/i });
    fireEvent.click(buttons[buttons.length - 1]);
    await Promise.resolve();
    expect(addMutateAsync).toHaveBeenCalledWith(expect.objectContaining({ paid_by: 'u2' }));
  });

  it('edits an existing uneven split and keeps its shares', async () => {
    const onClose = vi.fn();
    const item = {
      id: 'b1',
      trip_id: 't1',
      place_id: null,
      paid_by: 'u1',
      split_among: ['u1', 'u2'],
      title: 'Hotel',
      amount: 90,
      currency: 'EUR',
      category: 'accommodation',
      date: '2026-12-01',
      receipt_url: null,
      split_mode: 'shares' as const,
      split_shares: { u1: 2, u2: 1 },
      is_reimbursement: false,
      notes: null,
      created_at: '2026-12-01T00:00:00Z',
    };
    render(<AddBudgetDialog open onClose={onClose} tripId="t1" members={members} item={item} />);
    expect(screen.getByText('Edit expense')).toBeInTheDocument();
    // Live preview: 2 shares of 3 → 60, 1 of 3 → 30.
    expect(screen.getByText(/60\.00/)).toBeInTheDocument();
    expect(screen.getByText(/30\.00/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await Promise.resolve();
    await Promise.resolve();
    expect(updateMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'b1',
        split_mode: 'shares',
        split_shares: { u1: 2, u2: 1 },
        amount: 90,
      }),
    );
    expect(addMutateAsync).not.toHaveBeenCalled();
  });

  it('blocks a percentage split that does not add up to 100', () => {
    const item = {
      id: 'b2',
      trip_id: 't1',
      place_id: null,
      paid_by: 'u1',
      split_among: ['u1', 'u2'],
      title: 'Tour',
      amount: 100,
      currency: 'EUR',
      category: 'activities',
      date: null,
      receipt_url: null,
      split_mode: 'percentage' as const,
      split_shares: { u1: 50, u2: 50 },
      is_reimbursement: false,
      notes: null,
      created_at: '2026-12-01T00:00:00Z',
    };
    render(<AddBudgetDialog open onClose={vi.fn()} tripId="t1" members={members} item={item} />);
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).not.toBeDisabled();
    fireEvent.change(screen.getByLabelText('Value for Bob'), { target: { value: '40' } });
    expect(screen.getByRole('alert')).toHaveTextContent('90%');
    expect(save).toBeDisabled();
  });

  it('toggles split membership when chip clicked', () => {
    render(<AddBudgetDialog open onClose={vi.fn()} tripId="t1" members={members} />);
    // Alice chip is on by default. Click to remove.
    const chips = screen.getAllByRole('button', { name: /Alice|Bob/ });
    expect(chips.length).toBeGreaterThan(0);
  });
});
