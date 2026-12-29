/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc } }));
vi.mock('@/components/analytics/UmamiAnalyticsDashboard', () => ({
  UmamiAnalyticsDashboard: () => null,
}));
vi.mock('@/components/analytics/GrowthConversionDashboard', () => ({
  GrowthConversionDashboard: () => null,
}));
vi.mock('@/components/analytics/WebPerformancePanel', () => ({ WebPerformancePanel: () => null }));

import AdminAnalytics from '../AdminAnalytics';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AdminAnalytics', () => {
  it('shows reported counts including real zeros without inventing engagement', async () => {
    rpc.mockResolvedValueOnce({
      data: {
        totalUsers: 38,
        totalEvents: 14721,
        totalVenues: 10,
        totalGroups: 0,
        marketplaceItems: 23,
        newsArticles: 42,
      },
    });
    render(
      <MemoryRouter>
        <AdminAnalytics />
      </MemoryRouter>,
    );
    expect(await screen.findByText((14721).toLocaleString())).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith('get_admin_platform_stats');
    for (const count of [38, 10, 0, 23, 42]) expect(screen.getByText(String(count))).toBeTruthy();
    expect(screen.queryByText('Total Engagement')).toBeNull();
  });

  it.each([
    { data: null, error: { message: 'unavailable' } },
    { data: { totalUsers: 1 } },
    { data: null },
  ])('shows unavailable for invalid responses %j', async (response) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    rpc.mockResolvedValueOnce(response);
    render(
      <MemoryRouter>
        <AdminAnalytics />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('0')).toBeNull();
  });
});
