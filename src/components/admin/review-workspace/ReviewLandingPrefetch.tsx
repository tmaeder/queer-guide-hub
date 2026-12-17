import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router';
import { useAuth } from '@/hooks/useAuth';

export function ReviewLandingPrefetch({ warmRoute }: { warmRoute: () => Promise<unknown> }) {
  const { user, loading } = useAuth();
  const { pathname, search } = useLocation();
  const queryClient = useQueryClient();
  const userId = user?.id;
  const params = new URLSearchParams(search);
  const landing =
    (pathname === '/admin' || pathname === '/admin/') &&
    params.get('view') !== 'automation' &&
    !['queue', 'family', 'q', 'scope', 'sort', 'page'].some((key) => params.has(key));

  useEffect(() => {
    if (!landing) return;
    if (userId && !loading) void warmRoute();
    let active = true;
    // The server authorizes the read while the route guard checks access independently.
    void import('@/hooks/useAdminReview')
      .then(async ({ prefetchAdminReviewLanding }) => {
        if (active && userId && !loading) await prefetchAdminReviewLanding(queryClient, userId);
      })
      .catch(() => {
        // The mounted queue can still load normally.
      });
    return () => {
      active = false;
    };
  }, [landing, loading, queryClient, userId, warmRoute]);

  return null;
}
