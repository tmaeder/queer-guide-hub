import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import type { KinkCategoryVisibility, KinkTier } from '@/lib/kinks/types';

const mutateAsync = vi.fn();
let saved = new Map<string, KinkCategoryVisibility>();

vi.mock('@/hooks/useKinkVisibility', () => ({
  useMyKinkVisibility: () => ({ data: saved }),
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
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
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

function setSaved(rows: Record<string, KinkTier>, share: string[] = []) {
  saved = new Map(
    Object.entries(rows).map(([id, tier]) => [
      id,
      { category_id: id, tier, include_in_share: share.includes(id) },
    ]),
  );
}

const main = () => screen.getByLabelText('Who can see your checklist') as HTMLSelectElement;
const summary = () => screen.getByText(/Different for some categories/);
const written = () =>
  (mutateAsync.mock.calls[0][0] as { category_id: string }[]).map((r) => r.category_id).sort();

describe('KinkVisibilityStep', () => {
  beforeEach(() => {
    mutateAsync.mockReset().mockResolvedValue(undefined);
    setSaved({});
  });

  it('shows Only me when nothing is saved', () => {
    render(<KinkVisibilityStep />);
    expect(main().value).toBe('private');
    expect(summary().textContent).toContain('(0)');
  });

  it('uses the tier most categories have', () => {
    setSaved({ a: 'matches', b: 'matches', c: 'members' });
    render(<KinkVisibilityStep />);
    expect(main().value).toBe('matches');
  });

  it('breaks a tie towards the more private tier', () => {
    setSaved({ a: 'members', b: 'members', c: 'unlocked', d: 'unlocked' });
    render(<KinkVisibilityStep />);
    expect(main().value).toBe('unlocked');
  });

  it('changing the main level writes only the categories at the old level', () => {
    setSaved({ a: 'members', b: 'matches' }, ['a']); // c, d: private (no row)
    render(<KinkVisibilityStep />);
    fireEvent.change(main(), { target: { value: 'members' } });
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(written()).toEqual(['c', 'd']);
    const rows = mutateAsync.mock.calls[0][0] as { tier: string; include_in_share: boolean }[];
    expect(rows.every((r) => r.tier === 'members' && r.include_in_share === false)).toBe(true);
  });

  it('lists exactly the differing categories and counts them', () => {
    setSaved({ a: 'members', b: 'matches' });
    render(<KinkVisibilityStep />);
    expect(summary().textContent).toContain('(2)');
    expect(screen.getByLabelText('Who can see Cat A')).toBeInTheDocument();
    expect(screen.getByLabelText('Who can see Cat B')).toBeInTheDocument();
    expect(screen.queryByLabelText('Who can see Cat C')).toBeNull();
  });

  it('removes an exception set back to the main level', () => {
    setSaved({ a: 'members' }, ['a']);
    render(<KinkVisibilityStep />);
    fireEvent.change(screen.getByLabelText('Who can see Cat A'), { target: { value: 'private' } });
    expect(mutateAsync).toHaveBeenCalledWith([
      { category_id: 'a', tier: 'private', include_in_share: true },
    ]);
    expect(screen.queryByLabelText('Who can see Cat A')).toBeNull();
    expect(summary().textContent).toContain('(0)');
  });

  it('adds a row for a category picked in Add a category', () => {
    render(<KinkVisibilityStep />);
    const add = screen.getByLabelText('Add a category');
    expect(within(add).queryByText('Cat B')).not.toBeNull();
    fireEvent.change(add, { target: { value: 'b' } });
    expect((screen.getByLabelText('Who can see Cat B') as HTMLSelectElement).value).toBe('private');
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('has no Save button or share checkboxes in settings', () => {
    render(<KinkVisibilityStep />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('shows Continue in the wizard and calls onDone', () => {
    const onDone = vi.fn();
    render(<KinkVisibilityStep onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onDone).toHaveBeenCalled();
  });
});
