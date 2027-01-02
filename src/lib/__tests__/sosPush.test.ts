import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { sosPushPayload } from '../../../supabase/functions/_shared/sos-push';

const sw = readFileSync('public/sw.js', 'utf8');
const handler = sw.slice(
  sw.indexOf("self.addEventListener('push'"),
  sw.indexOf('// Handle notification clicks'),
);

/** Runs the real push handler and returns what it would show. */
function shown(payload: unknown, language: string) {
  const showNotification = vi.fn();
  let push: (e: unknown) => void = () => {};
  const self = {
    navigator: { language },
    registration: { showNotification },
    addEventListener: (_: string, fn: typeof push) => (push = fn),
  };
  runInNewContext(handler, { self });
  push({ data: { json: () => JSON.parse(JSON.stringify(payload)) }, waitUntil: () => {} });
  const [title, options] = showNotification.mock.calls[0];
  return { title, ...options } as Record<string, unknown> & { data: { url: string } };
}

describe('SOS push', () => {
  const payload = sosPushPayload('a1');

  it.each([
    ['de-CH', 'Dringende Nachricht'],
    ['en-GB', 'Urgent message'],
    ['fr-FR', 'Urgent message'],
  ])('on a %s device is titled "%s"', (language, title) => {
    const n = shown(payload, language);
    expect(n.title).toBe(title);
    expect(n.requireInteraction).toBe(true);
    expect(n.data.url).toBe('/sos/a1');
  });

  it('never says SOS or names anyone on the lock screen', () => {
    expect(JSON.stringify(payload.text)).not.toMatch(/sos|queer|\{\{/i);
  });

  it.each([
    ['ok', 'Es gibt Neuigkeiten. Jetzt öffnen.', true],
    ['help', 'Jemand braucht dich. Jetzt öffnen.', true],
    ['reminder', 'Jemand braucht dich. Jetzt öffnen.', true],
    ['resolved', 'Es gibt Neuigkeiten. Jetzt öffnen.', false],
  ] as const)('after the SOS, "%s" says "%s" and replaces the first push', (event, body, stays) => {
    const n = shown(sosPushPayload('a1', event), 'de-DE');
    expect(n).toMatchObject({ body, tag: 'sos:a1', renotify: true, requireInteraction: stays });
    expect(JSON.stringify(sosPushPayload('a1', event).text)).not.toMatch(/sos|okay|gut|\{\{/i);
  });

  it('leaves other pushes as they were', () => {
    const n = shown({ title: 'Alex', body: 'Hi', url: '/messages', tag: 'dm:1' }, 'de-DE');
    expect(n).toMatchObject({ title: 'Alex', body: 'Hi', requireInteraction: false });
  });
});
