/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import '@/i18n';
import { render, screen } from '@testing-library/react';

const { hookMock } = vi.hoisted(() => ({ hookMock: vi.fn() }));

vi.mock('@/hooks/useMarketplaceQueries', () => ({ useMarketplacePriceHistory: hookMock }));
vi.mock('recharts', () => ({
  LineChart: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="chart">{children}</div>
  ),
  Line: () => null,
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Tooltip: () => null,
}));

import { MarketplacePriceHistory } from '../MarketplacePriceHistory';

beforeEach(() => hookMock.mockReset());

describe('MarketplacePriceHistory', () => {
  it('renders nothing with fewer than 2 points', () => {
    hookMock.mockReturnValue({ data: [{ price: 40.9, currency: 'CHF' }], currency: 'CHF' });
    const { container } = render(<MarketplacePriceHistory listingId="l1" currency="CHF" />);
    expect(container.firstChild).toBeNull();
  });

  it('shows down arrow + percent for price drop', () => {
    hookMock.mockReturnValue({
      data: [
        { price: 100, currency: 'CHF' },
        { price: 80, currency: 'CHF' },
      ],
      currency: 'CHF',
    });
    render(<MarketplacePriceHistory listingId="l1" currency="CHF" />);
    expect(screen.getByText(/↓/)).toBeInTheDocument();
    expect(screen.getByText(/-?20\.0%|20\.0%/)).toBeInTheDocument();
  });

  it('shows up arrow for price increase', () => {
    hookMock.mockReturnValue({
      data: [
        { price: 50, currency: 'CHF' },
        { price: 75, currency: 'CHF' },
      ],
      currency: 'CHF',
    });
    render(<MarketplacePriceHistory listingId="l1" currency="CHF" />);
    expect(screen.getByText(/↑/)).toBeInTheDocument();
  });

  it('shows Low + High formatted prices', () => {
    hookMock.mockReturnValue({
      data: [{ price: 10.25 }, { price: 30.95 }, { price: 20 }],
      currency: 'CHF',
    });
    render(<MarketplacePriceHistory listingId="l1" currency="CHF" />);
    expect(screen.getByText('Low CHF 10.25')).toBeInTheDocument();
    expect(screen.getByText('High CHF 30.95')).toBeInTheDocument();
    expect(screen.getByRole('img')).toHaveAttribute('aria-label', expect.stringContaining('CHF'));
    expect(screen.getByText('Price (90 days) · CHF')).toBeInTheDocument();
  });
});
