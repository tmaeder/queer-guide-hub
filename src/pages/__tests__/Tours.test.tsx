import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders, expectNoNestedInteractive } from '@/test/test-utils';
import Tours from '@/pages/Tours';
import TourDetail from '@/pages/TourDetail';
import { TourCard } from '@/components/events/TourCard';
import type { TourDeparture } from '@/lib/tours';
import manifest from '../../../docs/research/trips-tours-20261215.json';

const hooks = vi.hoisted(() => ({ useTourList: vi.fn(), useTourDetail: vi.fn() }));
vi.mock('@/hooks/useTours', () => hooks);
vi.mock('@/hooks/useCurrency', () => ({ useCurrency: () => ({ currency: 'USD' }) }));
vi.mock('@/hooks/useFxRates', () => ({ useFxRates: () => ({ data: { USD: 1, EUR: 1.2 } }) }));
vi.mock('@/hooks/useDetailMeta', () => ({ useDetailMeta: () => {} }));
vi.mock('@/components/events/TourDestinationSafety', () => ({ TourDestinationSafety: () => null }));
vi.mock('@/hooks/useMeta', () => ({ useMeta: () => {} }));
vi.mock('react-i18next', async () => {
  const { default: en } = await import('@/i18n/locales/en.json');
  const lookup = (key: string): unknown =>
    key
      .split('.')
      .reduce<unknown>(
        (value, part) =>
          value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined,
        en,
      );
  return {
    useTranslation: () => ({
      i18n: { language: 'en' },
      t: (key: string, options?: Record<string, unknown> | string) => {
        const args = typeof options === 'object' ? options : {};
        const value =
          lookup(key) ??
          (args.count != null
            ? lookup(`${key}_${args.count === 1 ? 'one' : 'other'}`)
            : undefined) ??
          (typeof options === 'string' ? options : key);
        return String(value).replace(/\{\{(\w+)\}\}/g, (_match, field) =>
          String(args[field] ?? ''),
        );
      },
    }),
  };
});

const item = {
  ...manifest.items[0],
  id: 'tour-1',
  event_id: 'event-1',
  event_slug: 'trip-1',
} as TourDeparture;

beforeEach(() => hooks.useTourList.mockReset());

