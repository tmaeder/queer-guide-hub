import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders as render, expectNoNestedInteractive } from '@/test/test-utils';
import { CruiseCard } from '@/components/events/CruiseCard';
import type { CruiseListItem } from '@/lib/cruise';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, def?: unknown, vars?: Record<string, unknown>) => {
      const text = typeof def === 'string' ? def : key;
      return text.replace(/\{\{(\w+)\}\}/g, (_m, k) => String(vars?.[k] ?? ''));
    },
    i18n: { language: 'en' },
  }),
}));

const cruise: CruiseListItem = {
  event_id: 'e1',
  slug: 'test-sailing',
  title: 'Test Sailing',
  start_date: '2024-02-01',
  end_date: '2024-02-08',
  price_min: 1200,
  currency: 'USD',
  ticket_url: null,
  image: null,
  ship_name: 'MS Example',
  cruise_line: null,
  sailing_type: 'full_charter',
  crowd: 'mostly_men',
  nights: 7,
  region: 'caribbean',
  booking_status: 'on_sale',
  status_checked_at: null,
  organization: null,
  departure_city: 'Miami',
  return_city: 'Miami',
  route: ['Miami', 'Nassau'],
  high_risk_ports: 0,
};

describe('CruiseCard', () => {
  it('shows price and booking status for an upcoming sailing', () => {
    render(<CruiseCard cruise={cruise} />);
    expect(screen.getByText(/From/)).toBeInTheDocument();
    expect(screen.queryByText('Sailed')).not.toBeInTheDocument();
  });

  it('shows "Sailed" instead of price and booking status in the archive', () => {
    render(<CruiseCard cruise={cruise} past />);
    expect(screen.getByText('Sailed')).toBeInTheDocument();
    expect(screen.queryByText(/From/)).not.toBeInTheDocument();
    expect(screen.queryByText('events.cruise.status.on_sale')).not.toBeInTheDocument();
  });

  it('keeps the card link an overlay sibling', () => {
    const { container } = render(<CruiseCard cruise={cruise} past />);
    expectNoNestedInteractive(container);
  });

  it("lists the same trip's other departures as links, collapsing past six", () => {
    const more_dates = Array.from({ length: 8 }, (_, i) => ({
      slug: `test-sailing-${i}`,
      start_date: `2024-0${i + 2}-01`,
      end_date: null,
      booking_status: 'on_sale' as const,
    }));
    const { container } = render(<CruiseCard cruise={{ ...cruise, more_dates }} />);
    expect(screen.getByText('More dates: 8')).toBeInTheDocument();
    const links = container.querySelectorAll('a[href*="test-sailing-"]');
    expect(links).toHaveLength(6);
    expect(screen.getByText('+2 more')).toBeInTheDocument();
    expectNoNestedInteractive(container);
  });

  it('shows no date list for a trip with one departure or an ungrouped backend', () => {
    render(<CruiseCard cruise={{ ...cruise, more_dates: [] }} />);
    expect(screen.queryByText(/More dates/)).not.toBeInTheDocument();
  });
});
