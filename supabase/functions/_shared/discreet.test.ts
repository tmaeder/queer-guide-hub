import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  DISCREET_PUSH,
  discreetEmail,
  discreetFrom,
  discreetPush,
  emailFor,
  isDiscreet,
  isDiscreetSettings,
} from './discreet.ts';
import { sosPushPayload } from './sos-push.ts';

const normal = {
  from: 'The Queer Guide <noreply@queer.guide>',
  subject: 'Unread message on Queer Guide',
  html: '<p>x</p>',
  text: 'x',
};

function db(row: unknown, error: unknown = null) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: () => Promise.resolve({ data: row, error }),
  };
  return { from: () => chain };
}

Deno.test('push: per-language text goes too, or the device would show it', () => {
  const p = discreetPush(sosPushPayload('a1'));
  assertEquals('text' in p, false);
  assertEquals(p.title, DISCREET_PUSH.title);
  assertEquals(p.url, '/sos/a1');
});

Deno.test('push: title and body are replaced, url and tag kept', () => {
  const p = discreetPush({ title: 'Alex', body: 'see you at the sauna', url: '/messages?c=1', tag: 'dm:1' });
  assertEquals(p, { title: DISCREET_PUSH.title, body: DISCREET_PUSH.body, url: '/messages?c=1', tag: 'dm:1' });
});

Deno.test('setting: only an explicit true counts', () => {
  assertEquals(isDiscreetSettings({ discreet_notifications: true }), true);
  assertEquals(isDiscreetSettings({ discreet_notifications: 'true' }), false);
  assertEquals(isDiscreetSettings({}), false);
  assertEquals(isDiscreetSettings(null), false);
});

Deno.test('isDiscreet fails closed when the profile cannot be read', async () => {
  assertEquals(await isDiscreet(db(null, { message: 'boom' }), 'u'), true);
  assertEquals(await isDiscreet(db({ privacy_settings: { discreet_notifications: true } }), 'u'), true);
  assertEquals(await isDiscreet(db({ privacy_settings: {} }), 'u'), false);
});

Deno.test('sender: neutral name, configured domain or queer.guide', () => {
  assertEquals(discreetFrom('kampa.app'), 'Notifications <noreply@kampa.app>');
  assertEquals(discreetFrom(''), 'Notifications <noreply@queer.guide>');
  assertEquals(discreetFrom('bad domain>'), 'Notifications <noreply@queer.guide>');
});

Deno.test('email: no brand, no person, one link', () => {
  const m = discreetEmail('https://queer.guide/messages');
  for (const part of [m.subject, m.html, m.text]) {
    assertEquals(/queer guide|lgbt|message from/i.test(part), false, part);
  }
  assertStringIncludes(m.html, 'href="https://queer.guide/messages"');
});

Deno.test('emailFor: normal members get the composed mail, discreet ones the neutral one', async () => {
  assertEquals(await emailFor(db({ privacy_settings: {} }), 'u', normal, 'https://queer.guide/x'), normal);
  const d = await emailFor(db({ privacy_settings: { discreet_notifications: true } }), 'u', normal, 'https://queer.guide/x');
  assertEquals(d.subject, 'You have a new notification');
  assertEquals(d.from.startsWith('Notifications <noreply@'), true);
});
