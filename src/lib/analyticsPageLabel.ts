import routes from '../../functions/_lib/appRoutes.json';

// Built on first use, not at import: in the production bundle this module can run
// before the chunk holding the route list, and reading it then stops the app from starting.
let staticPagesCache: Set<string> | undefined;
const getStaticPages = () =>
  (staticPagesCache ??= new Set(routes.paths.filter((path) => !/[:*]/.test(path))));

// Only resolved, public detail pages may retain their slug. Never store handles,
// share tokens, search strings, or arbitrary user-supplied paths.
export function pageLabel(path: string, publicDetail = false) {
  const staticPages = getStaticPages();
  if (staticPages.has(path)) return path;
  if (publicDetail && /^\/[a-z-]+(?:\/[a-z-]+)?\/[a-z0-9_-]{1,180}$/i.test(path)) return path;
  if (path.startsWith('/@')) return '/@handle';
  const section = '/' + path.split('/')[1];
  return staticPages.has(section) ? section + '/*' : 'Other routes';
}
