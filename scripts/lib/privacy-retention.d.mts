// Types for ./privacy-retention.mjs, so src/ tests can import it under strict TS.
export const RETENTION_RULES: ReadonlyArray<readonly [key: string, days: number, label: string]>;

export function privacyRetentionProblems(
  signals: Record<string, unknown> | null | undefined,
  now?: number,
): string[];
