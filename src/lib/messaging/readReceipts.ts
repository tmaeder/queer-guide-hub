/**
 * Read receipts are on unless privacy_settings.read_receipts is exactly false.
 * Mirrors public.read_receipts_enabled() in the database, which decides what
 * other participants are sent; this decides what the member is shown.
 */
export function readReceiptsEnabled(privacySettings: unknown): boolean {
  if (!privacySettings || typeof privacySettings !== 'object' || Array.isArray(privacySettings)) {
    return true;
  }
  return (privacySettings as Record<string, unknown>).read_receipts !== false;
}
