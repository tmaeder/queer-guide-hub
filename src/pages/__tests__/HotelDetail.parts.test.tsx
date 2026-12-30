import i18next from 'i18next';

const testI18n = i18next.createInstance();
void testI18n.init({ lng: 'en', resources: { en: { translation: {} } }, initAsync: false });
const testT = testI18n.getFixedT('en');
/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';

vi.mock('@/components/animation/ScrollReveal', () => ({
  ScrollReveal: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/effects/ParallaxHero', () => ({ ParallaxHero: () => null }));
vi.mock('@/components/moderation/ReportButton', () => ({ ReportButton: () => null }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
// AmenityDisplay (inside HotelOverview) reads the profile for matched-needs
// badges; stub it so no QueryClientProvider is needed here.
vi.mock('@/hooks/useProfile', () => ({ useProfile: () => ({ profile: null }) }));
// HotelOverview's nearby-map block uses a react-query hook; stub it to an empty
// marker list so these renders stay provider-free (matches the pattern above).
vi.mock('@/hooks/useNearbyMapPoints', () => ({ useNearbyMapPoints: () => [] }));
vi.mock('@/components/trips/TripAction', () => ({
  TripAction: () => <button>Add to trip</button>,
}));

import {
  HotelHero,
  HotelOverview,
  HotelSidebar,
  HotelPhotos,
  buildHotelBreadcrumbs,
} from '../HotelDetail.parts';

const hotel = {
  id: 'h1',
  name: 'Pride Hotel',
  city_id: 'c1',
  country_id: 'co1',
  images: [],
} as never;

describe('HotelDetail.parts', () => {
  it('HotelHero renders', () => {
    const { container } = render(
      <MemoryRouter>
        <HotelHero
          hotel={hotel}
          cityName="Berlin"
          countryName="Germany"
          tripCount={0}
          isInTrip={false}
        />
      </MemoryRouter>,
    );
    expect(container).toBeTruthy();
  });
  it('HotelOverview renders', () => {
    const { container } = render(<HotelOverview hotel={hotel} t={testT} />);
    expect(container).toBeTruthy();
  });
  it('HotelSidebar renders', () => {
    const { container } = render(<HotelSidebar hotel={hotel} t={testT} />);
    expect(container).toBeTruthy();
  });
  it('HotelPhotos renders', () => {
    const { container } = render(<HotelPhotos hotel={hotel} />);
    expect(container).toBeTruthy();
  });
});

const tt = ((_k: string, d?: string) => d ?? _k) as never;

describe('buildHotelBreadcrumbs', () => {
  // The defect: the hotel trail was the only detail type that rendered its
  // country and city as dead text — the join selected `id, name` and the
  // builder attached no href, so "Spain / Barcelona" were unclickable while
  // the identical crumbs on a venue in the same city were links.
  it('links every crumb above the hotel itself', () => {
    const crumbs = buildHotelBreadcrumbs(
      {
        name: 'Pride Hotel',
        cities: { id: 'c1', name: 'Barcelona', slug: 'barcelona' },
        countries: { id: 'co1', name: 'Spain', slug: 'spain' },
      } as never,
      tt,
    );
    expect(crumbs.map((c) => [c.label, c.href])).toEqual([
      ['Hotels', '/hotels'],
      ['Spain', '/country/spain'],
      ['Barcelona', '/city/barcelona'],
      ['Pride Hotel', undefined],
    ]);
    // Asserted as a property, not a list: every crumb but the last (the page
    // itself) must be reachable, whatever the trail grows to.
    expect(crumbs.slice(0, -1).every((c) => Boolean(c.href))).toBe(true);
  });

  it('falls back to the id when the geo row has no slug', () => {
    const crumbs = buildHotelBreadcrumbs(
      { name: 'X', cities: { id: 'c1', name: 'Barcelona' }, countries: null } as never,
      tt,
    );
    expect(crumbs.find((c) => c.label === 'Barcelona')?.href).toBe('/city/c1');
  });

  // Free-text `city`/`country` on a row with no FK has nothing to point at.
  // The crumb still carries the place NAME — a guessed slug would 404.
  it('keeps a free-text place as an unlinked label', () => {
    const crumbs = buildHotelBreadcrumbs(
      { name: 'X', city: 'Ava', country: 'United States' } as never,
      tt,
    );
    expect(crumbs.map((c) => [c.label, c.href])).toEqual([
      ['Hotels', '/hotels'],
      ['United States', undefined],
      ['Ava', undefined],
      ['X', undefined],
    ]);
  });
});

describe('HotelHero heading and facts', () => {
  const hero = (o: Record<string, unknown>) =>
    render(
      <MemoryRouter>
        <HotelHero
          hotel={{ ...(hotel as object), ...o } as never}
          cityName="London"
          countryName="United Kingdom"
        />
      </MemoryRouter>,
    );

  it('the hotel name is the page h1', () => {
    const { container } = hero({});
    expect(container.querySelector('h1')?.textContent).toContain('Pride Hotel');
    expect(container.querySelector('h4')).toBeNull();
  });

  it('a guest score on a private room is not printed as hotel stars', () => {
    const { container } = hero({ hotel_type: 'bnb', star_rating: '5.0' });
    expect(container.textContent).not.toMatch(/Stars/);
  });

  it('a hotel keeps its star class', () => {
    const { container } = hero({ hotel_type: 'hotel', star_rating: 4 });
    expect(container.textContent).toContain('4 Stars');
  });

  it('names the location once', () => {
    const { container } = hero({});
    expect(container.textContent?.match(/London, United Kingdom/g)).toHaveLength(1);
  });
});

describe('Hotel amenities', () => {
  it('shows an amenity stored in two spellings once', async () => {
    const { canonicalAmenities } = await import('@/lib/canonicalAmenities');
    expect(
      canonicalAmenities([
        'clothing-optional-accepted',
        'clothing optional accepted',
        'dedicated-workspace',
        'Dedicated Workspace',
        'wi-fi',
      ]),
    ).toEqual(['clothing-optional-accepted', 'dedicated-workspace', 'wi-fi']);
  });
});

describe('HotelHero booking summary', () => {
  const hero = (o: Record<string, unknown>) =>
    render(
      <MemoryRouter>
        <HotelHero
          hotel={{ ...(hotel as object), ...o } as never}
          cityName="Miami"
          countryName="United States"
        />
      </MemoryRouter>,
    );

  it('keeps the booking action, its provider and the rates caveat in one block', () => {
    const { getByRole } = hero({ booking_url: 'https://www.booking.com/hotel/us/agustin.html' });
    const book = getByRole('link', { name: /Book on/ });
    const block = book.parentElement as HTMLElement;
    expect(block.textContent).toContain('Live rates and availability are shown on');
    expect(block.textContent).toContain('affiliate link');
  });

  it('does not claim an affiliate link for an untagged booking host', () => {
    const { getByRole } = hero({ booking_url: 'https://hotel-own-site.example/book' });
    const block = getByRole('link', { name: /Book/ }).parentElement as HTMLElement;
    expect(block.textContent).toContain('Live rates and availability');
    expect(block.textContent).not.toContain('affiliate');
  });
});
