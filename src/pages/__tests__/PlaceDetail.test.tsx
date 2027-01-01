/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { ReactNode } from 'react';

vi.mock('@/hooks/useGeoPlaces', () => ({
  usePlaceDetail: () => ({
    data: {
      id: 'l1',
      name: 'Tiergarten',
      slug: 'tiergarten',
      description: 'A large public park in central Berlin.',
      image_url: '/tiergarten.jpg',
      latitude: null,
      longitude: null,
      safety_gated: false,
      city_id: 'c1',
      image_metadata: { photographer: 'A. Photographer', license: 'CC BY-SA 4.0' },
      geo_landmark_profiles: {
        landmark_kind: 'park',
        address: 'Straße des 17. Juni, Berlin',
        website: null,
        accessibility_notes: null,
        tags: [],
        closure_status: 'open',
        opened_on: '1993-01-01',
        opened_on_precision: 'year',
        closed_on: null,
        closed_on_precision: null,
      },
    },
    isLoading: false,
    error: null,
  }),
  useGeoBreadcrumbs: () => ({ data: [] }),
  useCityLandmarks: () => ({ data: [] }),
  useLandmarkNearbyVenues: () => ({ data: [] }),
  useLandmarkPersonalities: () => ({
    data: [{ id: 'p1', name: 'Magnus Hirschfeld', slug: 'magnus-hirschfeld' }],
  }),
}));
vi.mock('@/hooks/useDetailMeta', () => ({ useDetailMeta: () => undefined }));
vi.mock('@/components/entity/EntityDetailLayout', () => ({
  EntityDetailLayout: ({ hero, sidebar }: { hero: ReactNode; sidebar?: ReactNode }) => (
    <div>
      {hero}
      <aside data-testid="sidebar">{sidebar}</aside>
    </div>
  ),
}));
vi.mock('@/components/admin/AdminEditButton', () => ({
  AdminEditButton: (p: {
    contentType: string;
    contentId: string;
    exportable?: boolean;
    currentData?: unknown;
  }) => (
    <span
      data-testid="admin-edit"
      data-type={p.contentType}
      data-id={p.contentId}
      data-exportable={String(Boolean(p.exportable))}
      data-seeded={String(p.currentData !== undefined)}
    />
  ),
}));

import PlaceDetail from '../PlaceDetail';

describe('PlaceDetail admin menu', () => {
  it('puts the story beside the photo, the facts in the sidebar, and keeps the staff edit menu', () => {
    const { getByTestId, getByText, getByRole } = render(
      <MemoryRouter initialEntries={['/place/tiergarten']}>
        <Routes>
          <Route path="/place/:slug" element={<PlaceDetail />} />
        </Routes>
      </MemoryRouter>,
    );
    const image = getByRole('img', { name: 'Tiergarten' });
    expect(
      getByText('A large public park in central Berlin.').compareDocumentPosition(image) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // Address and date live in the Visiting card in the sidebar.
    const sidebar = getByTestId('sidebar');
    expect(sidebar).toHaveTextContent('Straße des 17. Juni, Berlin');
    expect(sidebar).toHaveTextContent('1993');
    // A year-precision date prints the year, never an invented 1 January.
    expect(getByText('1993')).toBeInTheDocument();
    expect(sidebar).not.toHaveTextContent('1 January');
    // The Commons credit is shown with the photo.
    expect(getByText(/A\. Photographer/)).toBeInTheDocument();
    // The person a memorial remembers links to their page.
    expect(getByRole('link', { name: 'Magnus Hirschfeld' })).toHaveAttribute(
      'href',
      '/personalities/magnus-hirschfeld',
    );
    const btn = getByTestId('admin-edit');
    expect(btn).toHaveAttribute('data-type', 'landmarks');
    expect(btn).toHaveAttribute('data-id', 'l1');
    expect(btn).toHaveAttribute('data-exportable', 'true');
    // The page loads only the fields it renders; seeding the edit sheet with
    // them would hide every other landmark column from the editor.
    expect(btn).toHaveAttribute('data-seeded', 'false');
  });
});
