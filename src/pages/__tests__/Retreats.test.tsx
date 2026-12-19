import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders, expectNoNestedInteractive } from '@/test/test-utils';
import Retreats from '@/pages/Retreats';
import type { TourDeparture } from '@/lib/tours';
import manifest from '../../../docs/research/retreats-20261219.json';

const hooks = vi.hoisted(() => ({ useTourList: vi.fn() }));
vi.mock('@/hooks/useTours', () => hooks);
vi.mock('@/hooks/useCurrency', () => ({ useCurrency: () => ({ currency: 'USD' }) }));
vi.mock('@/hooks/useFxRates', () => ({ useFxRates: () => ({ data: { USD: 1, EUR: 1.2 } }) }));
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
  id: 'retreat-1',
  event_id: null,
  event_slug: null,
} as unknown as TourDeparture;

beforeEach(() => {
  hooks.useTourList.mockReset();
  hooks.useTourList.mockReturnValue({
    data: { total: 1, items: [item], operators: [item.source_name], destinations: ['Portugal'] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
});

describe('Retreats', () => {
  it('asks list_tours for the retreats section and links to retreat details', () => {
    const { container } = renderWithProviders(<Retreats />, { route: '/events/retreats' });
    expect(screen.getByRole('heading', { level: 1, name: 'Retreats' })).toBeInTheDocument();
    expect(hooks.useTourList.mock.calls[0][2]).toBe('retreats');
    expect(screen.getByRole('link', { name: item.title })).toHaveAttribute(
      'href',
      '/events/retreats/retreat-1',
    );
    expect(screen.getByRole('link', { name: 'Retreats' })).toHaveAttribute('aria-current', 'page');
    expectNoNestedInteractive(container);
  });

  it('has no tour-type filter, since every row is a retreat', () => {
    renderWithProviders(<Retreats />, { route: '/events/retreats' });
    expect(screen.queryByLabelText('Tour type')).not.toBeInTheDocument();
  });

  it('imports only current, LGBTQ+-specific retreat records', () => {
    const keys = new Set(manifest.items.map((row) => row.source_key));
    expect(keys.size).toBe(manifest.items.length);
    for (const row of manifest.items) {
      expect(row.tour_type).toBe('retreat');
      expect(row.source_url).toMatch(/^https:\/\//);
      expect((row.ends_on ?? row.starts_on ?? '9999-12-31') >= '2026-12-19').toBe(true);
      if (row.price_from != null) expect(row.currency).toMatch(/^[A-Z]{3}$/);
    }
  });
});
