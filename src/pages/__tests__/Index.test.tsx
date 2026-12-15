/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/test-utils';

vi.mock('@/hooks/usePlaces', () => ({ useOptimizedCity: () => ({ city: null }) }));
vi.mock('@/hooks/useHomeRegion', () => ({ useHomeRegion: () => ({ loading: false }) }));
vi.mock('@/hooks/useEvents', () => ({ useEventsQuery: () => ({ events: [] }) }));
vi.mock('@/hooks/useCityPhotos', () => ({ useCityPhotos: () => ({ data: [] }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock('@/components/home/RegionChip', () => ({ RegionChip: () => null }));
vi.mock('@/components/home/subway/HeroSearch', () => ({ HeroSearch: () => null }));
vi.mock('@/components/home/HomeContent', () => ({
  default: () => <section data-testid="home-content">Content bands</section>,
}));

import Index from '../Index';

const originalObserver = globalThis.IntersectionObserver;
afterEach(() => {
  globalThis.IntersectionObserver = originalObserver;
});

describe('Index startup', () => {
  it('renders the hero and primary navigation before loading below-fold content', async () => {
    let intersect: IntersectionObserverCallback | undefined;
    const disconnect = vi.fn();
    globalThis.IntersectionObserver = class {
      constructor(callback: IntersectionObserverCallback) {
        intersect = callback;
      }
      observe = vi.fn();
      disconnect = disconnect;
      unobserve = vi.fn();
      takeRecords = () => [];
    } as unknown as typeof IntersectionObserver;

    renderWithProviders(<Index />);
    const title = screen.getByRole('heading', { level: 1 });
    expect(title).toHaveTextContent('Find queer places and events');
    expect(title.className).not.toContain('sr-only');
    expect(screen.getByRole('link', { name: /open the map/i })).toHaveAttribute('href', '/map');
    expect(screen.getByRole('link', { name: 'Browse places' })).toHaveAttribute('href', '/venues');
    expect(screen.getByRole('link', { name: 'Find events' })).toHaveAttribute('href', '/events');
    expect(screen.getByRole('link', { name: 'Create free account' })).toHaveAttribute(
      'href', '/auth?mode=signup&source=home_hero&redirect=%2Fhub%2Fsaved',
    );

    for (const href of ['/travel', '/news', '/personalities', '/marketplace']) {
      expect(document.querySelector(`nav[aria-label="Browse"] a[href="${href}"]`)).toBeVisible();
    }
    expect(screen.queryByTestId('home-content')).not.toBeInTheDocument();

    await act(async () => {
      intersect?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(await screen.findByTestId('home-content')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toBe(title);
    expect(disconnect).toHaveBeenCalled();
  });
});
