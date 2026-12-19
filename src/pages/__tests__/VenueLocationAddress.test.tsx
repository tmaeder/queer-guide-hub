/**
 * @vitest-environment jsdom
 *
 * The venue page prints the stored free text first and, for a venue with a
 * structured street, swaps in the country's own layout once the templates
 * have loaded on demand.
 */
import { describe, it, expect, vi } from 'vitest';
import { render as rtlRender, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement, ReactNode } from 'react';

vi.mock('@/components/admin/inline/Editable', () => ({
  Editable: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/hooks/useVisitedPlaceLookup', () => ({ useVisitedPlaceLookup: () => () => false }));
vi.mock('@/components/map/EntityMap', () => ({ EntityMap: () => null }));
vi.mock('@/components/map/NearbyMapLegend', () => ({ NearbyMapLegend: () => null }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_k: string, d?: string) => d ?? _k }),
}));

import { VenueLocationContact } from '../VenueDetail.parts';

const render = (ui: ReactElement) =>
  rtlRender(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </QueryClientProvider>,
  );

const lines = () =>
  Array.from(screen.getByTestId('venue-address').querySelectorAll('span.block')).map(
    (el) => el.textContent,
  );

describe('venue address block', () => {
  it('prints the country layout for a structured address', async () => {
    render(
      <VenueLocationContact
        venue={
          {
            id: 'v1',
            name: 'Bar',
            address: 'konradstr 1 zurich',
            street: 'Konradstrasse',
            house_number: '1',
            postal_code: '8005',
            city: 'Zurich',
            cities: { id: 'c1', name: 'Zürich' },
            countries: {
              id: 'ch',
              name: 'Switzerland',
              code: 'CH',
              equality_score: null,
              lgbti_criminalization: null,
            },
          } as never
        }
      />,
    );
    await waitFor(() => expect(lines()).toEqual(['Konradstrasse 1', '8005 Zürich']));
  });

  it('prints the free text when there is no structured street', () => {
    render(
      <VenueLocationContact
        venue={{ id: 'v2', name: 'Bar', address: 'Konradstrasse 1', postal_code: '8005' } as never}
      />,
    );
    expect(lines()).toEqual(['Konradstrasse 1, 8005']);
  });

  it('keeps a booking link (misterb&b) once the website no longer holds it', () => {
    render(
      <VenueLocationContact
        venue={
          {
            id: 'v3',
            name: 'B&B',
            website: null,
            booking_url: 'https://www.misterbandb.com/rooms/4998',
          } as never
        }
      />,
    );
    expect(
      screen
        .getAllByRole('link')
        .some((a) => a.getAttribute('href') === 'https://www.misterbandb.com/rooms/4998'),
    ).toBe(true);
  });

  it.each([
    ['a dead link', { url_status: 'broken' }],
    ['a closed venue', { closed_at: '2026-01-01' }],
  ])('hides the booking link for %s', (_label, extra) => {
    render(
      <VenueLocationContact
        venue={
          {
            id: 'v4',
            name: 'B&B',
            address: 'Somewhere 1',
            website: null,
            booking_url: 'https://www.misterbandb.com/rooms/4998',
            ...extra,
          } as never
        }
      />,
    );
    expect(document.querySelector('a[href*="misterbandb"]')).toBeNull();
  });
});
