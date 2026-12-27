import type { TFunction } from 'i18next';

/** The English sentences the database writes after the person's name. */
const NEEDS_HELP = ' needs help';
const CHOSE_YOU = ' chose you as an SOS contact';

/**
 * SOS alerts in the reader's language. The database stores English because it
 * does not know a member's language; anything it writes differently is shown
 * as stored.
 */
export function localizeSosItem<T extends { subtype: string; title: string; preview: string }>(
  item: T,
  t: TFunction,
): T {
  if (item.subtype === 'sos' && item.title.endsWith(NEEDS_HELP)) {
    return {
      ...item,
      title: t('sos.alert.needsHelp', {
        name: item.title.slice(0, -NEEDS_HELP.length),
        defaultValue: '{{name}} needs help',
      }),
      preview: item.preview.includes('location')
        ? t('sos.inbox.withLocation', 'Sent an SOS with their location. Open it now.')
        : t('sos.inbox.noLocation', 'Sent an SOS. Open it now.'),
    };
  }
  if (item.subtype === 'sos_contact' && item.title.endsWith(CHOSE_YOU)) {
    return {
      ...item,
      title: t('sos.inbox.chosen', {
        name: item.title.slice(0, -CHOSE_YOU.length),
        defaultValue: '{{name}} chose you as an SOS contact',
      }),
      preview: t('sos.inbox.chosenBody', 'Read what this means and how to be reachable.'),
    };
  }
  return item;
}
