import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '@/i18n/locales/en.json';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

const h = vi.hoisted(() => ({
  friends: ['alex', 'sam'],
  hasLoaded: true,
  error: null as string | null,
  loaded: true,
  off: [] as string[],
  cooldown: 0,
  sendSOS: vi.fn(),
  refetch: vi.fn(),
  recipients: [] as string[],
  openId: null as string | null,
  navigate: vi.fn(),
}));

vi.mock('@/hooks/useSosStatus', () => ({ useOpenSos: () => h.openId }));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => h.navigate }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('@/hooks/useUserRelationships', () => ({
  useUserRelationships: () => ({
    getFriends: () => h.friends.map((id) => ({ user_id: 'me', target_user_id: id })),
    hasLoaded: h.hasLoaded,
    error: h.error,
    refetch: h.refetch,
  }),
}));
vi.mock('@/hooks/useSosContacts', () => ({
  useSosContacts: () => ({ loaded: h.loaded, reaches: (id: string) => !h.off.includes(id) }),
}));
vi.mock('@/hooks/useFriendProfiles', () => ({
  useFriendProfiles: () => [{ user_id: 'sam', display_name: 'Sam', avatar_url: null }],
}));
vi.mock('@/hooks/useSOS', () => ({
  useSOS: (ids: string[]) => {
    h.recipients = ids;
    return {
      sendSOS: h.sendSOS,
      canSend: ids.length > 0 && h.cooldown === 0,
      loading: false,
      cooldownSeconds: h.cooldown,
    };
  },
}));

import { SosSendBar } from '../SosSendBar';

const show = () =>
  render(
    <MemoryRouter>
      <SosSendBar onNavigate={vi.fn()} />
    </MemoryRouter>,
  );
const bar = () => screen.getByRole('button', { name: /^Send SOS/ });

beforeAll(async () => {
  await i18next.use(initReactI18next).init({
    lng: 'en',
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
});

beforeEach(() => {
  Object.assign(h, {
    friends: ['alex', 'sam'],
    hasLoaded: true,
    error: null,
    loaded: true,
    off: [],
    cooldown: 0,
    openId: null,
  });
  h.navigate.mockReset();
  h.sendSOS.mockReset();
  h.refetch.mockReset();
});

describe('SosSendBar', () => {
  it('asks first and sends only after the confirmation', async () => {
    show();
    expect(bar()).toHaveAccessibleName('Send SOS, Alerts 2 people');
    expect(bar()).toHaveTextContent(/^SOS$/);
    await userEvent.click(bar());
    expect(h.sendSOS).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: 'Send SOS' }));
    expect(h.sendSOS).toHaveBeenCalledTimes(1);
  });

  it('opens the page of the SOS after sending, and stays put when it was not sent', async () => {
    h.sendSOS.mockResolvedValueOnce(null).mockResolvedValueOnce('a1');
    show();
    for (const calls of [[], [['/sos/a1']]]) {
      await userEvent.click(bar());
      await userEvent.click(await screen.findByRole('button', { name: 'Send SOS' }));
      await waitFor(() => expect(h.navigate.mock.calls).toEqual(calls));
    }
  });

  it('leads back to the open SOS during the wait', () => {
    Object.assign(h, { cooldown: 272, openId: 'a1' });
    show();
    expect(screen.getByRole('link', { name: 'View your open SOS, 4:32' })).toHaveAttribute(
      'href',
      '/sos/a1',
    );
  });

  it('counts and names only the friends who are switched on', async () => {
    h.off = ['alex'];
    show();
    expect(h.recipients).toEqual(['sam']);
    expect(bar()).toHaveAccessibleName('Send SOS, Alerts 1 person');
    await userEvent.click(bar());
    expect(await screen.findByText(/This alerts Sam right away/)).toBeInTheDocument();
  });

  it('leads to the SOS contacts when everyone is switched off', () => {
    h.off = ['alex', 'sam'];
    show();
    expect(screen.getByRole('link', { name: /would reach no one/ })).toHaveAttribute(
      'href',
      '/hub/friends?tab=sos',
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('is hidden only once it is known that there are no friends', () => {
    h.friends = [];
    const { container, unmount } = show();
    expect(container).toBeEmptyDOMElement();
    unmount();
    h.hasLoaded = false;
    show();
    expect(bar()).toBeDisabled();
  });

  it('offers to load again when the friends could not be loaded', async () => {
    h.friends = [];
    h.error = 'offline';
    show();
    await userEvent.click(bar());
    expect(h.refetch).toHaveBeenCalledTimes(1);
  });

  it('stays usable while the choice is unknown, and shows the wait after sending', () => {
    h.loaded = false;
    const { unmount } = show();
    expect(bar()).toBeEnabled();
    unmount();
    h.cooldown = 272;
    show();
    expect(bar()).toBeDisabled();
    expect(bar()).toHaveTextContent('4:32');
    expect(bar()).toHaveAccessibleName('Send SOS, 4:32');
  });
});
