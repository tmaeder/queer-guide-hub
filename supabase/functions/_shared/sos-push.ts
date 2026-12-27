/**
 * The push for an SOS alert.
 *
 * A lock screen is read by whoever holds the phone, so the text says that it is
 * urgent and nothing else: no sender, no location, no "SOS". The server does not
 * know a member's language, so the text travels in both and the service worker
 * picks one; `title`/`body` are what an older service worker shows.
 */
const TEXT = {
  en: { title: 'Urgent message', body: 'Someone needs you. Open now.' },
  de: { title: 'Dringende Nachricht', body: 'Jemand braucht dich. Jetzt öffnen.' },
} as const;

export function sosPushPayload(alertId: string) {
  return {
    ...TEXT.en,
    text: TEXT,
    url: `/sos/${alertId}`,
    tag: `sos:${alertId}`,
    urgent: true,
  };
}

/** The native app shows the text as sent, so it gets both languages. */
export const SOS_NATIVE_TEXT = {
  title: `${TEXT.en.title} · ${TEXT.de.title}`,
  body: `${TEXT.en.body} ${TEXT.de.body}`,
};

/** An SOS older than this is not pushed: a late "open now" misleads. */
export const SOS_PUSH_MAX_AGE_MS = 60 * 60 * 1000;
