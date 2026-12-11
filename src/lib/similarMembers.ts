/**
 * True when the viewer is findable by others in the similar-members list:
 * a profile visible to members is in the pool, a private one only on the
 * explicit `show_in_similar` opt-in. Mirrors the pool in `similar_members`.
 */
export function isShownInSimilar(privacy: unknown): boolean {
  const ps = (privacy ?? {}) as Record<string, unknown>;
  const level = String(ps.profile_visibility ?? 'public');
  return ps.show_in_similar === true || ['public', 'community', 'true'].includes(level);
}
