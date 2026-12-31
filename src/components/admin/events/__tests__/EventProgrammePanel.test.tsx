import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { EventProgrammePanel } from '@/components/admin/events/EventProgrammePanel';

/**
 * The panel is admin-gated, so a browser check needs a session. These assert the two
 * behaviours that are easy to get wrong and invisible until an editor hits them:
 *
 *  - `event_programme()` resolves EITHER side to the same root, so a child and its
 *    umbrella return identical payloads. Without the isChild split the panel looks the
 *    same from both ends and offers an editor the wrong action.
 *  - The depth guard lives in the database. Its refusal has to REACH the editor; a
 *    mutation that swallows the error leaves the UI showing a link that was rejected.
 */

const rpc = vi.fn();
const update = vi.fn();
const eq = vi.fn();

vi.mock('@/integrations/supabase/untyped', () => ({
  untypedSupabase: { rpc: (...a: unknown[]) => rpc(...a) },
  untypedFrom: () => ({ update: (...a: unknown[]) => update(...a) }),
}));

const toastSpy = vi.fn();
vi.mock('@/hooks/use-toast', () => ({ toast: (...a: unknown[]) => toastSpy(...a) }));

const UMBRELLA = {
  id: 'umbrella-1',
  title: 'lila Queer Festival',
  start_date: '2026-09-10T04:00:00Z',
  end_date: '2026-09-13T03:59:59Z',
};
const CHILD = {
  id: 'child-1',
  slug: 'lila-donnerstag',
  title: 'lila. 26 — Donnerstag',
  start_date: '2026-09-10T16:00:00Z',
  venue_name: 'Rote Fabrik',
};

function mountPanel(eventId: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <EventProgrammePanel eventId={eventId} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  rpc.mockReset();
  update.mockReset();
  eq.mockReset();
  toastSpy.mockReset();
  update.mockReturnValue({ eq: (...a: unknown[]) => eq(...a) });
  eq.mockResolvedValue({ error: null });
});

