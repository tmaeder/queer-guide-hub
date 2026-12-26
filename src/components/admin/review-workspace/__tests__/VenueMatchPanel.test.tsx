import { fireEvent, render, screen } from '@testing-library/react';
import { useState, type ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VenueMatchPanel } from '../VenueMatchPanel';
import type { ReviewItem } from '@/hooks/useAdminReview';
import type { VenueMatchContext } from '@/hooks/useVenueMatchReview';
const state = vi.hoisted(() => ({ query: {} as Record<string, unknown>, preview: vi.fn() }));
vi.mock('@/hooks/useVenueMatchReview', () => ({
  useVenueMatchReview: (...args: unknown[]) => {
    state.preview(...args);
    return state.query;
  },
}));
vi.mock('@/hooks/useDebounce', () => ({ useDebounce: (value: unknown) => value }));
vi.mock('@/components/admin/triage/GovernanceFieldControls', () => ({
  GovernanceLocationField: ({
    value,
    onChange,
    onResolvingChange,
  }: {
    value: Record<string, unknown>;
    onChange: (next: Record<string, unknown>) => void;
    onResolvingChange: (resolving: boolean) => void;
  }) => (
    <>
      <button
        onClick={() =>
          onChange({
            ...value,
            address: 'New address',
            city: 'Zürich',
            country: 'CH',
            city_id: 'city',
            country_id: 'country',
            postal_code: '8001',
            timezone: 'Europe/Zurich',
            latitude: 47.37,
            longitude: 8.54,
          })
        }
      >
        Fill location
      </button>
      <button onClick={() => onResolvingChange(true)}>Start location lookup</button>
      <button onClick={() => onResolvingChange(false)}>Finish location lookup</button>
    </>
  ),
}));
const item = { entity_id: 'event', entity_table: 'events' } as ReviewItem;
const data = () => state.query.data as VenueMatchContext;
function show(over: Partial<ComponentProps<typeof VenueMatchPanel>> = {}) {
  const confirm = vi.fn();
  const props = {
    item,
    busy: false,
    decisionPending: false,
    selection: null,
    onSelect: vi.fn(),
    onConfirm: confirm,
    ...over,
  };
  return { ...render(<VenueMatchPanel {...props} />), confirm, props };
}
function add(kind: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Add missing location' }));
  fireEvent.change(screen.getByLabelText('Location type'), { target: { value: kind } });
}
beforeEach(() => {
  vi.clearAllMocks();
  state.query = {
    data: {
      event: {
        id: 'event',
        venue_name: 'Source Hall',
        venue_id: null,
        address: '42 Main Street, Zürich',
        city_id: 'city',
        country_id: 'country',
        latitude: 47.37,
        longitude: 8.54,
        updated_at: '2026-10-21T10:00:00Z',
        source_url: 'https://example.org/event',
      },
      city: 'Zürich',
      country: 'Switzerland',
      candidates: [
        {
          id: 'venue',
          kind: 'venue',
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
describe('event location matching', () => {
  it('keeps invalid existing location data repairable inside the queue', () => {
    data().location_error = 'Choose a valid map point';
    data().candidates = [];
    const view = show();
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a valid map point');
    expect(screen.getByRole('button', { name: 'Fill location' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Fill location' }));
    expect(state.preview).toHaveBeenLastCalledWith(
      'event',
      '',
      expect.objectContaining({ latitude: 47.37, longitude: 8.54 }),
    );
    data().location_error = null;
    view.rerender(<VenueMatchPanel {...view.props} />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(view.confirm).not.toHaveBeenCalled();
  });
  it('searches the entered name without discarding location corrections or creating a record', () => {
    const view = show();
    add('landmark');
    fireEvent.change(screen.getByLabelText('Place name'), { target: { value: 'Existing Park' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search this name instead' }));
    expect(state.preview).toHaveBeenLastCalledWith('event', 'Existing Park', {});
    expect(view.confirm).not.toHaveBeenCalled();
  });
  it('approves a venue in one click with the current event version', () => {
    const { confirm } = show();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByLabelText('Search venues and landmarks in this city')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByLabelText(/note/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Link Catalogue Hall' }));
    expect(confirm).toHaveBeenCalledExactlyOnceWith({
      venue_id: 'venue',
      expected_updated_at: data().event.updated_at,
      event_location: { kind: 'venue', location_id: 'venue', fields: {} },
    });
  });
  it('searches unsaved corrections and saves them with the selected location', () => {
    const confirm = vi.fn();
    function Queue() {
      const [editing, setEditing] = useState(false);
      return (
        <VenueMatchPanel
          item={item}
          busy={editing}
          decisionPending={false}
          selection={null}
          onSelect={vi.fn()}
          onConfirm={confirm}
          onEditingChange={setEditing}
        />
      );
    }
    render(<Queue />);
    fireEvent.click(screen.getByRole('button', { name: 'Correct event location' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fill location' }));
    expect(screen.queryByRole('button', { name: 'Save location' })).toBeNull();
    expect(state.preview).toHaveBeenLastCalledWith(
      'event',
      '',
      expect.objectContaining({ address: 'New address', postal_code: '8001' }),
    );
    const approve = screen.getByRole('button', { name: 'Link Catalogue Hall' });
    expect(approve).toBeEnabled();
    expect(approve).toHaveTextContent('Save & approve');
    fireEvent.click(approve);
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        expected_updated_at: data().event.updated_at,
        event_location: expect.objectContaining({
          fields: expect.objectContaining({
            address: 'New address',
            timezone: 'Europe/Zurich',
            latitude: 47.37,
            longitude: 8.54,
          }),
        }),
      }),
    );
  });
  it('matches a landmark without pretending it is a venue', () => {
    data().candidates[0] = {
      ...data().candidates[0],
      id: 'park',
      kind: 'landmark',
      name: 'City Park',
    };
    const { confirm } = show();
    expect(screen.getByText('Landmark')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Link City Park' }));
    expect(confirm).toHaveBeenCalledWith({
      expected_updated_at: data().event.updated_at,
      event_location: { kind: 'landmark', location_id: 'park', fields: {} },
    });
  });
  it.each(['venue', 'landmark'])('creates a missing %s and approves through one action', (kind) => {
    const { confirm } = show();
    add(kind);
    expect(screen.getByLabelText('Place name')).toHaveValue('Source Hall');
    fireEvent.change(screen.getByLabelText('Place name'), { target: { value: 'Missing place' } });
    if (kind === 'landmark')
      fireEvent.change(screen.getByLabelText('Landmark kind'), { target: { value: 'park' } });
    expect(screen.queryByRole('button', { name: /^Save$/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create ' + kind + ' & approve' }));
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        event_location: {
          kind,
          fields: {},
          new_location: {
            name: 'Missing place',
            website: '',
            ...(kind === 'venue' ? { category: 'event-venue' } : { landmark_kind: 'park' }),
          },
        },
      }),
    );
  });
  it('uses an outdoor meeting point without creating a catalogue record', () => {
    data().event.latitude = null;
    data().event.longitude = null;
    const { confirm } = show();
    add('outdoor');
    const approve = screen.getByRole('button', { name: 'Use meeting point & approve' });
    expect(approve).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Meeting point name'), {
      target: { value: 'North gate assembly point' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Fill location' }));
    expect(approve).toBeEnabled();
    fireEvent.click(approve);
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        event_location: {
          kind: 'outdoor',
          fields: expect.objectContaining({
            venue_name: 'North gate assembly point',
            latitude: 47.37,
            longitude: 8.54,
          }),
        },
      }),
    );
    expect(screen.queryByLabelText('Place website (optional)')).toBeNull();
  });
  it('blocks submission while automatic location lookup is running', () => {
    show();
    add('landmark');
    fireEvent.click(screen.getByText('Address and map'));
    fireEvent.click(screen.getByRole('button', { name: 'Start location lookup' }));
    expect(screen.getByRole('button', { name: 'Create landmark & approve' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Finish location lookup' }));
    expect(screen.getByRole('button', { name: 'Create landmark & approve' })).toBeEnabled();
  });
  it('keeps a stale draft and requires discarding it before another approval', () => {
    const view = show();
    add('landmark');
    fireEvent.change(screen.getByLabelText('Place name'), { target: { value: 'Unsaved park' } });
    data().event.updated_at = '2026-10-22T10:00:00Z';
    view.rerender(<VenueMatchPanel {...view.props} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Event changed');
    expect(screen.getByLabelText('Place name')).toHaveValue('Unsaved park');
    expect(screen.getByRole('button', { name: 'Create landmark & approve' })).toBeDisabled();
    expect(view.confirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.getByRole('button', { name: 'Link Catalogue Hall' })).toBeEnabled();
  });
  it('compares publisher and catalogue facts and makes no automatic selection', () => {
    data().publisher_location = {
      venue_name: 'Publisher Hall',
      address: '17 Other Street',
      source_url: 'https://publisher.example/listing',
    };
    show({ onConfirm: undefined });
    expect(screen.getByText('Publisher Hall')).toBeVisible();
    expect(screen.getByText('17 Other Street')).toBeVisible();
    expect(screen.getByText('Saved location differs')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open publisher listing' })).toHaveAttribute(
      'href',
      'https://publisher.example/listing',
    );
    expect(screen.getByRole('radio')).not.toBeChecked();
  });
  it('clears the current selection on search and revalidation', () => {
    const view = show({ onConfirm: undefined });
    fireEvent.click(screen.getByRole('radio'));
    expect(view.props.onSelect).toHaveBeenLastCalledWith(
      expect.objectContaining({ venue_id: 'venue' }),
    );
    fireEvent.change(screen.getByLabelText('Search venues and landmarks in this city'), {
      target: { value: 'park' },
    });
    expect(view.props.onSelect).toHaveBeenLastCalledWith(null);
    state.query.isFetching = true;
    view.rerender(
      <VenueMatchPanel
        {...view.props}
        selection={{ venue_id: 'venue', expected_updated_at: data().event.updated_at }}
      />,
    );
    expect(screen.getByRole('radio')).toBeDisabled();
    expect(view.props.onSelect).toHaveBeenLastCalledWith(null);
  });
  it('offers creation or an outdoor point when catalogue search has no match', () => {
    data().candidates = [];
    show();
    expect(screen.getByText(/No matching venue or landmark/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Add missing location' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /^Link / })).toBeNull();
  });
  it('blocks cached candidates on load failure and allows reloading', () => {
    state.query.isError = true;
    const view = show();
    expect(screen.getByRole('alert')).toHaveTextContent('Reload before matching');
    expect(screen.getByRole('button', { name: 'Link Catalogue Hall' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add missing location' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reload location candidates' }));
    expect(view.props.onSelect).toHaveBeenLastCalledWith(null);
    expect(state.query.refetch).toHaveBeenCalledOnce();
  });
  it('accepts that there is no fixed venue, with the version that was read', () => {
    const onOutcome = vi.fn();
    show({ onOutcome });
    fireEvent.click(screen.getByLabelText('The location changes from date to date'));
    fireEvent.click(screen.getByRole('button', { name: 'Save without venue', hidden: true }));
    expect(onOutcome).toHaveBeenCalledWith({
      outcome: 'no_fixed_venue',
      kind: 'changes',
      targets: [{ id: expect.any(String), updated_at: data().event.updated_at }],
    });
  });
  it('blocks all decision buttons while an approval is pending', () => {
    const view = show();
    add('venue');
    view.rerender(<VenueMatchPanel {...view.props} decisionPending />);
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(screen.getByLabelText('Place name')).toBeDisabled();
    expect(view.confirm).not.toHaveBeenCalled();
  });
});
