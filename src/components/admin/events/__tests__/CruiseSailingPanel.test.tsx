// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/test-utils';
import { CruiseSailingPanel } from '@/components/admin/events/CruiseSailingPanel';
import { EMPTY_SAILING, type CruiseAdminData } from '@/hooks/useCruiseAdmin';

const m = vi.hoisted(() => ({
  data: null as CruiseAdminData | null,
  save: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('@/hooks/useCruiseAdmin', async (orig) => {
  const real = await orig<typeof import('@/hooks/useCruiseAdmin')>();
  return {
    ...real,
    useCruiseAdmin: () => ({ data: m.data, isLoading: false, error: null, dataUpdatedAt: 1 }),
    useSaveCruise: () => ({ mutate: m.save, isPending: false }),
    useDeleteCruise: () => ({ mutate: vi.fn(), isPending: false }),
    useOrganizationSearch: () => ({ data: [] }),
  };
});
vi.mock('@/hooks/use-toast', () => ({ toast: (...a: unknown[]) => m.toast(...a) }));
vi.mock('@/components/trips/create/CityCountryAutocomplete', () => ({
  CityCountryAutocomplete: ({ id, value }: { id: string; value: { cityName: string } | null }) => (
    <input data-testid={id} readOnly value={value?.cityName ?? ''} />
  ),
}));

const port = {
  key: 'a',
  day_number: '1',
  port_date: '',
  is_sea_day: false,
  city_id: 'c1',
  city_name: 'Fort Lauderdale',
  country_name: 'United States',
  arrive_time: '',
  depart_time: '16:00',
  is_overnight: false,
  status: 'scheduled' as const,
  note: '',
};

beforeEach(() => {
  m.save.mockReset();
  m.toast.mockReset();
});

describe('CruiseSailingPanel', () => {
  it('explains itself on an event that is not a cruise', () => {
    m.data = { eventType: 'party', exists: false, sailing: EMPTY_SAILING, ports: [] };
    renderWithProviders(<CruiseSailingPanel eventId="e1" />);
    expect(screen.getByText(/apply to events of type Cruise/)).toBeTruthy();
    expect(screen.queryByTestId('cruise-sailing-panel')).toBeNull();
  });

  it('refuses to save without type, crowd and region', () => {
    m.data = { eventType: 'cruise', exists: false, sailing: EMPTY_SAILING, ports: [] };
    renderWithProviders(<CruiseSailingPanel eventId="e1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Save cruise details' }));
    expect(screen.getByRole('alert').textContent).toContain('Choose a sailing type.');
    expect(m.save).not.toHaveBeenCalled();
  });

  it('loads the itinerary, adds a sea day and saves in order', () => {
    m.data = {
      eventType: 'cruise',
      exists: true,
      sailing: {
        ...EMPTY_SAILING,
        sailing_type: 'full_charter',
        crowd: 'mixed',
        region: 'caribbean',
      },
      ports: [port],
    };
    renderWithProviders(<CruiseSailingPanel eventId="e1" />);
    expect(screen.getAllByTestId('cruise-port-row')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /Add sea day/ }));
    const rows = screen.getAllByTestId('cruise-port-row');
    expect(rows).toHaveLength(2);
    expect((within(rows[1]).getByLabelText('Day') as HTMLInputElement).value).toBe('2');
    fireEvent.click(screen.getByRole('button', { name: 'Save cruise details' }));
    expect(m.save).toHaveBeenCalledTimes(1);
    const draft = m.save.mock.calls[0][0];
    expect(draft.ports.map((p: { is_sea_day: boolean }) => p.is_sea_day)).toEqual([false, true]);
    expect(screen.getByRole('button', { name: 'Remove cruise details' })).toBeTruthy();
  });

  it('reorders rows', () => {
    m.data = {
      eventType: 'cruise',
      exists: true,
      sailing: {
        ...EMPTY_SAILING,
        sailing_type: 'full_charter',
        crowd: 'mixed',
        region: 'caribbean',
      },
      ports: [port, { ...port, key: 'b', city_id: 'c2', city_name: 'Cozumel', day_number: '3' }],
    };
    renderWithProviders(<CruiseSailingPanel eventId="e1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Move row 2 up' }));
    const cities = screen.getAllByTestId(/^city-/).map((el) => (el as HTMLInputElement).value);
    expect(cities).toEqual(['Cozumel', 'Fort Lauderdale']);
  });

  it('flags a booking status older than 30 days', () => {
    m.data = {
      eventType: 'cruise',
      exists: true,
      sailing: {
        ...EMPTY_SAILING,
        sailing_type: 'full_charter',
        crowd: 'mixed',
        region: 'caribbean',
        status_checked_at: '2026-10-01',
      },
      ports: [],
    };
    renderWithProviders(<CruiseSailingPanel eventId="e1" now={new Date('2026-12-10T00:00:00Z')} />);
    expect(screen.getByText(/Older than 30 days/)).toBeTruthy();
  });
});
