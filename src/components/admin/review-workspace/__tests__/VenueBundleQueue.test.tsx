import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VenueBundleCandidate } from '@/hooks/useVenueBundles';

const state = vi.hoisted(() => ({
  candidates: [] as unknown[],
  unconfirmed: false,
  link: vi.fn(),
  undo: vi.fn(),
  noVenue: vi.fn(),
  sync: {} as Record<string, unknown>,
}));
const bundle = {
  name_key: 'eaglenyc',
  city_id: 'nyc',
  venue_name: 'Eagle NYC',
  city: 'New York City',
  country: 'US',
  address: '554 W 28th St',
  addresses: 1,
  events: 3,
  series: 2,
  sources: ['outxout'],
  exact_matches: 1,
};
const member = (event_id: string, title: string, series_key: string | null) => ({
  event_id,
  title,
  series_key,
  start_date: '2027-01-02T03:00:00Z',
  event_status: event_id === '2' && state.unconfirmed ? 'unconfirmed' : 'active',
  timezone: 'America/New_York',
  updated_at: 't',
  address: '554 W 28th St',
  source: 'outxout',
  source_url: null,
});
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => false }));
vi.mock('@/hooks/useReviewSyncStatus', () => ({
  useReviewSyncStatus: () => ({ data: state.sync, isError: false, isLoading: false }),
}));
vi.mock('@/hooks/useVenueBundles', () => ({
  useVenueBundles: () => ({
    data: {
      items: [bundle],
      total: 1,
      events_total: 3,
      sources: [{ source: 'outxout', events: 3 }],
    },
  }),
  useVenueBundle: () => ({
    data: {
      venue_name: 'Eagle NYC',
      members: [
        member('1', 'Jock Night', 's'),
        member('2', 'Jock Night', 's'),
        member('3', 'Gala', null),
      ],
      candidates: state.candidates,
    },
  }),
  useVenueBundleActions: () => ({
    link: { mutate: state.link, isPending: false },
    undo: { mutate: state.undo, isPending: false },
    noVenue: { mutate: state.noVenue, isPending: false },
    handled: 0,
  }),
}));
import { ReviewSyncNotice } from '../ReviewSyncNotice';
import { VenueBundleQueue } from '../VenueBundleQueue';
import { clearCandidate, memberCanLink, memberDate } from '../venueBundle';

const candidate = (patch: Partial<VenueBundleCandidate> = {}): VenueBundleCandidate => ({
  id: 'v1',
  name: 'Eagle NYC',
  address: '554 W 28th St',
  website: null,
  category: 'bar',
  name_exact: true,
  address_match: true,
  website_match: false,
  earlier_links: 43,
  possible_duplicates: [],
  ...patch,
});

beforeEach(() => {
  state.candidates = [candidate()];
  state.unconfirmed = false;
  state.link.mockReset();
  state.undo.mockReset();
  state.noVenue.mockReset();
});

describe('clearCandidate', () => {
  it('needs a website or address match plus a second signal', () => {
    expect(clearCandidate([candidate()])).toBe('v1');
    expect(clearCandidate([candidate({ address_match: false })])).toBeNull();
    expect(clearCandidate([candidate({ name_exact: false, earlier_links: 0 })])).toBeNull();
  });
  it('leaves the choice open for duplicates and ties', () => {
    expect(
      clearCandidate([candidate({ possible_duplicates: [{ id: 'v2', name: 'The Eagle' }] })]),
    ).toBeNull();
    expect(clearCandidate([candidate(), candidate({ id: 'v2' })])).toBeNull();
  });
});

