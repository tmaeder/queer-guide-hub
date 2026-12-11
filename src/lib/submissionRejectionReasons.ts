import type { TFunction } from 'i18next';

/**
 * Submitter-facing wording for the validator codes that reject a community
 * submission, from `profile.submissions.reasons.<CODE>` in the locale files.
 * The admin registry title (`pipeline_explanations`) is English operator text,
 * so it is only used for an unlisted code in English; every other language
 * gets the generic line.
 */
export interface RejectionReasonRow {
  code: string;
  title: string | null;
}

/** One line per failed check, in the order the validator reported them. */
export function describeRejection(
  rows: RejectionReasonRow[],
  t: TFunction,
  language: string,
): string[] {
  const out: string[] = [];
  for (const r of rows) {
    const known = t(`profile.submissions.reasons.${r.code}`, { defaultValue: '' });
    const line =
      known ||
      (language.startsWith('en') && r.title
        ? `${r.title}.`
        : t('profile.submissions.reasons.generic'));
    if (!out.includes(line)) out.push(line);
  }
  return out;
}
