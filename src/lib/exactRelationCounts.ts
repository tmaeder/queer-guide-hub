/** Count-only responses; no ID arrays or response bodies are used. */
type CountResponse = { count: number | null; error: unknown };
export function requireExactCount({ count, error }: CountResponse): number {
  if (error) throw error;
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
    throw new Error('Exact relation count unavailable');
  }
  return count;
}

/** Restrict fan-out to the loaded page, at most four simultaneous HEAD requests. */
export async function loadExactRelationCounts(
  ids: readonly unknown[],
  load: (id: string) => PromiseLike<CountResponse>,
  isCurrent: () => boolean,
): Promise<Map<unknown, { count: number }[]>> {
  const result = new Map<unknown, { count: number }[]>();
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.some((id) => typeof id !== 'string' || !id)) {
    throw new Error('Missing relation count identifier');
  }
  for (let i = 0; i < uniqueIds.length; i += 4) {
    if (!isCurrent()) return result;
    const batch = uniqueIds.slice(i, i + 4) as string[];
    const counts = await Promise.all(batch.map(async (id) => requireExactCount(await load(id))));
    if (!isCurrent()) return result;
    batch.forEach((id, j) => result.set(id, [{ count: counts[j] }]));
  }
  return result;
}

/** Existing organization visibility and identity are prerequisites; failure stays unknown. */
export async function withOptionalVenueOrganizationCount<
  T extends {
    organization_id?: string | null;
    organizations?: { venues?: { count: number }[] | null } | null;
  },
>(venue: T, load: (organizationId: string) => PromiseLike<CountResponse>): Promise<T> {
  if (!venue.organizations || !venue.organization_id) return venue;
  try {
    const count = requireExactCount(await load(venue.organization_id));
    return { ...venue, organizations: { ...venue.organizations, venues: [{ count }] } };
  } catch {
    return venue;
  }
}
