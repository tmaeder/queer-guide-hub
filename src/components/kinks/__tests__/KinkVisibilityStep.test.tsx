import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { KinkCategoryVisibility, KinkTier } from '@/lib/kinks/types';

const mutateAsync = vi.fn();
const toast = vi.fn();
let saved: Map<string, KinkCategoryVisibility> | undefined = new Map();
let loadError = false;

vi.mock('@/hooks/useKinkVisibility', () => ({
  useMyKinkVisibility: () => ({ data: saved, isError: loadError }),
  useSetKinkVisibility: () => ({ mutateAsync, isPending: false }),
}));
vi.mock('@/hooks/useKinkTaxonomy', () => ({
  useKinkTaxonomy: () => ({
    data: {
      categories: ['a', 'b', 'c', 'd'].map((id) => ({
        id,
        slug: id,
        label: `Cat ${id.toUpperCase()}`,
        label_i18n: {},
      })),
    },
  }),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { language: 'en' }, t: (k: string, d?: string) => d ?? k }),
}));
// Radix Select as a native <select>, so options can be picked in jsdom.
vi.mock('@/components/ui/select', async () => {
  const React = await import('react');
  type El = React.ReactElement<Record<string, unknown>>;
  const SelectTrigger = () => null;
  const SelectContent = ({ children }: { children: React.ReactNode }) => children;
  const Select = ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (v: string) => void;
    children: React.ReactNode;
  }) => {
    const parts = React.Children.toArray(children) as El[];
    const trigger = parts.find((p) => p.type === SelectTrigger);
    const content = parts.find((p) => p.type === SelectContent);
    return (
      <select
        id={trigger?.props.id as string | undefined}
        aria-label={trigger?.props['aria-label'] as string | undefined}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
      >
        {value === '' && <option value="">—</option>}
        {content?.props.children as React.ReactNode}
      </select>
    );
  };
  return {
    Select,
    SelectTrigger,
    SelectContent,
    SelectValue: () => null,
    SelectItem: ({
      value,
      children,
      aside,
    }: {
      value: string;
      children: React.ReactNode;
      aside?: string;
    }) => (
      <option value={value}>
        {children}
        {aside ? ` — ${aside}` : ''}
      </option>
    ),
  };
});

import { KinkVisibilityStep } from '../KinkVisibilityStep';

type Written = { category_id: string; tier: KinkTier; include_in_share: boolean };

function setSaved(rows: Record<string, KinkTier>, share: string[] = []) {
  saved = new Map(
    Object.entries(rows).map(([id, tier]) => [
      id,
      { category_id: id, tier, include_in_share: share.includes(id) },
    ]),
  );
}

let qc: QueryClient;
function renderStep(onDone?: () => void) {
  qc = new QueryClient();
  vi.spyOn(qc, 'invalidateQueries');
  return render(
    <QueryClientProvider client={qc}>
      <KinkVisibilityStep onDone={onDone} />
    </QueryClientProvider>,
  );
}

