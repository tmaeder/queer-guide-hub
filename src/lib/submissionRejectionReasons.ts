/**
 * Submitter-facing wording for the validator codes that reject a community
 * submission. The admin registry (`pipeline_explanations`) is written for
 * operators, so its title is only the fallback for a code not listed here.
 */
const REASONS: Record<string, string> = {
  E_NO_LOCATION: 'No location was given. Add a venue, an address or a city.',
  E_MISSING_START_DATE: 'No start date was given.',
  E_TITLE_TOO_SHORT: 'The title is too short.',
  E_ENTITY_TYPE_MISMATCH: 'This does not look like the type you submitted it as.',
};

export interface RejectionReasonRow {
  code: string;
  title: string | null;
}

/** One line per failed check, in the order the validator reported them. */
export function describeRejection(rows: RejectionReasonRow[]): string[] {
  const out: string[] = [];
  for (const r of rows) {
    const line = REASONS[r.code] ?? (r.title ? `${r.title}.` : 'It failed an automatic check.');
    if (!out.includes(line)) out.push(line);
  }
  return out;
}
