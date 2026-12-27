import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u-1' } }) }));
vi.mock('@/hooks/usePageFetchers', () => ({
  fetchProfilesByUserIds: async () => [
    {
      user_id: 'u-2',
      display_name: 'Robin',
      avatar_url: null,
      location: 'Elmshorn, Schleswig-Holstein, Deutschland',
    },
  ],
}));
vi.mock('@/hooks/useUserRelationships', () => ({
  useUserRelationships: () => ({
    loading: false,
    getFriends: () => [{ user_id: 'u-1', target_user_id: 'u-2' }],
  }),
}));
vi.mock('@/hooks/useLocalizedLocations', async () => {
  const { localizedLocation } = await import('@/lib/localizedLocation');
  return { useLocalizedLocations: () => (l?: string | null) => localizedLocation(l, 'en', []) };
});
vi.mock('@/hooks/useTrips', () => ({
  useTrips: () => ({
    isLoading: false,
    data: [
      {
        id: 't-old',
        title: 'Old trip',
        status: 'completed',
        start_date: '2020-01-01',
        end_date: '2020-01-05',
      },
      {
        id: 't-next',
        title: 'Berlin',
        status: 'planning',
        start_date: '2099-07-10',
        end_date: '2099-07-12',
      },
    ],
  }),
}));

const missions = vi.hoisted(() => ({ list: [] as Array<Record<string, unknown>> }));
vi.mock('@/hooks/useMissions', () => ({ useMissions: () => ({ data: missions.list }) }));

import { FriendsPeek, NextMissionRow, PlansPeek } from '../HubPeeks';

function renderPeek(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const href = (name: string) =>
  screen.getByRole('link', { name: new RegExp(name) }).getAttribute('href');

describe('Hub menu previews', () => {
  it('Plans lists upcoming trips only, linked to the trip', () => {
    renderPeek(<PlansPeek onNavigate={() => {}} openLabel="Plans" />);
    expect(href('Berlin')).toBe('/trips/t-next');
    expect(screen.queryByText('Old trip')).toBeNull();
  });

  it('Friends shows city and country, without the state', async () => {
    renderPeek(<FriendsPeek onNavigate={() => {}} openLabel="Friends" />);
    expect(await screen.findByText('Elmshorn, Germany')).toBeInTheDocument();
  });

  it('Alerts shows the next open mission, linked to Progress', () => {
    missions.list = [
      { slug: 'a', title: 'Done one', completed: true, progress: 1, target: 1 },
      { slug: 'b', title: 'Leave a review', completed: false, progress: 0, target: 1 },
    ];
    renderPeek(<NextMissionRow onNavigate={() => {}} />);
    expect(href('Leave a review')).toBe('/hub/progress');
    expect(screen.queryByText(/Done one/)).toBeNull();
  });

  it('shows no mission row when every mission is done', () => {
    missions.list = [{ slug: 'a', title: 'Done one', completed: true, progress: 1, target: 1 }];
    const { container } = renderPeek(<NextMissionRow onNavigate={() => {}} />);
    expect(container.querySelector('a')).toBeNull();
  });
});
