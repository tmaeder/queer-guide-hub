/** @vitest-environment jsdom */
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '@/i18n/locales/en.json';

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  locate: vi.fn(),
  friends: ['alex', 'sam'],
  off: [] as string[],
}));
vi.mock('@/hooks/useSosStatus', () => ({ useOpenSos: () => null }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: h.rpc } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('@/hooks/useProfile', () => ({
  useProfile: () => ({ profile: { display_name: 'Robin' } }),
}));
vi.mock('@/hooks/useUserRelationships', () => ({
  useUserRelationships: () => ({
    getFriends: () => h.friends.map((id) => ({ user_id: 'me', target_user_id: id })),
    hasLoaded: true,
    error: null,
  }),
}));
vi.mock('@/hooks/useSosContacts', () => ({
  useSosContacts: () => ({ loaded: true, reaches: (id: string) => !h.off.includes(id) }),
}));
vi.mock('@/hooks/useFriendProfiles', () => ({
  useFriendProfiles: () => [{ user_id: 'sam', display_name: 'Sam', avatar_url: null }],
}));

import { SosQuickGuide } from '../SosQuickGuide';

void i18n.use(initReactI18next).init({
  lng: 'en',
  resources: { en: { translation: en } },
  interpolation: { escapeValue: false },
});

const show = () =>
  render(
    <MemoryRouter>
      <SosQuickGuide />
    </MemoryRouter>,
  );
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  h.rpc.mockReset();
  h.locate.mockReset();
  h.friends = ['alex', 'sam'];
  h.off = [];
  localStorage.clear();
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: h.locate },
  });
});

it('walks through an SOS and sends nothing', async () => {
  h.off = ['alex'];
  show();
  await press('Practice SOS');
  expect(screen.getByRole('heading', { name: 'Tap SOS' })).toHaveFocus();
  await press('SOS');
  // The same sentence the real confirmation shows, and still marked as practice.
  expect(screen.getByText(/This alerts Sam right away/)).toBeInTheDocument();
  expect(screen.getByText('Practice. Nothing is sent.')).toBeInTheDocument();
  await press('Send SOS');
  expect(screen.getByRole('heading', { name: 'Done. Nobody was alerted.' })).toHaveFocus();
  expect(screen.getByText('Robin needs help')).toBeInTheDocument();
  expect(h.rpc).not.toHaveBeenCalled();
  expect(h.locate).not.toHaveBeenCalled();
  // A practice run must not start the 5-minute wait of a real SOS.
  expect(localStorage.getItem('sos_last_sent')).toBeNull();
});

it('starts from the first step each time it is opened', async () => {
  show();
  await press('Practice SOS');
  await press('SOS');
  await press('Cancel');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await press('Practice SOS');
  expect(screen.getByRole('heading', { name: 'Tap SOS' })).toBeInTheDocument();
});

it('offers no practice when an SOS would reach nobody', () => {
  h.off = ['alex', 'sam'];
  show();
  expect(screen.getByText('Choose')).toBeInTheDocument();
  expect(screen.queryByRole('button')).toBeNull();
});
