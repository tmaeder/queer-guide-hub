import type { TFunction } from 'i18next';

interface Text {
  title: string;
  preview: string;
}

/** `name` is the name in the title, `contact` the one in the line below it. */
type Translate = (t: TFunction, names: { name: string; contact: string }, preview: string) => Text;

const spokeBy: Translate = (t, names) => ({
  title: '',
  preview: t('sos.status.spokeBy', {
    ...names,
    defaultValue: '{{contact}} spoke with {{name}}',
  }),
});

/** The English sentences the database writes, and the person's name in them. */
const SENTENCES: [subtype: string, title: RegExp, translate: Translate][] = [
  [
    'sos',
    /^(.*) still needs help$/s,
    (t, names, preview) => ({
      ...spokeBy(t, names, preview),
      title: t('sos.inbox.stillNeeds', {
        name: names.name,
        defaultValue: '{{name}} still needs help',
      }),
    }),
  ],
  [
    'sos',
    /^(.*) needs help$/s,
    (t, { name }, preview) => ({
      title: t('sos.alert.needsHelp', { name, defaultValue: '{{name}} needs help' }),
      preview: preview.includes('location')
        ? t('sos.inbox.withLocation', 'Sent an SOS with their location. Open it now.')
        : t('sos.inbox.noLocation', 'Sent an SOS. Open it now.'),
    }),
  ],
  [
    'sos',
    /^(.*) says they are okay$/s,
    (t, { name }) => ({
      title: t('sos.status.saysOk', { name, defaultValue: '{{name}} says: I am okay' }),
      preview: t('sos.status.speakBody', {
        name,
        defaultValue: 'The SOS stays open until someone has spoken with {{name}}.',
      }),
    }),
  ],
  [
    'sos',
    /^(.*) is getting in touch with you$/s,
    (t, { name }) => ({
      title: t('sos.status.contactYou', {
        contact: name,
        defaultValue: '{{contact}} is getting in touch with you',
      }),
      preview: t('sos.status.answer', 'Please answer the phone.'),
    }),
  ],
  [
    'sos',
    /^Nobody has spoken with (.*) yet$/s,
    (t, { name }) => ({
      title: t('sos.inbox.nobodyYet', {
        name,
        defaultValue: 'Nobody has spoken with {{name}} yet',
      }),
      preview: t('sos.inbox.nobodyBody', 'The SOS is still open. Please get in touch.'),
    }),
  ],
  [
    'sos',
    /^All clear for (.*)$/s,
    (t, names, preview) => ({
      ...spokeBy(t, names, preview),
      title: t('sos.status.clear', { name: names.name, defaultValue: 'All clear for {{name}}' }),
    }),
  ],
  [
    'sos',
    /^Your SOS has ended()$/,
    (t, { contact }) => ({
      title: t('sos.status.endedMine', 'Your SOS has ended'),
      preview: t('sos.status.spokeYou', {
        contact,
        defaultValue: '{{contact}} spoke with you',
      }),
    }),
  ],
  [
    'sos',
    /^Your SOS stays open()$/,
    (t, { contact }) => ({
      title: t('sos.inbox.staysOpen', 'Your SOS stays open'),
      preview: t('sos.inbox.askedAgain', {
        contact,
        defaultValue: '{{contact}} asked the others for help again',
      }),
    }),
  ],
  [
    'sos_contact',
    /^(.*) chose you as an SOS contact$/s,
    (t, { name }) => ({
      title: t('sos.inbox.chosen', {
        name,
        defaultValue: '{{name}} chose you as an SOS contact',
      }),
      preview: t('sos.inbox.chosenBody', 'Read what this means and how to be reachable.'),
    }),
  ],
];
const CONTACT =
  /^(.*) (?:spoke with them|confirmed that you spoke|asked the others for help again)\.$/s;

/**
 * SOS alerts in the reader's language. The database stores English because it
 * does not know a member's language; anything it writes differently is shown
 * as stored.
 */
export function localizeSosItem<T extends { subtype: string; title: string; preview: string }>(
  item: T,
  t: TFunction,
): T {
  const someone = t('sos.status.someone', 'Someone');
  const known = (name: string | undefined) => (!name || /^someone$/i.test(name) ? someone : name);
  for (const [subtype, pattern, translate] of SENTENCES) {
    const match = item.subtype === subtype ? pattern.exec(item.title) : null;
    if (!match) continue;
    const names = { name: known(match[1]), contact: known(CONTACT.exec(item.preview)?.[1]) };
    return { ...item, ...translate(t, names, item.preview) };
  }
  return item;
}
