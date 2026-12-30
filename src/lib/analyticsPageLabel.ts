import routes from '../../functions/_lib/appRoutes.json';

let staticPages: Set<string> | undefined;

// Only resolved, public detail pages may retain their slug. Never store handles,
// share tokens, search strings, or arbitrary user-supplied paths.
export function pageLabel(path: string, publicDetail = false) {
  // The production bootstrap chunk can finish loading after this module.
  staticPages ??= new Set(routes.paths.filter((route) => !/[:*]/.test(route)));
  if (staticPages.has(path)) return path;
  if (publicDetail && /^\/[a-z-]+(?:\/[a-z-]+)?\/[a-z0-9_-]{1,180}$/i.test(path)) return path;
  if (path.startsWith('/@')) return '/@handle';
  const section = '/' + path.split('/')[1];
  return staticPages.has(section) ? section + '/*' : 'Other routes';
}
