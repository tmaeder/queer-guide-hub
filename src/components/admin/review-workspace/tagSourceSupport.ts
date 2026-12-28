/** Mirrors the review gate: rejected receipts never count; formal public
 * citations retain their legal-source path. Editorial/medical sources need
 * a URL, stated claim, and mappings to current saved entry sentences. */
export function sourceCanSupport(
  source: {
    is_public?: boolean | null;
    rejected_at?: string | null;
    source_type?: string | null;
    source_url?: string | null;
    claim_summary?: string | null;
    claim_passages?: string[] | null;
  },
  currentPassages?: ReadonlySet<string>,
): boolean {
  if (source.rejected_at) return false;
  const editorial = (source.source_type ?? '').startsWith('editorial');
  if (!editorial) return Boolean(source.is_public);
  const mappings = source.claim_passages ?? [];
  return (
    /^https?:\/\//.test(source.source_url ?? '') &&
    (source.claim_summary ?? '').trim().length > 0 &&
    mappings.length > 0 &&
    Boolean(currentPassages) &&
    mappings.every((p) => p.trim().length > 0 && currentPassages?.has(p))
  );
}
