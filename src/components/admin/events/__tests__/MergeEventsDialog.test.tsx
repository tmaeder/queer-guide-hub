/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MergeEventsDialog, type EventMergePreview } from '../MergeEventsDialog';

const { rpc, toast } = vi.hoisted(() => ({
  rpc: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));
vi.mock('sonner', () => ({ toast }));

const record = (id: string, title: string, extra = {}) => ({
  id,
  title,
  slug: `${id}-slug`,
  start_date: '2027-01-29T18:00:00+00:00',
  timezone: 'Europe/Berlin',
  city: 'Hamburg',
  venue_name: 'Bar',
  series: false,
  values: { title, description: null },
  sources: [{ id: `${id}-source`, source: `${id}-provider`, url: `https://example.com/${id}` }],
  redirects: [],
  moves: { attendees: 0 },
  stays: { favorites: 0 },
  ...extra,
});
const base: EventMergePreview = {
  keep_id: 'a',
  revision: 'r1',
  records: [
    record('a', 'Night A'),
    record('b', 'Night B', { redirects: ['older-b'], moves: { attendees: 2 } }),
  ],
  automatic: { title: 'Night A', description: null },
  blockers: [],
  warnings: [],
};
let preview: EventMergePreview;
const onClose = vi.fn();
const onChanged = vi.fn();
const mergeCalls = () => rpc.mock.calls.filter(([name]) => name === 'admin_merge_events');

function mount(ids = ['a', 'b']) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MergeEventsDialog eventIds={ids} onClose={onClose} onChanged={onChanged} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  preview = base;
  rpc.mockImplementation(async (name: string) =>
    name === 'admin_event_merge_preview'
      ? { data: preview, error: null }
      : name === 'admin_merge_events'
        ? { data: { audit_ids: ['audit'] }, error: null }
        : { data: { undone: 1 }, error: null },
  );
});

