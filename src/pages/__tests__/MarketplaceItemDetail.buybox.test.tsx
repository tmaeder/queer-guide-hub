/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router';
import i18n from '@/i18n';

vi.mock('@/components/marketplace/MarketplacePriceHistory', () => ({
  MarketplacePriceHistory: () => null,
}));
vi.mock('@/lib/affiliate/marketplace', async (orig) => ({
  ...(await orig<typeof import('@/lib/affiliate/marketplace')>()),
  marketplaceBeacon: vi.fn(),
}));

import {
  MarketplaceBuyBox,
  ProductFacts,
  ProductTags,
  type MarketplaceListing,
} from '../MarketplaceItemDetail.parts';
import { marketplaceFields } from '@/config/contentTypes/marketplace';

const base = {
  id: 'l1',
  title: 'Union Suit',
  department: 'underwear',
  brand: 'Nasty Pig',
  business_name: 'Nasty Pig',
  merchant_domain: 'nastypig.com',
  affiliate_url: 'https://www.awin1.com/cread.php?x=1',
  external_url: 'https://nastypig.com/p/1',
  source_type: 'awin',
  link_health: 'ok',
  link_checked_at: '2026-11-09T02:00:00Z',
  price: 98,
  currency: 'USD',
  attributes: { color: ['blue'] },
  content_rating: 'sfw',
} as unknown as MarketplaceListing;

function renderUi(ui: React.ReactElement) {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>{ui}</MemoryRouter>
    </I18nextProvider>,
  );
}

describe('compact (phone) buy box', () => {
  it('puts the seller and the affiliate disclosure beside the first action', () => {
    renderUi(<MarketplaceBuyBox listing={base} compact />);
    const box = screen.getByTestId('buybox-compact');
    expect(within(box).getByRole('link', { name: /Nasty Pig/ })).toBeInTheDocument();
    expect(within(box).getByText('Sold by Nasty Pig. You pay on their site.')).toBeInTheDocument();
    expect(within(box).getByText(/affiliate links/i)).toBeInTheDocument();
  });

  it('shows a broken-link warning with the date, and no contact hint it cannot honour', () => {
    renderUi(<MarketplaceBuyBox listing={{ ...base, link_health: 'broken' }} compact />);
    const box = screen.getByTestId('buybox-compact');
    const note = within(box).getByRole('note');
    expect(note).toHaveTextContent(/failed our last check/);
    expect(note).toHaveTextContent(/2026/);
    expect(note).not.toHaveTextContent(/contact options/);
  });

  it('shows a stale warning, and nothing for an unchecked link', () => {
    const { unmount } = renderUi(
      <MarketplaceBuyBox listing={{ ...base, link_health: 'stale' }} compact />,
    );
    expect(screen.getByRole('note')).toHaveTextContent(/may have changed/);
    unmount();
    renderUi(<MarketplaceBuyBox listing={{ ...base, link_health: null }} compact />);
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('carries no disclosure on a non-affiliate link', () => {
    renderUi(
      <MarketplaceBuyBox
        listing={{ ...base, affiliate_url: null, source_type: 'user_submission' }}
        compact
      />,
    );
    expect(screen.queryByText(/affiliate links/i)).toBeNull();
  });
});

describe('full buy box', () => {
  it('only points to contact options that the box actually shows', () => {
    const { unmount } = renderUi(
      <MarketplaceBuyBox listing={{ ...base, link_health: 'broken', website: 'https://x.test' }} />,
    );
    expect(screen.getByRole('note')).not.toHaveTextContent(/contact options/);
    unmount();
    renderUi(
      <MarketplaceBuyBox
        listing={{ ...base, link_health: 'broken', contact_email: 'shop@x.test' }}
      />,
    );
    expect(screen.getAllByRole('note')[0]).toHaveTextContent(/contact options/);
  });
});

describe('offered variants vs discovery links', () => {
  it('does not restate colours the variants block already lists', () => {
    renderUi(<ProductFacts listing={base} colorsShownAsVariants />);
    expect(screen.queryByText('Color')).toBeNull();
    renderUi(<ProductFacts listing={base} />);
    expect(screen.getByText('Color')).toBeInTheDocument();
  });

  it('labels attribute chips as browse links, not options of this item', () => {
    renderUi(
      <ProductTags tags={[{ slug: 'size-m', name: 'M' } as never]} department="underwear" />,
    );
    expect(screen.getByRole('group', { name: 'Other items by size' })).toBeInTheDocument();
    expect(screen.getByText(/open marketplace search/)).toBeInTheDocument();
  });
});

describe('marketplace editor conditional fields', () => {
  const field = (name: string) => marketplaceFields.find((f) => f.name === name)!;

  it('hides book fields on a non-book unless a value is already stored', () => {
    for (const name of ['book_format', 'book_language', 'publisher']) {
      expect(field(name).visibleWhen!({ department: 'apparel' })).toBe(false);
      expect(field(name).visibleWhen!({ department: 'books_art' })).toBe(true);
      expect(field(name).visibleWhen!({ department: 'apparel', [name]: 'x' })).toBe(true);
    }
  });

  it('hides ticket/membership/donation facts outside Services', () => {
    for (const name of ['event_date', 'billing_interval', 'recipient']) {
      expect(field(name).visibleWhen!({ department: 'apparel' })).toBe(false);
      expect(field(name).visibleWhen!({ department: 'services' })).toBe(true);
    }
  });

  it('separates the required listing kind from feed mappings and browse classification', () => {
    expect(field('category')).toMatchObject({
      label: 'Listing kind',
      group: 'basic',
      required: true,
    });
    expect(field('subcategory').group).toBe('external');
    expect(field('category_id').group).toBe('external');
    expect(field('subcategory_group').group).toBe('relationships');
    expect(field('brand').label).toMatch(/maker/i);
    expect(field('business_name').label).toBe('Seller');
  });
});
