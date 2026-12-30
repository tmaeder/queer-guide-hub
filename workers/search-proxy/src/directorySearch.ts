/**
 * Directory decisions are authoritative in Postgres, not an eventually
 * consistent search snapshot. Dropping stale hits cannot repair facet totals
 * (including hidden rows on other pages). Keep existing external engines for
 * explicit unaffected scopes; use the existing live read/fail-closed path
 * for mixed, unspecified, venue or organization scopes.
 */
export function directoryScopeRequiresLiveRead(types?: readonly string[] | null): boolean {
	return !types?.length || types.some((type) => type === "venue" || type === "organization" || type === "venues" || type === "organizations");
}