describe('VenueBundleQueue', () => {
  it('keeps unconfirmed members visible but excludes them from a mixed series batch', () => {
    state.unconfirmed = true;
    render(<VenueBundleQueue />);
    expect(screen.getByText(/1 occurrence needs status review/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Link 2 events to Eagle NYC' }));
    expect(state.link.mock.calls[0][0].members.map((row: { event_id: string }) => row.event_id)).toEqual(['1', '3']);
  });
  it('shows the evidence and links only the selected events', () => {
    render(<VenueBundleQueue />);
    expect(screen.getByText(/Same street address · Exact name · 43 earlier/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /Gala/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Link 2 events to Eagle NYC' }));
    const args = state.link.mock.calls[0][0];
    expect(args.venueId).toBe('v1');
    expect(args.members.map((row: { event_id: string }) => row.event_id)).toEqual(['1', '2']);
  });

  it('does not offer a decision until a venue is chosen', () => {
    state.candidates = [candidate({ address_match: false, earlier_links: 0 })];
    render(<VenueBundleQueue />);
    expect(screen.getByRole('button', { name: 'Choose a venue' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Eagle NYC' }));
    expect(screen.getByRole('button', { name: 'Link 3 events to Eagle NYC' })).toBeEnabled();
  });

  it('reports refused events and offers undo for the confirmed ones', async () => {
    state.link.mockImplementation((_args, { onSuccess }) =>
      onSuccess({ batchId: 'b', linked: 2, failed: [{ event_id: '3', error: 'Event changed' }] }),
    );
    render(<VenueBundleQueue />);
    fireEvent.click(screen.getByRole('button', { name: /Link 3 events/ }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('1 not saved'));
    expect(screen.getByRole('alert')).toHaveTextContent('1× Event changed');
    fireEvent.click(screen.getByRole('button', { name: 'Undo 2 decisions' }));
    expect(state.undo.mock.calls[0][0]).toEqual({ batchId: 'b', linked: true });
  });

  it('saves the selected events without a venue and undoes that decision', async () => {
    state.noVenue.mockImplementation((_args, { onSuccess }) =>
      onSuccess({ batchId: 'n', saved: 2, failed: [] }),
    );
    render(<VenueBundleQueue />);
    fireEvent.click(screen.getByRole('checkbox', { name: /Gala/ }));
    fireEvent.click(screen.getByLabelText('It takes place in several venues'));
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 without venue', hidden: true }));
    const args = state.noVenue.mock.calls[0][0];
    expect(args.kind).toBe('several');
    expect(args.members).toHaveLength(2);
    expect(state.link).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText(/2 events saved without a venue/)).toBeVisible());
    fireEvent.click(screen.getByRole('button', { name: 'Undo 2 decisions' }));
    expect(state.undo.mock.calls[0][0]).toEqual({ batchId: 'n', linked: false });
  });
});

describe('ReviewSyncNotice', () => {
  const show = (sync: Record<string, unknown>) => {
    state.sync = { pending_cases: 0, last_run_at: null, last_complete_at: null, ...sync };
    render(
      <MemoryRouter>
        <ReviewSyncNotice />
      </MemoryRouter>,
    );
  };
  it('warns when the sync paused itself', () => {
    show({ state: 'paused', auto_paused: true });
    expect(screen.getByRole('alert')).toHaveTextContent('stopped after repeated failures');
  });
  it('says how many cases are missing while catching up', () => {
    show({ state: 'catching_up', pending_cases: 3200 });
    expect(screen.getByRole('status')).toHaveTextContent(/3.?200 changed cases are not shown yet/);
  });
  it('stays quiet when the list is current', () => {
    show({ state: 'current', last_complete_at: '2026-12-26T17:12:00Z' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText(/List synced/)).toBeInTheDocument();
  });
});


describe('venue member dates and eligibility', () => {
  it('keeps calendar-only dates in UTC without inventing a venue-local time', () => {
    expect(memberDate({ start_date: '2027-02-12T00:00:00Z', end_date: '2027-02-13T00:00:00Z', timezone: 'America/Vancouver' }))
      .toBe(new Date('2027-02-12T00:00:00Z').toLocaleDateString([], { dateStyle: 'medium', timeZone: 'UTC' }));
    expect(memberDate({ start_date: '2027-02-12T00:00:00Z', end_date: null, start_date_precision: 'minute', timezone: 'America/Vancouver' }))
      .toBe(new Date('2027-02-12T00:00:00Z').toLocaleString([], { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Vancouver' }));
  });
  it('requires an active occurrence before including it in a venue batch', () => {
    expect(memberCanLink({event_status:'active'})).toBe(true);
    expect(memberCanLink({event_status:'unconfirmed'})).toBe(false);
    expect(memberCanLink({event_status:'postponed'})).toBe(false);
    expect(memberCanLink({})).toBe(false);
  });
});
