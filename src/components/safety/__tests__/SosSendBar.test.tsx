import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '@/i18n/locales/en.json';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

const h = vi.hoisted(() => ({
  friends: ['alex', 'sam'],
  hasLoaded: true,
  error: null as string | null,
  audience: 'all' as 'all' | 'chosen' | undefined,
  contactIds: [] as string[],
  cooldown: 0,
  sendSOS: vi.fn(),
  refetch: vi.fn(),
  recipients: [] as string[],
}));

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
  useSosContacts: () => ({ audience: h.audience, contactIds: h.contactIds }),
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
    audience: 'all',
    contactIds: [],
    cooldown: 0,
  });
  h.sendSOS.mockReset();
  h.refetch.mockReset();
});

describe('SosSendBar', () => {
  it('asks first and sends only after the confirmation', async () => {
    show();
    expect(bar()).toHaveTextContent('Alerts 2 people');
    await userEvent.click(bar());
    expect(h.sendSOS).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: 'Send SOS' }));
    expect(h.sendSOS).toHaveBeenCalledTimes(1);
  });

  it('counts and names only the chosen contacts who are still friends', async () => {
    h.audience = 'chosen';
    h.contactIds = ['sam', 'former-friend'];
    show();
    expect(h.recipients).toEqual(['sam']);
    expect(bar()).toHaveTextContent('Alerts 1 person');
    await userEvent.click(bar());
    expect(await screen.findByText(/This alerts Sam right away/)).toBeInTheDocument();
  });

  it('leads to the SOS contacts when nobody is chosen', () => {
    h.audience = 'chosen';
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
    h.audience = undefined;
    const { unmount } = show();
    expect(bar()).toBeEnabled();
    unmount();
    h.cooldown = 272;
    show();
    expect(bar()).toBeDisabled();
    expect(bar()).toHaveTextContent('4:32');
  });
});
