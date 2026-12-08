/**
 * Safety-number QR codes. The 60-digit safety number is the same on both
 * people's screens (crypto.ts sorts the halves by user id), so one person scans
 * the other's code and the app compares it with the number it computed itself.
 * The payload carries no secret: it is the number already shown as text.
 */
const PREFIX = 'qg-sn:1:';

/** The QR payload for a safety number ("12345 67890 …"). */
export function safetyQrPayload(safetyNumber: string): string {
  return PREFIX + safetyNumber.replace(/\s+/g, '');
}

/** Digits from a scanned payload, or null when it is not one of our codes. */
export function parseSafetyQr(text: string): string | null {
  const t = text.trim();
  if (!t.startsWith(PREFIX)) return null;
  const digits = t.slice(PREFIX.length);
  return /^\d{60}$/.test(digits) ? digits : null;
}

export type SafetyScanResult = 'match' | 'mismatch' | 'invalid';

/** Compare a scanned payload with the number this browser computed. */
export function compareSafetyQr(scanned: string, expected: string): SafetyScanResult {
  const digits = parseSafetyQr(scanned);
  if (!digits) return 'invalid';
  return digits === expected.replace(/\s+/g, '') ? 'match' : 'mismatch';
}
