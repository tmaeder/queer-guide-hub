import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders as render } from '@/test/test-utils';
import { CruiseOtherDepartures } from '@/components/events/CruiseOtherDepartures';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, def?: unknown) => (typeof def === 'string' ? def : key),
    i18n: { language: 'en' },
  }),
}));

describe('CruiseOtherDepartures', () => {
  it('links each other departure and shows its booking status', () => {
    const { container } = render(
      <CruiseOtherDepartures
        departures={[
          {
            slug: 'trip-jun-18',
            start_date: '2027-06-18',
            end_date: '2027-06-25',
            booking_status: 'on_sale',
          },
          {
            slug: 'trip-jul-02',
            start_date: '2027-07-02',
            end_date: null,
            booking_status: 'sold_out',
          },
        ]}
      />,
    );
    const links = container.querySelectorAll('a');
    expect(links).toHaveLength(2);
    expect(links[0].getAttribute('href')).toContain('/events/trip-jun-18');
    expect(screen.getByText('events.cruise.status.sold_out')).toBeInTheDocument();
  });

  it('renders nothing for a sailing with no other departures', () => {
    const { container } = render(<CruiseOtherDepartures departures={[]} />);
    expect(container.querySelector('ul')).toBeNull();
  });
});
