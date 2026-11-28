/** @vitest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  activeTrip: { id: 'trip-1', title: 'Berlin weekend' } as Record<string, unknown> | null,
  tripIds: [] as string[],
  capture: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    // Both i18next call shapes: t(key, fallback, values) and t(key, { defaultValue, ...values }).
    t: (
      _key: string,
      fallback: string | Record<string, string>,
      values?: Record<string, string>,
    ) => {
      const opts = typeof fallback === 'string' ? (values ?? {}) : fallback;
      const text = typeof fallback === 'string' ? fallback : (fallback.defaultValue ?? '');
      return text.replace(/\{\{(\w+)\}\}/g, (_m: string, k: string) => opts[k] ?? '');
    },
    i18n: { language: 'en-GB' },
  }),
}));
vi.mock('@/hooks/useActiveTrip', () => ({
  useActiveTrip: () => ({ activeTrip: mocks.activeTrip }),
}));
vi.mock('@/hooks/useEntityTripStatus', () => ({
  useEntityTripStatus: () => ({ data: { tripIds: mocks.tripIds }, isLoading: false }),
}));
vi.mock('@/hooks/useTripCapture', () => ({
  useTripCapture: () => ({
    capture: mocks.capture,
    dialogIntent: null,
    closeDialog: vi.fn(),
    isPending: false,
  }),
}));

import { TripAction } from '../TripAction';

const intent = {
  kind: 'add_entity' as const,
  entity: { type: 'venue' as const, id: 'venue-1', name: 'SchwuZ' },
};

describe('TripAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.activeTrip = { id: 'trip-1', title: 'Berlin weekend' };
    mocks.tripIds = [];
  });

  it('names the active trip and captures the direct action', () => {
    render(<TripAction intent={intent} source="venue-detail" />);

    const action = screen.getByRole('button', { name: 'Add to Berlin weekend' });
    fireEvent.click(action);
    expect(mocks.capture).toHaveBeenCalledWith(intent, {
      source: 'venue-detail',
      alreadyInActiveTrip: false,
    });
  });

  it('shows the duplicate state and sends it through the dock path', () => {
    mocks.tripIds = ['trip-1'];
    render(<TripAction intent={intent} source="venue-detail" />);

    const action = screen.getByRole('button', { name: 'In Berlin weekend' });
    fireEvent.click(action);
    expect(mocks.capture).toHaveBeenCalledWith(intent, {
      source: 'venue-detail',
      alreadyInActiveTrip: true,
    });
  });

  it('falls back to trip selection language when there is no active trip', () => {
    mocks.activeTrip = null;
    render(<TripAction intent={intent} source="saved-item" />);
    expect(screen.getByRole('button', { name: 'Add to a trip' })).toBeInTheDocument();
  });

  it('explains a trip in another place and time and opens the chooser instead', () => {
    mocks.activeTrip = {
      id: 'trip-1',
      title: 'Sydney 2027',
      start_date: '2027-03-01',
      end_date: '2027-03-10',
      primary_country_id: 'au',
      primary_city_name: 'Sydney',
    };
    const farIntent = {
      kind: 'add_entity' as const,
      entity: {
        type: 'event' as const,
        id: 'event-1',
        name: 'Party',
        country_id: 'us',
        start_date: '2031-01-15T20:00:00Z',
        place_label: 'Fort Lauderdale',
      },
    };
    render(<TripAction intent={farIntent} source="event-detail" />);

    const action = screen.getByRole('button', { name: 'Add to a trip' });
    expect(action).toHaveAccessibleDescription(
      'Your trip “Sydney 2027” is Mar 2027 in Sydney — this is Jan 2031 in Fort Lauderdale.',
    );
    fireEvent.click(action);
    expect(mocks.capture).toHaveBeenCalledWith(farIntent, {
      source: 'event-detail',
      alreadyInActiveTrip: false,
      chooseTrip: true,
    });
  });
});
