/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('@/hooks/useEntityTripStatus', () => ({ useEntityTripStatus: () => ({ data: null }) }));
vi.mock('@/hooks/useVisitedPlaceLookup', () => ({
  useVisitedPlaceLookup: () => ({ has: () => false, mark: vi.fn() }),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/useActiveTrip', () => ({
  useActiveTrip: () => ({
    trip: null,
    addToTrip: vi.fn(),
    removeFromTrip: vi.fn(),
    isInTrip: () => false,
  }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/components/trips/QuietAddToTripButton', () => ({ QuietAddToTripButton: () => null }));

import { expectNoNestedInteractive } from '@/test/test-utils';
import { VenueCard } from '../VenueCard';

// The card orders tags through React Query (kink filter terms); this suite
// renders bare, so the hook is replaced by its loading-state behaviour.
vi.mock('@/hooks/useKinkFilterTerms', () => ({
  useKinkCardTags: (tags?: string[] | null) => (tags ?? []).map((tag) => ({ tag })),
}));

// Tags matter: without them the chip row never mounts and the nested-anchor
// regression this fixture guards against would go undetected.
const VENUE = {
  id: 'v1',
  name: 'Bar',
  slug: 'bar',
  city: 'X',
  country: 'Y',
  tags: ['bear-bar', 'drag-show', 'queer-owned'],
} as never;

describe('VenueCard', () => {
  it('renders loading state', () => {
    const { container } = render(
      <MemoryRouter>
        <VenueCard loading />
      </MemoryRouter>,
    );
    expect(container).toBeTruthy();
  });
  it('renders venue', () => {
    const { container } = render(
      <MemoryRouter>
        <VenueCard venue={VENUE} />
      </MemoryRouter>,
    );
    expect(container).toBeTruthy();
  });

  it('exposes exactly one link, pointing at the venue detail page', () => {
    render(
      <MemoryRouter>
        <VenueCard venue={VENUE} />
      </MemoryRouter>,
    );
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/venues/bar');
    expect(links[0]).toHaveAccessibleName('Bar');
  });

  it('nests no interactive element inside the card link', () => {
    const { container } = render(
      <MemoryRouter>
        <VenueCard venue={VENUE} />
      </MemoryRouter>,
    );
    expectNoNestedInteractive(container);
  });

  it('deduplicates place and category while retaining distinct tags in order', () => {
    const { container } = render(
      <MemoryRouter>
        <VenueCard
          venue={
            {
              ...(VENUE as object),
              name: 'Example café',
              city: 'Berlin',
              state: 'Berlin',
              country: 'DE',
              category: 'cafe',
              tags: ['cafe', 'coffee', 'breakfast', 'queer-owned', 'book-cafe', 'desserts', 'tea'],
            } as never
          }
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('Berlin, Germany')).toBeInTheDocument();
    const visibleTags = [...container.querySelectorAll('[data-tag-slug]')].map((chip) =>
      chip.getAttribute('data-tag-slug'),
    );
    expect(visibleTags).toEqual(['breakfast', 'queer-owned', 'book-cafe', 'desserts']);
    expect(screen.getByText('+1')).toBeInTheDocument();
  });

  it('keeps a different region and specific category tag', () => {
    const { container } = render(
      <MemoryRouter>
        <VenueCard
          venue={
            {
              ...(VENUE as object),
              city: 'Atlanta',
              state: 'Georgia',
              country: 'US',
              category: 'bar',
              tags: ['bar', 'gay-bar', 'cocktail-bar'],
            } as never
          }
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('Atlanta, Georgia')).toBeInTheDocument();
    expect(
      [...container.querySelectorAll('[data-tag-slug]')].map((chip) =>
        chip.getAttribute('data-tag-slug'),
      ),
    ).toEqual(['gay-bar', 'cocktail-bar']);
  });

  it('keeps the city when country data is unavailable and uses the unknown fallback', () => {
    const { rerender } = render(
      <MemoryRouter>
        <VenueCard
          venue={{ ...(VENUE as object), city: 'Berlin', state: 'Berlin', country: null } as never}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('Berlin')).toBeInTheDocument();
    rerender(
      <MemoryRouter>
        <VenueCard
          venue={{ ...(VENUE as object), city: null, state: null, country: null } as never}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('Location unknown')).toBeInTheDocument();
  });

  it('draws the category mark in the plate when there is no photo', () => {
    const { container } = render(
      <MemoryRouter>
        <VenueCard venue={{ ...(VENUE as object), category: 'sauna' } as never} />
      </MemoryRouter>,
    );
    expect(container.querySelector('[data-fallback="station"]')).not.toBeNull();
    expect(container.querySelector('[data-station-badge]')).toBeNull();
    expect(screen.getByText('Sauna')).toBeInTheDocument();
  });

  it('puts the category mark on a station badge when there is a photo', () => {
    const { container } = render(
      <MemoryRouter>
        <VenueCard
          venue={
            {
              ...(VENUE as object),
              category: 'sauna',
              images: ['https://example.com/a.jpg'],
            } as never
          }
        />
      </MemoryRouter>,
    );
    expect(container.querySelector('[data-station-badge="waves"]')).not.toBeNull();
  });
});
