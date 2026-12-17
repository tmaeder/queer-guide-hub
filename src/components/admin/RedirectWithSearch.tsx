import { Navigate, useLocation } from 'react-router';

/** Keep legacy filters and apply route-owned parameters. */
export function RedirectWithSearch({ to, query }: { to: string; query?: Record<string, string> }) {
  const location = useLocation();
  const search = new URLSearchParams(location.search);
  for (const [key, value] of Object.entries(query ?? {})) search.set(key, value);
  return (
    <Navigate
      to={{
        pathname: to,
        search: query ? search.toString() : location.search,
        hash: location.hash,
      }}
      replace
    />
  );
}
