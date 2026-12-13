import { Navigate, useLocation } from 'react-router';

/** Redirect that keeps the query string and hash, so old deep links keep their filters. */
export function RedirectWithSearch({ to }: { to: string }) {
  const location = useLocation();
  return <Navigate to={{ pathname: to, search: location.search, hash: location.hash }} replace />;
}
