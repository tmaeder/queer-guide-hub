/** Mirrors the check in `api_private.review_tag_sources`: a public formal
 * citation, or an editorial source with a web address and a stated claim. */
export function sourceCanSupport(source: {
  is_public?: boolean | null;
  source_type?: string | null;
  source_url?: string | null;
  claim_summary?: string | null;
}): boolean {
  if (source.is_public) return true;
  return (
    (source.source_type ?? '').startsWith('editorial') &&
    /^https?:\/\//.test(source.source_url ?? '') &&
    (source.claim_summary ?? '').trim().length > 0
  );
}
