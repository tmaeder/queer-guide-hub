type SourceSupport = {
  id?: string;
  is_public?: boolean | null;
  rejected_at?: string | null;
  verified_at?: string | null;
  source_type?: string | null;
  source_url?: string | null;
  claim_summary?: string | null;
  claim_passages?: string[] | null;
};

/** Mirrors the review gate: rejected receipts never count; formal public
 * citations retain their legal-source path. Editorial/medical sources need
 * a URL, stated claim, and mappings to current saved entry sentences. */
export function sourceCanSupport(
  source: SourceSupport,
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

/** Read-only preflight, not verification. A draft mapping is only a statement
 * about which saved sentence the receipt purports to support. Historical
 * source review status/verified_at is never updated by this calculation. */
export function sourceMappingReadiness(
  sources: readonly SourceSupport[],
  currentPassages?: ReadonlySet<string>,
  selectedIds: readonly string[] = [],
) {
  const mapped = new Set<string>();
  const selectedMapped = new Set<string>();
  let missingMappings = 0;
  let staleMappings = 0;
  let incompleteDetails = 0;
  let verifiedCurrent = 0;
  let draftCurrent = 0;
  let rejected = 0;
  let editorial = 0;
  let eligibleFormal = 0;
  const selected = new Set(selectedIds);

  for (const source of sources) {
    if (!(source.source_type ?? '').startsWith('editorial')) {
      if (sourceCanSupport(source, currentPassages)) eligibleFormal++;
      continue;
    }
    editorial++;
    if (source.rejected_at) {
      rejected++;
      continue;
    }
    const passages = source.claim_passages ?? [];
    if (!passages.length) {
      missingMappings++;
      continue;
    }
    // An unavailable entry is not evidence of a stale or current mapping.
    if (!currentPassages) continue;
    if (passages.some((p) => !p.trim() || !currentPassages.has(p))) {
      staleMappings++;
      continue;
    }
    if (!sourceCanSupport(source, currentPassages)) {
      incompleteDetails++;
      continue;
    }
    if (source.verified_at) verifiedCurrent++;
    else draftCurrent++;
    for (const passage of passages) {
      mapped.add(passage);
      if (source.id && selected.has(source.id)) selectedMapped.add(passage);
    }
  }

  return {
    editorial,
    missingMappings,
    staleMappings,
    incompleteDetails,
    verifiedCurrent,
    draftCurrent,
    rejected,
    eligibleFormal,
    mappedPassages: mapped.size,
    selectedMappedPassages: selectedMapped.size,
    totalPassages: currentPassages?.size ?? null,
    unmappedPassages: currentPassages ? [...currentPassages].filter((p) => !mapped.has(p)) : [],
  };
}