describe('merge selected events', () => {
  it('names the venue a merge would add, asks first, and lets the editor decline it', async () => {
    preview = {
      ...base,
      records: [
        record('a', 'Night A', { values: { venue_id: null } }),
        record('b', 'Night B', { values: { venue_id: 'v1' } }),
      ],
      automatic: { venue_id: 'v1' },
      references: { v1: 'Voqueer · Rue 1 · Lausanne' },
      warnings: [{ code: 'venue_added', event_id: 'b' }],
    };
    mount();
    const venue = await screen.findByRole('group', { name: 'linked venue' });
    expect(within(venue).getByText('Voqueer · Rue 1 · Lausanne')).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Merge 2 events' });
    expect(button).toBeDisabled();
    fireEvent.click(within(venue).getAllByRole('radio')[0]);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(button);
    await waitFor(() => expect(mergeCalls()).toHaveLength(1));
    expect(mergeCalls()[0][1]).toMatchObject({
      p_choices: { venue_id: 'a' },
      p_confirmed: ['venue_added'],
    });
  });

  it('shows sources and redirects, then merges with the chosen values', async () => {
    mount();
    expect(await screen.findByText(/b-provider/)).toBeInTheDocument();
    expect(screen.queryByText(/a-provider/)).toBeNull();
    expect(screen.getByText('/events/b-slug → /events/a-slug')).toBeInTheDocument();
    expect(screen.getByText('/events/older-b → /events/a-slug')).toBeInTheDocument();
    expect(screen.getByText('2 attendees')).toBeInTheDocument();
    const title = screen.getByRole('group', { name: 'title' });
    fireEvent.click(within(title).getByRole('radio', { name: /Merged: Night B/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Merge 2 events' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mergeCalls()[0][1]).toEqual({
      p_keep_id: 'a',
      p_drop_ids: ['b'],
      p_revision: 'r1',
      p_choices: { title: 'b' },
      p_confirmed: [],
    });
    expect(onChanged).toHaveBeenCalledTimes(1);

    toast.success.mock.calls[0][1].action.onClick();
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('admin_undo_event_merges', { p_audit_ids: ['audit'] }),
    );
  });

  it('asks for the preview of the other survivor', async () => {
    mount();
    fireEvent.click(await screen.findByRole('radio', { name: /^Night B/ }));
    await waitFor(() =>
      expect(rpc).toHaveBeenLastCalledWith('admin_event_merge_preview', {
        p_keep_id: 'b',
        p_drop_ids: ['a'],
      }),
    );
  });

  it('needs a confirmation when the start times differ', async () => {
    preview = { ...base, warnings: [{ code: 'start', event_id: 'b' }] };
    mount();
    expect(await screen.findByText(/this date disappears from the site/)).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Merge 2 events' });
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(button).toBeEnabled();
    fireEvent.click(button);
    await waitFor(() => expect(mergeCalls()).toHaveLength(1));
    expect(mergeCalls()[0][1].p_confirmed).toEqual(['start']);
  });

  it('shows calendar-day starts and per-bound end clocks in each source zone without changing merge choices', async () => {
    const aStart = '2027-02-25T00:00:00Z';
    const bStart = '2027-06-13T00:00:00Z';
    const aEnd = '2027-02-26T00:00:00Z';
    const bEnd = '2027-06-14T00:00:00Z';
    preview = {
      ...base,
      records: [
        record('a', 'Night A', {
          start_date: aStart,
          end_date: aEnd,
          timezone: 'America/Los_Angeles',
          field_provenance: { start_date: { precision: 'day' }, end_date: { precision: 'day' } },
          values: { start_date: aStart, end_date: aEnd },
        }),
        record('b', 'Night B', {
          start_date: bStart,
          end_date: bEnd,
          timezone: 'America/New_York',
          field_provenance: { start_date: { precision: 'day' }, end_date: { precision: 'minute' } },
          values: { start_date: bStart, end_date: bEnd },
        }),
      ],
      automatic: { start_date: aStart, end_date: aEnd },
      warnings: [{ code: 'start', event_id: 'b' }],
    };
    mount();
    expect(
      await screen.findByRole('radio', { name: /^Night A.*Feb 25, 2027.*All Day/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('radio', { name: /^Night B.*Jun 13, 2027.*All Day/ }),
    ).toBeInTheDocument();
    const start = screen.getByRole('group', { name: 'start date' });
    const end = screen.getByRole('group', { name: 'end date' });
    expect(within(start).getByText('Feb 25, 2027 • All Day')).toBeInTheDocument();
    expect(within(start).getByText('Jun 13, 2027 • All Day')).toBeInTheDocument();
    expect(within(end).getByText('Feb 26, 2027 • All Day')).toBeInTheDocument();
    expect(within(end).getByText('Jun 13, 2027 • 8:00 PM EDT')).toBeInTheDocument();
    fireEvent.click(within(start).getByRole('radio', { name: /Merged: Night B/ }));
    const button = screen.getByRole('button', { name: 'Merge 2 events' });
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(button);
    await waitFor(() => expect(mergeCalls()).toHaveLength(1));
    expect(mergeCalls()[0][1]).toMatchObject({
      p_choices: { start_date: 'b' },
      p_confirmed: ['start'],
    });
  });
  it('does not present identical timestamps with distinct source precision as the same human date', async () => {
    const start = '2027-02-25T00:00:00Z';
    preview = {
      ...base,
      records: [
        record('a', 'Night A', {
          start_date: start,
          timezone: 'America/Los_Angeles',
          field_provenance: { start_date: { precision: 'day' } },
          values: { start_date: start },
        }),
        record('b', 'Night B', {
          start_date: start,
          timezone: 'America/Los_Angeles',
          field_provenance: { start_date: { precision: 'minute' } },
          values: { start_date: start },
        }),
      ],
      automatic: { start_date: start },
    };
    mount();
    expect(
      await screen.findByRole('radio', { name: /^Night A.*Feb 25, 2027.*All Day/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('radio', { name: /^Night B.*Feb 24, 2027.*4:00 PM PST/ }),
    ).toBeInTheDocument();
    const same = screen.getByText(/1 unchanged field/);
    fireEvent.click(same);
    expect(screen.getByText('Stays: Feb 25, 2027 • All Day')).toBeInTheDocument();
    expect(screen.getByText('Merged: Night B: Feb 24, 2027 • 4:00 PM PST')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'start date' })).toBeNull();
    expect(mergeCalls()).toHaveLength(0);
  });

  it('cannot merge a public with a non-public event', async () => {
    preview = { ...base, blockers: [{ code: 'visibility', event_id: 'b' }] };
    mount();
    expect(await screen.findByText('These events cannot be merged.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Merge 2 events' })).toBeDisabled();
    expect(screen.queryByText('Choose merged values')).toBeNull();
  });

  it('reloads the preview and stays open when an event changed', async () => {
    mount();
    await screen.findByText(/b-provider/);
    rpc.mockImplementationOnce(async () => ({
      data: null,
      error: { message: 'events changed; check the preview again' },
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Merge 2 events' }));
    expect(await screen.findByText(/changed in the meantime/)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenLastCalledWith('admin_event_merge_preview', expect.anything());
  });
});
