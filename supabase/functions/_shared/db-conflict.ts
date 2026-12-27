/**
 * "Someone else changed this" from a database function. PT409 is the current code; 40001 was used
 * before 2026-12-27 and made PostgREST repeat the call without end.
 */
export const isDbConflict = (error?: { code?: string } | null): boolean =>
  error?.code === "PT409" || error?.code === "40001";
