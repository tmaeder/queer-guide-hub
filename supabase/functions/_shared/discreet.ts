/**
 * Discreet notifications (profiles.privacy_settings.discreet_notifications).
 *
 * A member who turns this on gets notifications that say nothing about who or
 * what: no sender name, no message text, no brand in the inbox. The lock screen
 * and the inbox list are what a family member, partner or border officer sees.
 */

// The caller's Supabase client. This module stays SDK-import-free, so the
// client is untyped here; the one query below is the whole contract.
// deno-lint-ignore no-explicit-any
type Db = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

export const DISCREET_PUSH = {
  title: 'New notification',
  body: 'Open the app to read it.',
} as const;

/**
 * Replace the visible text of a push; url and tag are kept (not shown). `text`
 * holds the same words per language, and the service worker prefers it, so it goes.
 */
export function discreetPush<T extends { title: string; body: string }>(payload: T): T {
  const { text: _text, ...rest } = payload as T & { text?: unknown };
  return { ...rest, title: DISCREET_PUSH.title, body: DISCREET_PUSH.body } as unknown as T;
}

/** The neutral sender. `domain` is a second domain onboarded to Email Sending. */
export function discreetFrom(domain?: string | null): string {
  const d = (domain ?? '').trim().toLowerCase();
  return `Notifications <noreply@${/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) ? d : 'queer.guide'}>`;
}

/** A neutral email: no brand in subject or body, one link to open the app. */
export function discreetEmail(actionUrl: string): { subject: string; html: string; text: string } {
  return {
    subject: 'You have a new notification',
    html:
      `<p>You have a new notification. Sign in to see it.</p>` +
      `<p><a href="${actionUrl.replace(/"/g, '&quot;')}">Open</a></p>`,
    text: `You have a new notification. Sign in to see it: ${actionUrl}`,
  };
}

export function isDiscreetSettings(privacySettings: unknown): boolean {
  return (
    !!privacySettings &&
    typeof privacySettings === 'object' &&
    (privacySettings as Record<string, unknown>).discreet_notifications === true
  );
}

/** Fails closed: if the setting cannot be read, treat the member as discreet. */
export async function isDiscreet(db: Db, userId: string): Promise<boolean> {
  const { data, error } = await db
    .from('profiles')
    .select('privacy_settings')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) return true;
  return isDiscreetSettings(data?.privacy_settings);
}

interface EmailParts {
  from: string;
  subject: string;
  html: string;
  text: string;
}

/**
 * The email a member should get: `normal` as composed, or the neutral version
 * when they turned discreet notifications on. `actionUrl` is where "Open" goes.
 */
export async function emailFor(
  db: Db,
  userId: string,
  normal: EmailParts,
  actionUrl: string,
): Promise<EmailParts> {
  if (!(await isDiscreet(db, userId))) return normal;
  return { from: discreetFrom(Deno.env.get('DISCREET_SENDER_DOMAIN')), ...discreetEmail(actionUrl) };
}
