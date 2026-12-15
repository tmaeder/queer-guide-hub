import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VenueMatchPanel } from '../VenueMatchPanel';
import type { ReviewItem } from '@/hooks/useAdminReview';
const state = vi.hoisted(() => ({ query: {} as Record<string, unknown>, save: vi.fn() }));
vi.mock('@/hooks/useVenueMatchReview', () => ({ useVenueMatchReview: () => state.query }));
vi.mock('@/hooks/useReviewContext', () => ({
  useReviewContext: () => ({
    data: {
      record: {
        updated_at: 'stamp',
        address: 'Old address',
        city_id: 'city',
        country_id: 'country',
      },
    },
  }),
  useSaveReviewFields: () => ({ mutateAsync: state.save, isPending: false }),
}));
vi.mock('@/components/admin/triage/GovernanceFieldControls', () => ({
  GovernanceLocationField: ({
    value,
    onChange,
  }: {
    value: Record<string, unknown>;
    onChange: (next: Record<string, unknown>) => void;
  }) => (
    <button
      onClick={() =>
        onChange({
          ...value,
          address: 'New address',
          city: 'Zürich',
          country: 'CH',
          postal_code: '8001',
          timezone: 'Europe/Zurich',
          latitude: 47.37,
          longitude: 8.54,
        })
      }
    >
      Fill location
    </button>
  ),
}));
vi.mock('@/hooks/useDebounce', () => ({ useDebounce: (value: string) => value }));
const item = { entity_id: 'event', entity_table: 'events' } as ReviewItem;
beforeEach(() => {
  state.save.mockReset().mockResolvedValue(undefined);
  state.query = {
    data: {
      event: {
        id: 'event',
        venue_name: 'Source Hall',
        address: '42 Main Street, Zürich',
        city_id: 'city',
        country_id: 'country',
        updated_at: '2026-10-21T10:00:00Z',
        source_url: 'https://example.org/event',
      },
      city: 'Zürich',
      country: 'Switzerland',
      candidates: [
        {
          id: 'venue',
          name: 'Catalogue Hall',
          address: '42 Main Street',
          website: 'https://example.org',
          name_exact: false,
          distance_m: 1200,
        },
      ],
    },
    refetch: vi.fn(),
  };
});
describe('venue comparison', () => {
  it('repairs event location inline and reloads matches after saving', async () => {
    const reload = vi.fn(),
      editing = vi.fn();
    render(
      <VenueMatchPanel
        item={item}
        busy={false}
        decisionPending={false}
        selection={null}
        onSelect={vi.fn()}
        onConfirm={vi.fn()}
        onReload={reload}
        onEditingChange={editing}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Correct event location' }));
    expect(editing).toHaveBeenCalledWith(true);
    expect(screen.getByRole('button', { name: 'Link Catalogue Hall' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Fill location' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save location' }));
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(state.save).toHaveBeenCalledWith(
      expect.objectContaining({
        address: 'New address',
        postal_code: '8001',
        timezone: 'Europe/Zurich',
        latitude: 47.37,
        longitude: 8.54,
        city_id: 'city',
        country_id: 'country',
      }),
    );
    await waitFor(() => expect(editing).toHaveBeenLastCalledWith(false));
  });
  it('links an explicit candidate in one click using the current event timestamp', () => {
    const confirm = vi.fn();
    const { rerender } = render(
      <VenueMatchPanel
        item={item}
        busy={false}
        selection={null}
        onSelect={vi.fn()}
        onConfirm={confirm}
      />,
    );
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByLabelText('Search venues in this city')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Link Catalogue Hall' }));
    expect(confirm).toHaveBeenCalledExactlyOnceWith({
      venue_id: 'venue',
      expected_updated_at: '2026-10-21T10:00:00Z',
    });
    state.query = { ...state.query, isFetching: true };
    rerender(
      <VenueMatchPanel
        item={item}
        busy={false}
        selection={null}
        onSelect={vi.fn()}
        onConfirm={confirm}
      />,
    );
    expect(screen.getByRole('button', { name: 'Link Catalogue Hall' })).toBeDisabled();
  });
  it('compares source and catalogue facts and requires an explicit selection', () => {
    const onSelect = vi.fn();
    render(<VenueMatchPanel item={item} busy={false} selection={null} onSelect={onSelect} />);
    expect(screen.getByText('Source Hall')).toBeVisible();
    expect(screen.getByText('42 Main Street, Zürich')).toBeVisible();
    expect(screen.getByText('Zürich, Switzerland')).toBeVisible();
    expect(screen.getByText('42 Main Street')).toBeVisible();
    expect(screen.getByText(/Similar name/)).toHaveTextContent('1,200 m');
    expect(screen.getByRole('link', { name: 'Open event website' })).toHaveAttribute(
      'href',
      'https://example.org/event',
    );
    expect(screen.getByRole('radio')).not.toBeChecked();
    fireEvent.click(screen.getByRole('radio'));
    expect(onSelect).toHaveBeenLastCalledWith({
      venue_id: 'venue',
      expected_updated_at: '2026-10-21T10:00:00Z',
    });
    fireEvent.change(screen.getByLabelText('Search venues in this city'), {
      target: { value: 'other' },
    });
    expect(onSelect).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole('radio')).not.toBeChecked();
  });
  it('shows a conflicting publisher capture alongside the saved location', () => {
    Object.assign(state.query.data as object, {
      publisher_location: {
        venue_name: 'Publisher Hall',
        address: '17 Other Street',
        source_url: 'https://publisher.example/listing',
      },
    });
    render(<VenueMatchPanel item={item} busy={false} selection={null} onSelect={vi.fn()} />);
    expect(screen.getByText(/Source Hall · 42 Main Street/)).not.toBeVisible();
    expect(screen.getByText('Publisher Hall')).toBeVisible();
    expect(screen.getByText('17 Other Street')).toBeVisible();
    expect(screen.getByText('Saved location differs')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open publisher listing' })).toHaveAttribute(
      'href',
      'https://publisher.example/listing',
    );
    expect(screen.getByRole('radio')).not.toBeChecked();
  });
  it('shows a shared street address as evidence without selecting the venue', () => {
    (
      state.query.data as { candidates: { street_address_overlap?: boolean }[] }
    ).candidates[0].street_address_overlap = true;
    render(<VenueMatchPanel item={item} busy={false} selection={null} onSelect={vi.fn()} />);
    expect(screen.getByText(/Different name.*Street address overlaps/)).toBeVisible();
    expect(screen.getByText(/Check whether the event names a room/)).toBeVisible();
    expect(screen.getByRole('radio')).not.toBeChecked();
  });
  it('invalidates a previous selection during background revalidation', () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <VenueMatchPanel item={item} busy={false} selection={null} onSelect={onSelect} />,
    );
    fireEvent.click(screen.getByRole('radio'));
    state.query = { ...state.query, isFetching: true };
    rerender(
      <VenueMatchPanel
        item={item}
        busy={false}
        selection={{ venue_id: 'venue', expected_updated_at: '2026-10-21T10:00:00Z' }}
        onSelect={onSelect}
      />,
    );
    expect(onSelect).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole('radio')).not.toBeChecked();
    expect(screen.getByRole('radio')).toBeDisabled();
  });
  it('makes missing candidates actionable without inventing a match', () => {
    (state.query.data as { candidates: unknown[] }).candidates = [];
    render(<VenueMatchPanel item={item} busy={false} selection={null} onSelect={vi.fn()} />);
    expect(screen.getByText(/No open catalogue venue matches/)).toBeVisible();
    expect(screen.queryByRole('radio')).toBeNull();
  });
  it('clears a selection on reload and surfaces failures', () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <VenueMatchPanel item={item} busy={false} selection={null} onSelect={onSelect} />,
    );
    fireEvent.click(screen.getByRole('radio'));
    fireEvent.click(screen.getByRole('button', { name: 'Reload venue candidates' }));
    expect(onSelect).toHaveBeenLastCalledWith(null);
    expect(state.query.refetch).toHaveBeenCalledOnce();
    state.query = { isError: true };
    rerender(<VenueMatchPanel item={item} busy={false} selection={null} onSelect={onSelect} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Reload before linking');
  });
});
