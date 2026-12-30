/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const picks = [
  {
    id: 'p1',
    entity_type: 'venue',
    entity_id: 'v1',
    tier: 'top',
    rationale_md: 'Great bar',
    pros: [],
    cons: [],
    position: 0,
    is_orphaned: false,
    source_urls: [],
    verified_at: null,
  },
  {
    id: 'p2',
    entity_type: 'venue',
    entity_id: 'v2',
    tier: null,
    rationale_md: null,
    pros: [],
    cons: [],
    position: 1,
    is_orphaned: false,
    source_urls: [],
    verified_at: null,
  },
];
let updateResult: { error: { message: string } | null } = { error: null };
const updates: unknown[] = [];

function builder(table: string) {
  const b: Record<string, unknown> = {};
  const self = () => b;
  Object.assign(b, {
    select: self,
    eq: (col: string, val: unknown) => {
      if (b._update) {
        updates.push({ ...(b._update as object), [col]: val });
        return Promise.resolve(updateResult);
      }
      return b;
    },
    in: () => ({
      overrideTypes: () =>
        Promise.resolve({
          data: [
            { id: 'v1', name: 'BOILER' },
            { id: 'v2', name: 'Lab' },
          ],
          error: null,
        }),
    }),
    order: () => Promise.resolve({ data: table === 'guide_picks' ? picks : [], error: null }),
    update: (patch: unknown) => {
      b._update = patch;
      return b;
    },
  });
  return b;
}
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedFrom: (t: string) => builder(t),
  untypedSupabase: { functions: { invoke: vi.fn() } },
}));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));

import { GuidePicksPanel } from '../GuidePicksPanel';

const mount = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <GuidePicksPanel guideId="g1" />
    </QueryClientProvider>,
  );

describe('GuidePicksPanel', () => {
  beforeEach(() => {
    updates.length = 0;
    updateResult = { error: null };
  });

  it('shows compact summaries and expands only one pick at a time', async () => {
    mount();
    const first = await screen.findByRole('button', { name: /^BOILER/ });
    const second = screen.getByRole('button', { name: /^Lab/ });
    expect(first).toHaveAttribute('aria-expanded', 'false');
    expect(first.textContent).toContain('Our pick');
    expect(first.textContent).toContain('1 of 2 details');
    expect(screen.queryByLabelText('Why this pick')).toBeNull();
    fireEvent.click(first);
    expect(screen.getAllByLabelText('Why this pick')).toHaveLength(1);
    fireEvent.click(second);
    expect(first).toHaveAttribute('aria-expanded', 'false');
    expect(second).toHaveAttribute('aria-expanded', 'true');
  });

  it('does not save on blur; saves on "Save pick" and reports it', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /^BOILER/ }));
    const why = screen.getByLabelText('Why this pick');
    fireEvent.change(why, { target: { value: 'Best darkroom' } });
    fireEvent.blur(why);
    expect(updates).toHaveLength(0);
    expect(screen.getByText('Unsaved changes to this pick')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save pick' }));
    await waitFor(() => expect(updates).toHaveLength(1));
    expect(updates[0]).toMatchObject({ rationale_md: 'Best darkroom', id: 'p1' });
    expect(await screen.findByText('Saved')).toBeTruthy();
  });

  it('shows a failure with Retry instead of a vanishing toast', async () => {
    updateResult = { error: { message: 'denied' } };
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /^BOILER/ }));
    fireEvent.change(screen.getByLabelText('Why this pick'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save pick' }));
    expect(await screen.findByText('Not saved')).toBeTruthy();
    updateResult = { error: null };
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(updates).toHaveLength(2));
  });
});