describe('EventProgrammePanel', () => {
  it('keeps malformed programme results inside the panel', async () => {
    rpc.mockResolvedValue({ data: { umbrella: null }, error: null });
    mountPanel('missing-children');
    expect(await screen.findByText('Could not load the programme.')).toBeVisible();
  });

  it('lists the children when opened on the umbrella', async () => {
    rpc.mockImplementation((fn: string) =>
      fn === 'event_programme'
        ? Promise.resolve({ data: { umbrella: UMBRELLA, children: [CHILD] }, error: null })
        : Promise.resolve({ data: [], error: null }),
    );

    mountPanel('umbrella-1');

    expect(await screen.findByText('lila. 26 — Donnerstag')).toBeInTheDocument();
    expect(screen.getByText(/Programme \(1\)/)).toBeInTheDocument();
    // On the umbrella there is nothing to detach FROM.
    expect(screen.queryByText(/Detach from/)).not.toBeInTheDocument();
  });

  it('tells the editor they are on a child, not the umbrella', async () => {
    // Same payload as above — the RPC resolves both sides to the root. Only the id
    // the panel was opened with distinguishes them.
    rpc.mockImplementation((fn: string) =>
      fn === 'event_programme'
        ? Promise.resolve({ data: { umbrella: UMBRELLA, children: [CHILD] }, error: null })
        : Promise.resolve({ data: [], error: null }),
    );

    mountPanel('child-1');

    expect(await screen.findByText(/Detach from lila Queer Festival/)).toBeInTheDocument();
    // A child cannot adopt, so suggestions must not be offered.
    expect(screen.queryByText('Suggested')).not.toBeInTheDocument();
  });

  it('does not ask for suggestions when opened on a child', async () => {
    rpc.mockImplementation((fn: string) =>
      fn === 'event_programme'
        ? Promise.resolve({ data: { umbrella: UMBRELLA, children: [CHILD] }, error: null })
        : Promise.resolve({ data: [], error: null }),
    );

    mountPanel('child-1');
    await screen.findByText(/Detach from/);

    expect(rpc.mock.calls.some(([fn]) => fn === 'event_programme_candidates_search')).toBe(false);
  });

  it('searches the complete eligible set before the first 40 and hides stale suggestions while typing', async () => {
    const firstForty = Array.from({ length: 40 }, (_, index) => ({
      id: `first-${index}`,
      slug: `first-${index}`,
      title: `Earlier event ${index}`,
      start_date: '2026-12-21T09:30:00Z',
      venue_name: 'Brussels',
    }));
    const matching = [
      {
        id: 'day-98',
        slug: 'fcknye-eve',
        title: 'FCKNYE Festival – New Year’s Eve',
        start_date: '2026-12-31T16:00:00Z',
        venue_name: 'Brussels Expo',
      },
      {
        id: 'day-106',
        slug: 'fcknye-day',
        title: 'FCKNYE Festival – New Year’s Day',
        start_date: '2027-01-01T15:30:00Z',
        venue_name: 'Brussels Expo',
      },
    ];
    rpc.mockImplementation((fn: string, args?: { p_search?: string }) =>
      fn === 'event_programme'
        ? Promise.resolve({ data: { umbrella: UMBRELLA, children: [] }, error: null })
        : Promise.resolve({
            data: args?.p_search === 'FCKNYE' ? matching : firstForty,
            error: null,
          }),
    );
    mountPanel('umbrella-1');
    expect(await screen.findByText('Earlier event 0')).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText('Filter suggestions'), 'FCKNYE');
    expect(screen.queryByText('Earlier event 0')).not.toBeInTheDocument();
    expect(await screen.findByText('FCKNYE Festival – New Year’s Eve')).toBeInTheDocument();
    expect(screen.getByText('FCKNYE Festival – New Year’s Day')).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith('event_programme_candidates_search', {
      p_event_id: 'umbrella-1',
      p_search: 'FCKNYE',
      p_limit: 40,
    });
    expect(update).not.toHaveBeenCalled();
    const row = screen.getByText('FCKNYE Festival – New Year’s Eve').closest('li')!;
    await userEvent.click(row.querySelector('button')!);
    await waitFor(() => expect(eq).toHaveBeenCalledWith('id', 'day-98'));
  });

  it('shows a failed candidate search as an error, not a false empty list', async () => {
    rpc.mockImplementation((fn: string) =>
      fn === 'event_programme'
        ? Promise.resolve({ data: { umbrella: UMBRELLA, children: [] }, error: null })
        : Promise.resolve({ data: null, error: new Error('search failed') }),
    );
    mountPanel('umbrella-1');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load programme suggestions',
    );
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Attach' })).not.toBeInTheDocument();
  });

  it('attaches a suggestion to the umbrella', async () => {
    rpc.mockImplementation((fn: string) =>
      fn === 'event_programme'
        ? Promise.resolve({ data: { umbrella: UMBRELLA, children: [] }, error: null })
        : Promise.resolve({
            data: [
              {
                id: 'cand-9',
                slug: 'drag-brunch',
                title: 'Drag Brunch',
                start_date: '2026-09-12T09:30:00Z',
                venue_name: 'Hive',
              },
            ],
            error: null,
          }),
    );

    mountPanel('umbrella-1');
    await userEvent.click(await screen.findByRole('button', { name: /Attach/ }));

    await waitFor(() => expect(update).toHaveBeenCalledWith({ parent_event_id: 'umbrella-1' }));
    expect(eq).toHaveBeenCalledWith('id', 'cand-9');
  });

  it("surfaces the database's refusal instead of swallowing it", async () => {
    rpc.mockImplementation((fn: string) =>
      fn === 'event_programme'
        ? Promise.resolve({ data: { umbrella: UMBRELLA, children: [CHILD] }, error: null })
        : Promise.resolve({ data: [], error: null }),
    );
    eq.mockResolvedValue({
      error: new Error('events cannot be nested more than one level deep'),
    });

    mountPanel('umbrella-1');
    await userEvent.click(await screen.findByRole('button', { name: /Detach/ }));

    await waitFor(() => expect(toastSpy).toHaveBeenCalled());
    const [arg] = toastSpy.mock.calls[0] as [{ description?: string; variant?: string }];
    expect(arg.description).toMatch(/one level deep/);
    expect(arg.variant).toBe('destructive');
  });

  it('prints no time for a midnight start rather than inventing one', async () => {
    // NOT a scan for "00:00": toLocaleTimeString with hour:'2-digit' renders midnight
    // as "12:00 AM" under the test locale, so that regex never matches in either
    // direction and the assertion passes on broken code. Mutation-tested — it did.
    // The separator is the tell: whenLabel only emits " · " when it emits a time, and
    // venue_name is null here so nothing else can add one.
    rpc.mockImplementation((fn: string) =>
      fn === 'event_programme'
        ? Promise.resolve({
            data: {
              umbrella: UMBRELLA,
              children: [
                {
                  ...CHILD,
                  title: 'All-day thing',
                  venue_name: null,
                  start_date: '2026-09-11T00:00:00',
                },
              ],
            },
            error: null,
          })
        : Promise.resolve({ data: [], error: null }),
    );

    mountPanel('umbrella-1');
    const row = (await screen.findByText('All-day thing')).closest('li');
    expect(row).not.toBeNull();
    expect(row!.textContent).not.toContain('·');
  });

  it('uses date-only precision for linked children and preserves explicit midnight clocks', async () => {
    rpc.mockImplementation((fn: string) =>
      fn === 'event_programme'
        ? Promise.resolve({
            data: {
              umbrella: UMBRELLA,
              children: [
                {
                  ...CHILD,
                  title: 'Basel Pride Walk',
                  date_precision: 'day',
                  venue_name: null,
                  start_date: '2027-06-26T00:00:00Z',
                },
                {
                  ...CHILD,
                  id: 'real-midnight',
                  slug: 'real-midnight',
                  title: 'Real midnight',
                  date_precision: 'datetime',
                  venue_name: null,
                  start_date: '2027-06-26T00:00:00',
                },
              ],
            },
            error: null,
          })
        : Promise.resolve({ data: [], error: null }),
    );
    mountPanel('umbrella-1');
    const dateOnly = (await screen.findByText('Basel Pride Walk')).closest('li');
    expect(dateOnly).toHaveTextContent(/26/);
    expect(dateOnly!.textContent).not.toContain('·');
    expect(screen.getByText('Real midnight').closest('li')!.textContent).toContain('·');
  });

  it('does print a time when there is a real one', async () => {
    // Positive control for the test above: without this, "no separator" also passes
    // on a whenLabel that never renders a time at all.
    rpc.mockImplementation((fn: string) =>
      fn === 'event_programme'
        ? Promise.resolve({
            data: {
              umbrella: UMBRELLA,
              children: [
                {
                  ...CHILD,
                  title: 'Evening thing',
                  venue_name: null,
                  start_date: '2026-09-11T19:30:00',
                },
              ],
            },
            error: null,
          })
        : Promise.resolve({ data: [], error: null }),
    );

    mountPanel('umbrella-1');
    const row = (await screen.findByText('Evening thing')).closest('li');
    expect(row!.textContent).toContain('·');
  });

  describe('programme role + official toggle', () => {
    function withChildren(children: unknown[]) {
      rpc.mockImplementation((fn: string) =>
        fn === 'event_programme'
          ? Promise.resolve({ data: { umbrella: UMBRELLA, children }, error: null })
          : Promise.resolve({ data: [], error: null }),
      );
    }

    it('shows the stored role and writes a new one for that child only', async () => {
      withChildren([{ ...CHILD, programme_role: 'party', programme_official: true }]);
      mountPanel('umbrella-1');

      const select = (await screen.findByRole('combobox', {
        name: /Role of lila\. 26/,
      })) as HTMLSelectElement;
      expect(select.value).toBe('party');

      await userEvent.selectOptions(select, 'main_party');

      await waitFor(() => expect(update).toHaveBeenCalledWith({ programme_role: 'main_party' }));
      expect(eq).toHaveBeenCalledWith('id', 'child-1');
      // Only the role column is sent — this control must never re-parent a child.
      expect(update.mock.calls[0][0]).not.toHaveProperty('parent_event_id');
    });

    it('clears the role with NULL, not an empty string the CHECK would reject', async () => {
      withChildren([{ ...CHILD, programme_role: 'workshop' }]);
      mountPanel('umbrella-1');

      const select = await screen.findByRole('combobox', { name: /Role of/ });
      await userEvent.selectOptions(select, '');

      await waitFor(() => expect(update).toHaveBeenCalledWith({ programme_role: null }));
    });

    it('offers exactly the closed vocabulary plus "No role"', async () => {
      withChildren([CHILD]);
      mountPanel('umbrella-1');

      const select = await screen.findByRole('combobox', { name: /Role of/ });
      const values = [...(select as HTMLSelectElement).options].map((o) => o.value);
      const { PROGRAMME_ROLES } = await import('@/lib/programmeRoles');
      expect(values).toEqual(['', ...PROGRAMME_ROLES]);
    });

    it('marks a child as satellite through the official switch', async () => {
      withChildren([{ ...CHILD, programme_official: true }]);
      mountPanel('umbrella-1');

      const toggle = await screen.findByRole('switch', { name: 'Official' });
      expect(toggle).toHaveAttribute('aria-checked', 'true');
      await userEvent.click(toggle);

      await waitFor(() => expect(update).toHaveBeenCalledWith({ programme_official: false }));
      expect(eq).toHaveBeenCalledWith('id', 'child-1');
    });

    it('renders a satellite child as switched off', async () => {
      // Positive control for the default below: without it, "checked" also passes on a
      // switch that ignores the field entirely.
      withChildren([{ ...CHILD, programme_official: false }]);
      mountPanel('umbrella-1');

      const toggle = await screen.findByRole('switch', { name: 'Official' });
      expect(toggle).toHaveAttribute('aria-checked', 'false');
    });

    it('treats a missing official flag as the DB default (official)', async () => {
      withChildren([CHILD]);
      mountPanel('umbrella-1');

      const toggle = await screen.findByRole('switch', { name: 'Official' });
      expect(toggle).toHaveAttribute('aria-checked', 'true');
    });

    it("surfaces the CHECK constraint's refusal", async () => {
      withChildren([CHILD]);
      eq.mockResolvedValue({
        error: new Error('new row violates check constraint "events_programme_role_check"'),
      });
      mountPanel('umbrella-1');

      await userEvent.selectOptions(
        await screen.findByRole('combobox', { name: /Role of/ }),
        'talk',
      );

      await waitFor(() => expect(toastSpy).toHaveBeenCalled());
      const [arg] = toastSpy.mock.calls[0] as [{ description?: string; variant?: string }];
      expect(arg.description).toMatch(/events_programme_role_check/);
      expect(arg.variant).toBe('destructive');
    });
  });
});
