/** @vitest-environment jsdom */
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
  it('leaves other alerts alone', () => {
    const item = { subtype: 'wave', title: 'Robin needs help', preview: '' };
    expect(localizeSosItem(item, t)).toBe(item);
  });
});
