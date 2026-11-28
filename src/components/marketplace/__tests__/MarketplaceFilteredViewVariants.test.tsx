/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const variant = (id: string, title: string, handle: string) => ({
  id,
  title,
  source_entity_id: `https://store.nastypig.com/en-ch/products/${handle}?variant=${id}`,
});
const LISTINGS = [
  variant('1', 'Union Suit - H. Grey / XL', 'union-suit-2'),
  variant('2', 'Union Suit - H. Grey / M', 'union-suit-2'),
  variant('3', 'Duke Short - Indigo / 38', 'duke-shorts'),
  variant('4', 'Union Suit - Heather Army / L', 'union-suit-2'),
];

vi.mock('@/hooks/useMarketplace', () => ({
  useMarketplace: () => ({
    listings: LISTINGS,
    total: 4,
    pageSize: 24,
    loading: false,
    loadingTimedOut: false,
    error: null,
    fetchListings: vi.fn(),
  }),
}));
vi.mock('@/hooks/useEntityImageAssets', () => ({
  useEntityImageAssets: () => ({ assets: new Map() }),
}));
vi.mock('../MarketplaceCard', () => ({
  MarketplaceCard: ({ listing }: { listing?: { title: string } }) => (
    <article>{listing?.title}</article>
  ),
}));

import { MarketplaceFilteredView } from '../MarketplaceFilteredView';

const view = (groupVariants?: boolean) =>
  render(
    <MemoryRouter>
      <MarketplaceFilteredView filters={{}} groupVariants={groupVariants} />
    </MemoryRouter>,
  );

describe('MarketplaceFilteredView variant families', () => {
  it('shows one card per product family when grouping', () => {
    view(true);
    expect(screen.getAllByRole('article').map((a) => a.textContent)).toEqual([
      'Union Suit - H. Grey / XL',
      'Duke Short - Indigo / 38',
    ]);
    expect(screen.getByText(/variants$/)).toBeInTheDocument();
    expect(screen.getAllByText(/variants$/)).toHaveLength(1);
    expect(screen.getByText(/share one card/)).toBeInTheDocument();
  });

  it('keeps one card per listing by default', () => {
    view();
    expect(screen.getAllByRole('article')).toHaveLength(4);
    expect(screen.queryByText(/share one card/)).toBeNull();
  });
});
