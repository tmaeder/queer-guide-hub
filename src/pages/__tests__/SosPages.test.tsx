/** @vitest-environment jsdom */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import de from '@/i18n/locales/de.json';
import en from '@/i18n/locales/en.json';

const h = vi.hoisted(() => ({
  alert: null as unknown,
  notices: [{ id: 'n1' }],
  markRead: vi.fn(),
  status: null as unknown,
  rpc: vi.fn(),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('@/hooks/useMeta', () => ({ useMeta: vi.fn() }));
vi.mock('@/hooks/useGeoCountry', () => ({ useGeoCountry: () => ({ country: 'DE' }) }));
vi.mock('@/hooks/usePushSubscription', () => ({
  usePushSubscription: () => ({ supported: true, subscribed: false, subscribe: vi.fn() }),
}));
vi.mock('@/hooks/useInboxAlertActions', () => ({
  useMarkAlertRead: () => ({ mutate: h.markRead }),
}));
vi.mock('@/hooks/usePageFetchers', () => ({
  fetchProfilesByUserIds: async () => [{ display_name: 'Robin' }],
}));
vi.mock('@/components/messaging/StartConversationButton', () => ({
  StartConversationButton: () => <button>message</button>,
}));
vi.mock('@/components/map/EntityMap', () => ({ EntityMap: () => <div data-testid="map" /> }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: async (fn: string, args: object) => {
      if (fn === 'sos_status') return { data: h.status, error: null };
      h.rpc(fn, args);
      return { data: null, error: null };
    },
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: h.alert, error: null }),
        then: (done: (v: unknown) => unknown) =>
          Promise.resolve(done({ data: table === 'notifications' ? h.notices : [] })),
      };
      return chain;
    },
  },
}));

import SosAlertPage from '../SosAlertPage';
import SosGuide from '../SosGuide';
import { localizeSosItem } from '@/lib/sosInboxText';

void i18n.use(initReactI18next).init({
  lng: 'en',
  resources: { en: { translation: en }, de: { translation: de } },
  interpolation: { escapeValue: false },
});

