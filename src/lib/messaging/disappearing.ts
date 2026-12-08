/** Disappearing-message timers. Must match the CHECK on conversations.message_ttl_seconds. */
export const MESSAGE_TTL_OPTIONS = [86400, 604800, 7776000] as const;
export type MessageTtl = (typeof MESSAGE_TTL_OPTIONS)[number];

export const ttlLabelKey = (seconds: number | null | undefined) =>
  seconds === 86400
    ? { key: 'chat.disappearing.day', defaultValue: '24 hours' }
    : seconds === 604800
      ? { key: 'chat.disappearing.week', defaultValue: '7 days' }
      : seconds === 7776000
        ? { key: 'chat.disappearing.quarter', defaultValue: '90 days' }
        : { key: 'chat.disappearing.off', defaultValue: 'Off' };

/** Short badge for the header button: 24h / 7d / 90d. */
export const ttlShort = (seconds: number | null | undefined) =>
  seconds === 86400 ? '24h' : seconds === 604800 ? '7d' : seconds === 7776000 ? '90d' : '';

type Expiring = { expires_at?: string | null };

export const isExpired = (m: Expiring, now: number) =>
  !!m.expires_at && new Date(m.expires_at).getTime() <= now;

/** Milliseconds until the next message in the list expires, or null if none will. */
export function msUntilNextExpiry(list: Expiring[], now: number): number | null {
  let next: number | null = null;
  for (const m of list) {
    if (!m.expires_at) continue;
    const at = new Date(m.expires_at).getTime();
    if (at > now && (next === null || at < next)) next = at;
  }
  return next === null ? null : next - now;
}
