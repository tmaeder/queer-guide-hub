/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
const state = vi.hoisted(() => ({ listing: null as Record<string, unknown> | null }));
vi.mock('@/components/transit/SinglePage', () => ({ SinglePage: () => <div>listing</div> }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/hooks/useMarketplace', () => ({
  useMarketplace: () => ({ items: [], isLoading: false, incrementViews: vi.fn() }),
}));
const breadcrumbTrail = vi.fn();
vi.mock('@/contexts/BreadcrumbContext', () => ({
  useBreadcrumbs: (items: unknown) => breadcrumbTrail(items),
}));
const useMeta = vi.fn();
vi.mock('@/hooks/useMeta', () => ({ useMeta: (o: unknown) => useMeta(o) }));
vi.mock('@/hooks/usePageFetchers', () => ({
  useMarketplaceItem: () => ({ data: null, isLoading: false }),
  fetchMarketplaceItemById: vi.fn().mockResolvedValue(null),
  fetchSimilarMarketplaceItems: vi.fn().mockResolvedValue([]),
  fetchMarketplaceListingBundle: () =>
    Promise.resolve(
      state.listing
        ? { listing: state.listing, reviews: [], tags: [], variants: [], isFavorited: false }
        : null,
    ),
  toggleMarketplaceFavorite: vi.fn(),
}));

import MarketplaceItemDetail from '../MarketplaceItemDetail';

function wrap(initialPath = '/marketplace/m1') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return (
    <MemoryRouter initialEntries={[initialPath]}>
      <QueryClientProvider client={qc}>
        <Routes>
          <Route path="/marketplace/:slug" element={<MarketplaceItemDetail />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>
  );
}

describe('MarketplaceItemDetail', () => {
  beforeEach(() => {
    useMeta.mockClear();
    breadcrumbTrail.mockClear();
    state.listing = null;
  });

  it('renders without crashing', () => {
    const { container } = render(wrap());
    expect(container).toBeTruthy();
  });

  it('noindexes a missing listing instead of leaving the title default and the canonical self-referential', async () => {
    // The listing branch never called useMeta with `noIndex` at all — a dead
    // /marketplace/:slug published the plain default title with a canonical
    // pointing at itself, same soft-404 shape as TagDetail's fix.
    render(wrap());
    await waitFor(() => {
      const last = useMeta.mock.calls.at(-1)?.[0] as Record<string, unknown>;
      expect(last?.noIndex).toBe(true);
    });
    const last = useMeta.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(last?.title).toBe('No listing here.');
  });

  it.each([
    [
      'eligible',
      { content_rating: 'sfw', price: 20, images: ['https://example.com/product.jpg'] },
      false,
    ],
    [
      'free',
      { content_rating: 'sfw', price: 0, images: ['https://example.com/product.jpg'] },
      false,
    ],
    [
      'suggestive',
      { content_rating: 'suggestive', price: 20, images: ['https://example.com/product.jpg'] },
      false,
    ],
    ['missing image', { content_rating: 'sfw', price: 20, images: [] }, true],
    [
      'missing price',
      { content_rating: 'sfw', price: null, images: ['https://example.com/product.jpg'] },
      true,
    ],
    [
      'adult',
      { content_rating: 'adult', price: 20, images: ['https://example.com/product.jpg'] },
      true,
    ],
    [
      'unknown rating',
      { content_rating: null, price: 20, images: ['https://example.com/product.jpg'] },
      true,
    ],
  ])('keeps server eligibility for %s loaded listing', async (_label, eligibility, noIndex) => {
    state.listing = { id: 'm1', slug: 'm1', title: 'Example product', ...eligibility };
    render(wrap());
    await waitFor(() => {
      const last = useMeta.mock.calls.at(-1)?.[0] as Record<string, unknown>;
      expect(last?.title).toBe('Example product');
      expect(last?.noIndex).toBe(noIndex);
    });
  });

  it('publishes department parent instead of generic merchant category', async () => {
    state.listing = {
      id: 'm1',
      slug: 'm1',
      title: 'Example product',
      category: 'products',
      department: 'apparel',
      price: 20,
      images: [],
      content_rating: 'sfw',
    };
    render(wrap());
    await waitFor(() => {
      expect(breadcrumbTrail.mock.lastCall?.[0]).toEqual(
        expect.arrayContaining([{ label: 'Apparel', href: '/marketplace/category/apparel' }]),
      );
    });
    expect(breadcrumbTrail.mock.lastCall?.[0]).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ href: '/marketplace/category/products' })]),
    );
  });
});
