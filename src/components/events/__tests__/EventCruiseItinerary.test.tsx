import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithProviders, expectNoNestedInteractive } from '@/test/test-utils';
import { EventCruiseItinerary } from '@/components/events/EventCruiseItinerary';
import type { CruiseSailing } from '@/lib/cruise';

const mapProps = vi.hoisted(() => ({ last: null as null | Record<string, unknown> }));
vi.mock('@/components/map/EntityMap', () => ({
  EntityMap: (props: Record<string, unknown>) => {
    mapProps.last = props;
    return <div data-testid="route-map" />;
  },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, def?: unknown, vars?: Record<string, unknown>) => {
      const text = typeof def === 'string' ? def : key;
      return text.replace(/\{\{(\w+)\}\}/g, (_m, k) => String(vars?.[k] ?? ''));
    },
    i18n: { language: 'en' },
  }),
}));

const risk = (criminalized: boolean, death: 'confirmed' | 'possible' | 'none' = 'none') => ({
  high_risk: criminalized || death !== 'none',
  criminalized,
  death_penalty: death,
});

const sailing: CruiseSailing = {
  event_id: 'e1',
  ship_name: 'Celebrity Beyond',
  cruise_line: 'Celebrity Cruises',
  sailing_type: 'full_charter',
  crowd: 'mixed',
  nights: 7,
  region: 'caribbean',
  booking_status: 'limited',
  status_checked_at: '2027-01-20T00:00:00Z',
  price_includes: ['taxes'],
  organization: { id: 'o1', name: 'VACAYA', slug: 'vacaya' },
  return_city: null,
  ports: [
    {
      seq: 1,
      day_number: 1,
      port_date: '2027-02-14',
      is_sea_day: false,
      arrive_time: null,
      depart_time: '16:00:00',
      is_overnight: false,
      status: 'scheduled',
      note: null,
      city: {
        id: 'c1',
        name: 'Fort Lauderdale',
        slug: 'fort-lauderdale',
        latitude: null,
        longitude: null,
      },
      country: { id: 'US', name: 'United States', code: 'US', slug: 'united-states' },
      risk: risk(false),
    },
    {
      seq: 2,
      day_number: 2,
      port_date: null,
      is_sea_day: true,
      arrive_time: null,
      depart_time: null,
      is_overnight: false,
      status: 'scheduled',
      note: null,
      city: null,
      country: null,
      risk: null,
    },
    {
      seq: 3,
      day_number: 3,
      port_date: null,
      is_sea_day: false,
      arrive_time: '08:00:00',
      depart_time: '17:00:00',
      is_overnight: false,
      status: 'scheduled',
      note: null,
      city: { id: 'c2', name: 'Ocho Rios', slug: 'ocho-rios', latitude: null, longitude: null },
      country: { id: 'JM', name: 'Jamaica', code: 'JM', slug: 'jamaica' },
      risk: risk(true),
    },
    {
      seq: 4,
      day_number: 4,
      port_date: null,
      is_sea_day: false,
      arrive_time: '08:00:00',
      depart_time: '18:00:00',
      is_overnight: false,
      status: 'cancelled',
      note: 'Entry refused',
      city: { id: 'c3', name: 'Alexandria', slug: 'alexandria', latitude: null, longitude: null },
      country: { id: 'EG', name: 'Egypt', code: 'EG', slug: 'egypt' },
      risk: risk(true),
    },
  ],
};

describe('EventCruiseItinerary', () => {
  it('shows the sailing facts', () => {
    renderWithProviders(
      <EventCruiseItinerary sailing={sailing} now={new Date('2027-01-25T00:00:00Z')} />,
    );
    expect(screen.getByText('Celebrity Beyond')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'VACAYA' }).getAttribute('href')).toContain(
      '/organizations/vacaya',
    );
    expect(screen.getByText('7')).toBeTruthy();
    expect(screen.getByText(/as of/)).toBeTruthy();
  });

  it('leaves out the booking status once the sailing is over or cancelled', () => {
    renderWithProviders(
      <EventCruiseItinerary
        sailing={sailing}
        bookingOpen={false}
        now={new Date('2027-01-25T00:00:00Z')}
      />,
    );
    expect(screen.getByText('Celebrity Beyond')).toBeTruthy();
    expect(screen.queryByText('Booking')).toBeNull();
    expect(screen.queryByText(/as of/)).toBeNull();
  });

  it('lists every day, sea days included, and labels a cancelled call in text', () => {
    renderWithProviders(<EventCruiseItinerary sailing={sailing} />);
    const items = within(screen.getByRole('list', { name: 'Itinerary' })).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(items[1].textContent).toContain('At sea');
    expect(items[3].textContent).toContain('Cancelled');
    expect(items[3].textContent).toContain('Entry refused');
    expect(items[0].textContent).toContain('Departs 16:00');
  });

  it('warns about the criminalizing port and ignores the cancelled one', () => {
    renderWithProviders(<EventCruiseItinerary sailing={sailing} />);
    const box = screen.getByTestId('cruise-port-safety');
    expect(box.textContent).toContain('Same-sex relations are criminalized in Jamaica.');
    expect(box.textContent).not.toContain('Egypt');
    expect(
      within(box).getByRole('link', { name: 'Laws in Jamaica' }).getAttribute('href'),
    ).toContain('/country/jamaica');
  });

  it('shows no warning when every port is safe', () => {
    renderWithProviders(
      <EventCruiseItinerary
        sailing={{ ...sailing, ports: [sailing.ports[0], sailing.ports[1]] }}
      />,
    );
    expect(screen.queryByTestId('cruise-port-safety')).toBeNull();
  });

  it('nests no interactive elements', () => {
    const { container } = renderWithProviders(<EventCruiseItinerary sailing={sailing} />);
    expectNoNestedInteractive(container);
  });

  it('draws the route through called ports with coordinates, skipping cancelled calls', () => {
    const at = (i: number, lat: number, lng: number) => ({
      ...sailing.ports[i],
      city: { ...sailing.ports[i].city!, latitude: lat, longitude: lng },
    });
    renderWithProviders(
      <EventCruiseItinerary
        sailing={{
          ...sailing,
          ports: [at(0, 26.1, -80.1), sailing.ports[1], at(2, 18.4, -77.1), at(3, 31.2, 29.9)],
        }}
      />,
    );
    expect(screen.getByTestId('route-map')).toBeTruthy();
    expect(mapProps.last?.line).toEqual([
      [-80.1, 26.1],
      [-77.1, 18.4],
    ]);
    expect((mapProps.last?.markers as Array<{ name: string }>).map((m) => m.name)).toEqual([
      'Fort Lauderdale',
      'Ocho Rios',
    ]);
  });

  it('draws no map without coordinates', () => {
    mapProps.last = null;
    renderWithProviders(<EventCruiseItinerary sailing={sailing} />);
    expect(screen.queryByTestId('route-map')).toBeNull();
  });
});