function ready(overrides = {}) {
  hooks.useTourList.mockReturnValue({
    data: { total: 1, items: [item], operators: ['Out Adventures'], destinations: ['Thailand'] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    ...overrides,
  });
}

describe('Tours', () => {
  it('links dated departures to internal trip details without nested controls', () => {
    ready();
    const { container } = renderWithProviders(<Tours />, { route: '/events/tours' });
    expect(screen.getByRole('heading', { level: 1, name: 'Tours' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: item.title })).toHaveAttribute(
      'href',
      '/events/tours/tour-1',
    );
    expectNoNestedInteractive(container);
  });

  it('parses filters from deep links and changes operator selection', () => {
    ready();
    renderWithProviders(<Tours />, {
      route: '/events/tours?audience=trans_nonbinary&month=2028-07',
    });
    expect(hooks.useTourList.mock.calls[0][0]).toMatchObject({
      audience: 'trans_nonbinary',
      month: '2028-07',
    });
    fireEvent.change(screen.getByLabelText('Operator / source'), {
      target: { value: 'Out Adventures' },
    });
    expect(hooks.useTourList.mock.lastCall?.[0]).toMatchObject({ operator: 'Out Adventures' });
  });

  it('starts with compact filters and expands advanced filters for deep links', () => {
    ready();
    const { container, unmount } = renderWithProviders(<Tours />, { route: '/events/tours' });
    expect(container.querySelector('details')).not.toHaveAttribute('open');
    expect(screen.getByRole('searchbox', { name: 'Search tours' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Destinations' })).toBeVisible();
    unmount();
    const linked = renderWithProviders(<Tours />, {
      route: '/events/tours?audience=trans_nonbinary',
    });
    expect(linked.container.querySelector('details')).toHaveAttribute('open');
    expect(screen.getByRole('combobox', { name: 'Who it is for' })).toHaveValue('trans_nonbinary');
  });

  it('clears advanced filters while preserving the archive', () => {
    ready();
    renderWithProviders(<Tours />, {
      route: '/events/tours?when=past&audience=trans_nonbinary&month=2028-07',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(hooks.useTourList.mock.lastCall?.[0]).toMatchObject({
      when: 'past',
      audience: '',
      month: '',
    });
    expect(screen.queryByLabelText('On sale only')).not.toBeInTheDocument();
  });

  it('keeps loaded tours when loading the next page fails', () => {
    const fetchNextPage = vi.fn();
    ready({ isError: true, isFetchNextPageError: true, hasNextPage: true, fetchNextPage });
    renderWithProviders(<Tours />, { route: '/events/tours' });
    expect(screen.getByRole('link', { name: item.title })).toBeInTheDocument();
    expect(screen.getByText('More tours could not be loaded.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load more tours' }));
    expect(fetchNextPage).toHaveBeenCalledOnce();
  });

  it('links guides to internal details without price or invented departure', () => {
    const guide = {
      ...manifest.items.find((item) => item.source_name === 'Nomadic Boys'),
      id: 'guide',
      event_id: null,
      event_slug: null,
    } as TourDeparture;
    renderWithProviders(<TourCard tour={guide} />);
    expect(screen.getByRole('link', { name: /Gay Zurich travel guide/ })).toHaveAttribute(
      'href',
      '/events/tours/guide',
    );
    expect(screen.getByText('Read guide')).toBeInTheDocument();
    expect(screen.queryByText('Price on request')).not.toBeInTheDocument();
  });

  it('hides stale price and booking status in the archive', () => {
    renderWithProviders(<TourCard tour={item} past />);
    expect(screen.getByText('Completed')).toBeInTheDocument();
    expect(screen.queryByText(/From \$/)).not.toBeInTheDocument();
    expect(screen.queryByText('Check availability')).not.toBeInTheDocument();
  });

  it('offers retry when the initial list fails', () => {
    const refetch = vi.fn();
    ready({ isError: true, refetch });
    renderWithProviders(<Tours />, { route: '/events/tours' });
    expect(screen.getByText('Tours could not be loaded.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(refetch).toHaveBeenCalledOnce();
  });
});

describe('Tour detail', () => {
  it('shows destination, dates and a direct operator booking link without nested controls', () => {
    hooks.useTourDetail.mockReturnValue({
      data: { ...item, starts_on: '2030-01-01', ends_on: '2030-01-12' },
    });
    const { container } = renderWithProviders(<TourDetail />, { route: '/events/tours/tour-1' });
    expect(screen.getByRole('heading', { level: 1, name: item.title })).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('link', { name: /operator/i })
        .some((link) => link.getAttribute('href') === item.source_url),
    ).toBe(true);
    expect(screen.getByRole('complementary')).toBeInTheDocument();
    expectNoNestedInteractive(container);
  });
  it('hides historic prices on completed tours', () => {
    hooks.useTourDetail.mockReturnValue({
      data: { ...item, starts_on: '2020-01-01', ends_on: '2020-01-12' },
    });
    renderWithProviders(<TourDetail />);
    expect(screen.getByText('Completed')).toBeInTheDocument();
    expect(screen.queryByText(/From USD/)).not.toBeInTheDocument();
  });
  it('keeps travel guides free of invented departure dates and booking prices', () => {
    hooks.useTourDetail.mockReturnValue({
      data: {
        ...item,
        tour_type: 'travel_guide',
        starts_on: null,
        ends_on: null,
        announced_month: null,
        duration_days: null,
      },
    });
    renderWithProviders(<TourDetail />);
    expect(screen.getByRole('link', { name: 'Read guide' })).toHaveAttribute(
      'href',
      item.source_url,
    );
    expect(screen.queryByText(/From USD/)).not.toBeInTheDocument();
  });
});
