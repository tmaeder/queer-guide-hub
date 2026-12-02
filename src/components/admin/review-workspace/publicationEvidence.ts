/**
 * Per-field source evidence for a person up for publication.
 *
 * The database publishes a person only when every field it checks carries a
 * verified claim for the exact current value. `personality-source-verify` writes
 * those claims as PENDING (a machine may not verify); approving the case promotes
 * them. So a field counts here when it has a verified claim, or a machine-grounded
 * pending claim, for its current value. The quotes come from
 * enrichment_status.personality_source_verify.fields.
 */
export const MACHINE_REVIEWER = 'machine:personality-source-verify';
const CORE = ['description', 'lgbti_details', 'lgbti_connection'] as const;
const OPTIONAL = ['bio', 'profession', 'pronouns'] as const;
const NEEDS_ENGLISH = new Set(['description', 'lgbti_details', 'bio']);

export interface ClaimRow {
  field_name: string;
  verification_status: string;
  verified_value: string | null;
  verified_source_url: string | null;
  verified_language: string | null;
  reviewed_by: string | null;
}
export interface FieldEvidence {
  field: string;
  status: 'verified' | 'grounded' | 'missing';
  url: string | null;
  quotes: string[];
}

export function publicationEvidence(
  record: Record<string, unknown>,
  claims: ClaimRow[] = [],
): FieldEvidence[] {
  const machine = ((record.enrichment_status as Record<string, unknown> | null)
    ?.personality_source_verify ?? {}) as {
    fields?: Record<string, { value?: string; quotes?: unknown; url?: string }>;
  };
  const fields = [...CORE, ...OPTIONAL.filter((f) => String(record[f] ?? '').trim() !== '')];
  return fields.map((field) => {
    const value = record[field] == null ? null : String(record[field]);
    const match = claims.filter((c) => c.field_name === field && c.verified_value === value);
    const verified = match.find(
      (c) =>
        c.verification_status === 'verified' &&
        (!NEEDS_ENGLISH.has(field) || c.verified_language === 'en'),
    );
    const grounded = match.find(
      (c) => c.verification_status === 'pending' && c.reviewed_by === MACHINE_REVIEWER,
    );
    const note = machine.fields?.[field];
    const quotes =
      note && note.value === value && Array.isArray(note.quotes) ? note.quotes.map(String) : [];
    if (verified) return { field, status: 'verified', url: verified.verified_source_url, quotes };
    if (grounded) return { field, status: 'grounded', url: grounded.verified_source_url, quotes };
    return { field, status: 'missing', url: null, quotes: [] };
  });
}
