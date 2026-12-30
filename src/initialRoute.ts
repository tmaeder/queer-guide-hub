export function isDefaultReviewLanding(pathname: string, search: string): boolean {
  if (pathname !== '/admin' && pathname !== '/admin/') return false;
  const params = new URLSearchParams(search);
  return (
    params.get('view') !== 'automation' &&
    !['queue', 'family', 'q', 'scope', 'sort', 'page'].some((key) => params.has(key))
  );
}

export async function prefetchInitialReviewLanding(
  pathname: string,
  search: string,
): Promise<void> {
  if (!isDefaultReviewLanding(pathname, search)) return;

  const [{ supabase }, { sessionNeedsMfa }, { getAppQueryClient }, { prefetchAdminReviewLanding }] =
    await Promise.all([
      import('./integrations/supabase/client'),
      import('./lib/mfa'),
      import('./utils/queryOptimizations'),
      import('./hooks/adminReviewData'),
    ]);
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || !session?.user.id || sessionNeedsMfa(session)) return;

  // The server authorizes the read while React loads and the admin route checks access.
  await prefetchAdminReviewLanding(getAppQueryClient(), session.user.id);
}

/** Fetch the landing page alongside app startup, instead of after React mounts. */
export function preloadInitialRoute(pathname: string): void {
  const path = pathname.replace(/^\/(en|es|fr|de|pt|it|ru|zh|ja|ko|ar)(?=\/|$)/, '') || '/';
  let pending: Promise<unknown> | undefined;
  if (path === '/') pending = import('./pages/Index');
  else if (pathname === '/auth' || pathname === '/auth/') pending = import('./pages/Auth');
  else if (path === '/marketplace') pending = import('./pages/Marketplace');
  else if (/^\/marketplace\/category\/[^/]+\/?$/.test(path))
    pending = import('./pages/MarketplaceCategory');
  else if (
    /^\/marketplace\/[^/]+\/?$/.test(path) &&
    !['brands', 'categories', 'new', 'create'].includes(path.split('/')[2])
  )
    pending = import('./pages/MarketplaceItemDetail');
  else if (path === '/travel') pending = import('./pages/Travel');
  // The route's normal lazy loader owns recovery; speculative loading must not
  // trigger a reload or an unhandled rejection before the app has mounted.
  void pending?.catch(() => {});
}
