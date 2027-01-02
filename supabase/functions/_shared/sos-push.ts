interface PushText {
  title: string;
  body: string;
}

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

/** News about an SOS that does not call for help: "I am okay", or the all clear. */
const UPDATE_TEXT = {
  en: { title: 'Urgent message', body: 'There is an update. Open now.' },
  de: { title: 'Dringende Nachricht', body: 'Es gibt Neuigkeiten. Jetzt öffnen.' },
} as const;

/** What can happen after an SOS was sent; see *_sos_all_clear.sql. */
export const SOS_EVENTS = ['ok', 'help', 'reminder', 'resolved'] as const;
export type SosEvent = (typeof SOS_EVENTS)[number];

export function sosPushPayload(alertId: string, event?: SosEvent) {
  const update = event === 'ok' || event === 'resolved';
  const text = update ? UPDATE_TEXT : TEXT;
  return {
    ...text.en,
    text,
    url: `/sos/${alertId}`,
    tag: `sos:${alertId}`,
    urgent: event !== 'resolved',
  };
}

/** The native app shows the text as sent, so it gets both languages. */
export function sosNativeText(text: Record<string, PushText>): PushText {
  return {
    title: `${text.en.title} · ${text.de.title}`,
    body: `${text.en.body} ${text.de.body}`,
  };
}

/** An SOS older than this is not pushed: a late "open now" misleads. */
export const SOS_PUSH_MAX_AGE_MS = 60 * 60 * 1000;
