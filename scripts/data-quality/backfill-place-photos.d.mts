/** Types for the place-photo backfill helpers imported by src/lib/__tests__/backfillPlacePhotos.test.ts. */
export const REJECT_TITLE: RegExp
export function norm(s: unknown): string
export function titleNames(title: string, name: string): boolean
export function photoKey(
  url: string | null | undefined,
  meta?: { source?: string; source_id?: string | number; thumbnail?: string; photographer_url?: string } | null,
): string
export const SCENIC: RegExp
export function queerEventNames(title: string, name: string): boolean
export function stripTags(s: string): string
export function photoKeys(url: string | null | undefined, meta?: Record<string, unknown> | null): string[]
