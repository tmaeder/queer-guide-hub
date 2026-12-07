/** Fetch the landing page alongside app startup, instead of after React mounts. */
export function preloadInitialRoute(pathname: string): void {
  const path = pathname.replace(/^\/(en|es|fr|de|pt|it|ru|zh|ja|ko|ar)(?=\/|$)/, '') || '/';
  let pending: Promise<unknown> | undefined;
  if (path === '/') pending = import('./pages/Index');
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
