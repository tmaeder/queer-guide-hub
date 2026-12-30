// Keep intentional production smoke tests unchanged; local CI must explicitly
// bind the configured search worker to the isolated fixture, never a live URL.
export function searchWorkerOrigin(env: Record<string, string | undefined> = process.env) {
  if (env.QG_CI_LOCAL_ONLY !== '1') return 'https://search.queer.guide';
  if (env.VITE_SEARCH_PROXY_URL !== 'http://127.0.0.1:4175') {
    throw new Error('Local CI requires the exact loopback search fixture origin');
  }
  return env.VITE_SEARCH_PROXY_URL;
}

export function matchesSearchWorker(
  url: URL | string,
  env: Record<string, string | undefined> = process.env,
) {
  return new URL(url).origin === searchWorkerOrigin(env);
}

export function isBehaviouralSearchBeacon(
  value: string,
  env: Record<string, string | undefined> = process.env,
) {
  // Keep the original search-host detector, so a regression toward the live
  // worker remains visible, and count the exact configured local fixture too.
  const url = new URL(value);
  return (
    /search\.[^/]+\/track/.test(value) ||
    (matchesSearchWorker(url, env) && url.pathname === '/track')
  );
}