function deferred() {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const main = () => screen.getByLabelText('Who can see your checklist') as HTMLSelectElement;
const row = (name: string) => screen.getByLabelText(`Who can see ${name}`) as HTMLSelectElement;
const summary = () => screen.getByText(/Different for some categories/);
const batch = (n: number) => mutateAsync.mock.calls[n][0] as Written[];
const ids = (rows: Written[]) => rows.map((r) => r.category_id).sort();
const pick = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const flush = () => act(async () => {});

describe('KinkVisibilityStep', () => {
  beforeEach(() => {
    mutateAsync.mockReset().mockResolvedValue(undefined);
    toast.mockReset();
    loadError = false;
    setSaved({});
  });

  it('shows Only me when nothing is saved', () => {
    renderStep();
    expect(main().value).toBe('private');
    expect(summary().textContent).toContain('(0)');
  });

  it('uses the tier most categories have', () => {
    setSaved({ a: 'matches', b: 'matches', c: 'members' });
    renderStep();
    expect(main().value).toBe('matches');
  });

  it('breaks a tie on first load towards the more private tier', () => {
    setSaved({ a: 'members', b: 'members', c: 'unlocked', d: 'unlocked' });
    renderStep();
    expect(main().value).toBe('unlocked');
  });

  it('keeps the shown main level when one exception change makes a tie', async () => {
    setSaved({ a: 'members', b: 'members', c: 'members', d: 'private' });
    renderStep();
    expect(main().value).toBe('members');
    pick(screen.getByLabelText('Add a category'), 'a');
    pick(row('Cat A'), 'private');
    await flush();
    expect(main().value).toBe('members');
    expect(summary().textContent).toContain('(2)');
  });

  it('changing the main level writes only the categories at the old level, keeping include_in_share', async () => {
    setSaved({ a: 'members', b: 'matches', c: 'private' }, ['a', 'c']); // d: no row
    renderStep();
    pick(main(), 'members');
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(batch(0).sort((x, y) => x.category_id.localeCompare(y.category_id))).toEqual([
      { category_id: 'c', tier: 'members', include_in_share: true },
      { category_id: 'd', tier: 'members', include_in_share: false },
    ]);
  });

  it('lists exactly the differing categories and counts them', () => {
    setSaved({ a: 'members', b: 'matches' });
    renderStep();
    expect(summary().textContent).toContain('(2)');
    expect(row('Cat A')).toBeInTheDocument();
    expect(row('Cat B')).toBeInTheDocument();
    expect(screen.queryByLabelText('Who can see Cat C')).toBeNull();
  });

  it('removes an exception set back to the main level', async () => {
    setSaved({ a: 'members' }, ['a']);
    renderStep();
    pick(row('Cat A'), 'private');
    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith([
        { category_id: 'a', tier: 'private', include_in_share: true },
      ]),
    );
    expect(screen.queryByLabelText('Who can see Cat A')).toBeNull();
    expect(summary().textContent).toContain('(0)');
  });

  it('adds a row for a category picked in Add a category', async () => {
    renderStep();
    const add = screen.getByLabelText('Add a category');
    expect(within(add).queryByText('Cat B')).not.toBeNull();
    pick(add, 'b');
    expect(row('Cat B').value).toBe('private');
    await flush();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('in settings has no Save button or share checkboxes and never writes on mount', async () => {
    renderStep();
    await flush();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('renders and writes nothing while saved visibility is still loading', async () => {
    saved = undefined;
    const { container } = renderStep(vi.fn());
    await flush();
    expect(container.textContent).toBe('');
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('says so when saved visibility could not be loaded', () => {
    saved = undefined;
    loadError = true;
    renderStep();
    expect(screen.getByText('Could not load your checklist visibility.')).toBeInTheDocument();
  });

  it('reverts to the stored value and toasts when a save fails', async () => {
    setSaved({ a: 'members' });
    mutateAsync.mockRejectedValueOnce(new Error('boom'));
    renderStep();
    pick(row('Cat A'), 'matches');
    expect(row('Cat A').value).toBe('matches');
    await waitFor(() => expect(row('Cat A').value).toBe('members'));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Could not save' }));
    expect(qc.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['kink-visibility', 'me'] });
  });

  it('writes two quick saves one after the other, in order', async () => {
    const first = deferred();
    mutateAsync.mockReturnValueOnce(first.promise);
    renderStep();
    pick(main(), 'members');
    pick(screen.getByLabelText('Add a category'), 'a');
    pick(row('Cat A'), 'private');
    await flush();
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(ids(batch(0))).toEqual(['a', 'b', 'c', 'd']);
    first.resolve();
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(2));
    expect(batch(1)).toEqual([{ category_id: 'a', tier: 'private', include_in_share: false }]);
  });

  it('keeps a newer edit when an older save fails', async () => {
    setSaved({ a: 'members' });
    const first = deferred();
    mutateAsync.mockReturnValueOnce(first.promise);
    renderStep();
    pick(row('Cat A'), 'matches');
    pick(row('Cat A'), 'unlocked');
    first.reject(new Error('boom'));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(2));
    await flush();
    expect(toast).toHaveBeenCalled();
    expect(row('Cat A').value).toBe('unlocked');
  });

  it('wizard Continue writes private rows for categories without one, then calls onDone', async () => {
    setSaved({ a: 'members' }, ['a']);
    const write = deferred();
    mutateAsync.mockReturnValueOnce(write.promise);
    const onDone = vi.fn();
    renderStep(onDone);
    const button = screen.getByRole('button', { name: 'Continue' });
    fireEvent.click(button);
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(batch(0)).toEqual(
      ['b', 'c', 'd'].map((id) => ({ category_id: id, tier: 'private', include_in_share: false })),
    );
    expect(button).toBeDisabled();
    expect(onDone).not.toHaveBeenCalled();
    write.resolve();
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  });
});
