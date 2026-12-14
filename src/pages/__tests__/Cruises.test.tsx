import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders, expectNoNestedInteractive } from '@/test/test-utils';
import Cruises from '@/pages/Cruises';
import type { CruiseListItem } from '@/lib/cruise';

const hook = vi.hoisted(() => ({ useCruiseList: vi.fn() }));
vi.mock('@/hooks/useCruises', () => hook);
vi.mock('@/hooks/useMeta', () => ({ useMeta: () => {} }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, def?: unknown, vars?: Record<string, unknown>) => {
      const text = typeof def === 'string' ? def : key;
      return text.replace(/\{\{(\w+)\}\}/g, (_m, k) => String(vars?.[k] ?? ''));
    },
    i18n: { language: 'en' },
  }),
}));

const item: CruiseListItem = {
  event_id: 'e1',
  slug: 'vacaya-2027',
  title: 'VACAYA Caribbean 2027',
  start_date: '2027-02-14T00:00:00Z',
  end_date: '2027-02-21T00:00:00Z',
  price_min: 1499,
  currency: 'USD',
  ticket_url: null,
  image: null,
  ship_name: 'Celebrity Beyond',
  cruise_line: null,
  sailing_type: 'full_charter',
  crowd: 'mixed',
  nights: 7,
  region: 'caribbean',
  booking_status: 'sold_out',
  status_checked_at: null,
  organization: { id: 'o', name: 'VACAYA', slug: 'vacaya' },
  departure_city: 'Fort Lauderdale',
  return_city: null,
  route: ['Fort Lauderdale', 'Ocho Rios', 'Fort Lauderdale'],
  high_risk_ports: 1,
};

describe('Cruises page', () => {
  beforeEach(() => hook.useCruiseList.mockReset());

  it('lists sailings with route, risk count and status', () => {
    hook.useCruiseList.mockReturnValue({
      data: { total: 1, items: [item] },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    const { container } = renderWithProviders(<Cruises />, { route: '/events/cruises' });
    expect(screen.getByRole('heading', { level: 1, name: 'Queer cruises' })).toBeTruthy();
    expect(screen.getByText('Fort Lauderdale → Ocho Rios → Fort Lauderdale')).toBeTruthy();
    expect(screen.getByText('Ports with legal risk: 1')).toBeTruthy();
    expect(screen.getByText('events.cruise.status.sold_out')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'VACAYA Caribbean 2027' }).getAttribute('href'),
    ).toContain('/events/vacaya-2027');
    expectNoNestedInteractive(container);
  });

  it('reads filters from the URL', () => {
    hook.useCruiseList.mockReturnValue({
      data: { total: 0, items: [] },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    renderWithProviders(<Cruises />, { route: '/events/cruises?crowd=women&available=1' });
    expect(hook.useCruiseList.mock.calls[0][0]).toMatchObject({
      crowd: 'women',
      hideSoldOut: true,
    });
    expect(screen.getByText('No sailing matches these filters.')).toBeTruthy();
  });

  it('offers the next page while trips are left and keeps the loaded ones', () => {
    const fetchNextPage = vi.fn();
    hook.useCruiseList.mockReturnValue({
      data: { total: 30, items: [item] },
      isLoading: false,
      isError: true,
      isFetchNextPageError: true,
      refetch: vi.fn(),
      hasNextPage: true,
      fetchNextPage,
      isFetchingNextPage: false,
    });
    renderWithProviders(<Cruises />, { route: '/events/cruises' });
    expect(screen.getByRole('link', { name: 'VACAYA Caribbean 2027' })).toBeTruthy();
    expect(screen.getByText('More trips could not be loaded.')).toBeTruthy();
    screen.getByRole('button', { name: 'Load more trips' }).click();
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it('shows no load button once every trip is listed', () => {
    hook.useCruiseList.mockReturnValue({
      data: { total: 1, items: [item] },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
      hasNextPage: false,
    });
    renderWithProviders(<Cruises />, { route: '/events/cruises' });
    expect(screen.queryByRole('button', { name: 'Load more trips' })).toBeNull();
  });
});