const show = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={new QueryClient()}>
        <Routes>
          <Route path="/sos" element={<SosGuide />} />
          <Route path="/sos/:alertId" element={<SosAlertPage />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
const alert = { id: 'a1', sender_id: 'robin', created_at: '2026-12-27T20:00:00Z' };

beforeEach(async () => {
  h.markRead.mockReset();
  h.rpc.mockReset();
  h.status = null;
  await i18n.changeLanguage('en');
});

describe('/sos/:alertId', () => {
  it('shows who, the coordinates as text, the map and directions, and marks it read', async () => {
    h.alert = { ...alert, lat: 52.52, lng: 13.405, accuracy: 24.6 };
    show('/sos/a1');
    expect(await screen.findByRole('heading', { name: 'Robin needs help' })).toBeTruthy();
    expect(screen.getByText('52.52000, 13.40500')).toBeTruthy();
    expect(screen.getByText('Accurate to about 25 m')).toBeTruthy();
    expect(screen.getByTestId('map')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Directions in Google Maps' }).getAttribute('href'),
    ).toContain('destination=52.52,13.405');
    await waitFor(() =>
      expect(h.markRead).toHaveBeenCalledWith(expect.objectContaining({ id: 'notif_n1' })),
    );
  });

  it('treats a position on the equator as a position', async () => {
    h.alert = { ...alert, lat: 0, lng: 0, accuracy: null };
    show('/sos/a1');
    expect(await screen.findByTestId('map')).toBeTruthy();
  });

  it('says so when no location was shared', async () => {
    h.alert = { ...alert, lat: null, lng: null, accuracy: null };
    show('/sos/a1');
    expect(await screen.findByText('No location was shared with this SOS.')).toBeTruthy();
    expect(screen.queryByTestId('map')).toBeNull();
  });

  it('says so when the location has been deleted', async () => {
    h.alert = { ...alert, lat: null, lng: null, location_deleted_at: '2027-01-03T20:00:00Z' };
    show('/sos/a1');
    expect(await screen.findByText('The location was deleted after 7 days.')).toBeTruthy();
  });

  it('gives nothing away about an alert that is not for this member', async () => {
    h.alert = null;
    show('/sos/a1');
    expect(await screen.findByText('This SOS is not available to you.')).toBeTruthy();
    expect(h.markRead).not.toHaveBeenCalled();
  });
});

describe('the all clear', () => {
  const now = new Date().toISOString();
  const open = {
    can_act: true,
    ok_at: null,
    contact_at: null,
    contact_me: false,
    contact_name: null,
    spoke_at: null,
    spoke_ok: null,
    spoke_me: false,
    spoke_name: null,
    resolved_at: null,
    people: null,
  };
  const press = async (name: string) =>
    fireEvent.click(await screen.findByRole('button', { name }));
  const see = (status: object, from = 'robin') => {
    h.alert = { ...alert, sender_id: from, lat: 52.5, lng: 13.4, accuracy: 9 };
    h.status = { ...open, ...status };
    show('/sos/a1');
  };

  it('lets a contact say that they are getting in touch', async () => {
    see({});
    expect(await screen.findByText('Nobody yet.')).toBeTruthy();
    await press('I will get in touch with Robin');
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('sos_take_contact', { p_alert: 'a1' }));
  });

  it.each([
    ['All good', true],
    ['Still needs help', false],
  ])('asks how they are before "%s" is saved', async (answer, ok) => {
    see({ ok_at: now, contact_me: true, contact_at: now });
    expect(await screen.findByRole('heading', { name: 'Robin says: I am okay' })).toBeTruthy();
    await press('I have spoken with Robin');
    expect(await screen.findByText(/really spoken with Robin/)).toBeTruthy();
    // Neither answer is preselected.
    expect(document.activeElement?.tagName).not.toBe('BUTTON');
    expect(h.rpc).not.toHaveBeenCalled();
    await press(answer);
    await waitFor(() =>
      expect(h.rpc).toHaveBeenCalledWith('sos_confirm_talk', { p_alert: 'a1', p_ok: ok }),
    );
  });

  it('a contact who did not take it can still confirm a conversation', async () => {
    see({ contact_at: now, contact_name: 'Kira' });
    expect(await screen.findByText('Kira is getting in touch with Robin')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'I have spoken with Robin' })).toBeTruthy();
  });

  it('the sender sees who was alerted and can say that they are okay', async () => {
    see({ people: ['Kira', null], contact_at: now, contact_name: 'Kira' }, 'me');
    expect(await screen.findByText('2 people alerted')).toBeTruthy();
    expect(screen.getByText('Kira and Someone')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /spoken/ })).toBeNull();
    await press('I am okay');
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('sos_report_ok', { p_alert: 'a1' }));
  });

  it('"I am okay" keeps the SOS open until the conversation', async () => {
    see({ people: ['Kira'], ok_at: now }, 'me');
    expect(await screen.findByText('Still open: the conversation')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'I am okay' })).toBeNull();
    expect(screen.getByTestId('map')).toBeTruthy();
  });

  it('shows the outcome and no location once it has ended', async () => {
    see({ can_act: false, resolved_at: now, spoke_ok: true, spoke_name: 'Kira' });
    expect(await screen.findByRole('heading', { name: 'All clear for Robin' })).toBeTruthy();
    expect(screen.getByText('Kira spoke with Robin')).toBeTruthy();
    expect(screen.getByText('Deleted with the all clear.')).toBeTruthy();
    expect(screen.queryByTestId('map')).toBeNull();
    expect(screen.queryByRole('button', { name: /spoken|get in touch/ })).toBeNull();
  });
});

describe('/sos', () => {
  it('follows the interface language and can be switched', async () => {
    await i18n.changeLanguage('de');
    show('/sos');
    expect(screen.getByRole('heading', { level: 1, name: 'So funktioniert SOS' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(screen.getByRole('heading', { level: 1, name: 'How SOS works' })).toBeTruthy();
  });

  it('puts the contact part first for someone who was just chosen', () => {
    show('/sos?for=contact');
    const parts = screen.getAllByRole('heading', { level: 2 }).map((x) => x.textContent);
    expect(parts.indexOf('If someone chose you')).toBeLessThan(parts.indexOf('Sending an SOS'));
    expect(screen.getByRole('button', { name: 'Turn on' })).toBeTruthy();
  });
});

describe('inbox text', () => {
  const t = i18n.getFixedT('de');
  it('is translated around the name', () => {
    expect(
      localizeSosItem(
        { subtype: 'sos', title: 'Robin needs help', preview: 'Sent an SOS with their location.' },
        t,
      ),
    ).toMatchObject({ title: 'Robin braucht Hilfe', preview: expect.stringContaining('Standort') });
    expect(
      localizeSosItem(
        { subtype: 'sos_contact', title: 'Robin chose you as an SOS contact', preview: 'x' },
        t,
      ).title,
    ).toBe('Robin hat dich als SOS-Kontakt ausgewählt');
  });
  it.each([
    ['Robin says they are okay', 'Please speak with each other.', 'Robin meldet: Mir geht es gut'],
    ['Kira is getting in touch with you', 'Please answer.', 'Kira meldet sich bei dir'],
    ['Nobody has spoken with Robin yet', 'x', 'Noch niemand hat mit Robin gesprochen'],
    [
      'Robin still needs help',
      'Kira spoke with them.',
      'Robin braucht noch Hilfe',
      'Kira hat mit Robin gesprochen',
    ],
    [
      'All clear for Robin',
      'Kira spoke with them.',
      'Entwarnung für Robin',
      'Kira hat mit Robin gesprochen',
    ],
    [
      'All clear for someone',
      'Someone spoke with them.',
      'Entwarnung für Jemand',
      'Jemand hat mit Jemand gesprochen',
    ],
    [
      'Your SOS has ended',
      'Kira confirmed that you spoke.',
      'Dein SOS ist beendet',
      'Kira hat mit dir gesprochen',
    ],
    [
      'Your SOS stays open',
      'Kira asked the others for help again.',
      'Dein SOS bleibt offen',
      'Kira hat die anderen noch einmal um Hilfe gebeten',
    ],
  ])('translates "%s"', (title, preview, german, line?: string) => {
    const shown = localizeSosItem({ subtype: 'sos', title, preview }, t);
    expect(shown.title).toBe(german);
    if (line) expect(shown.preview).toBe(line);
  });
  it('knows every title the database writes', () => {
    const dir = resolve(process.cwd(), 'supabase/migrations');
    const sql = readFileSync(
      resolve(
        dir,
        readdirSync(dir).find((f) => f.endsWith('_sos_all_clear.sql'))!,
      ),
      'utf8',
    );
    const calls = [...sql.matchAll(/perform api_private\.sos_notice\(([\s\S]*?)\)(?:;|\n +from)/g)];
    expect(calls).toHaveLength(7);
    for (const call of calls) {
      const written = call[1]
        .replace(/coalesce\(api_private\.sos_name\(.*?\), '[Ss]omeone'\)/g, "'Robin'")
        .replace(/' \|\| '/g, '');
      const [title, preview] = [...written.matchAll(/'([^']+)'/g)].map((m) => m[1]);
      const shown = localizeSosItem({ subtype: 'sos', title, preview }, t);
      expect(shown.title, title).not.toBe(title);
      expect(shown.preview, preview).not.toBe(preview);
      if (/^Robin|confirmed|asked/.test(preview)) expect(shown.preview).toContain('Robin');
    }
  });
  it('leaves other alerts alone', () => {
    const item = { subtype: 'wave', title: 'Robin needs help', preview: '' };
    expect(localizeSosItem(item, t)).toBe(item);
  });
});
