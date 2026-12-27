/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '@/i18n/locales/en.json';

const h = vi.hoisted(() => ({
  audience: 'all' as string | null,
  contacts: [] as string[],
  fail: false,
  rpc: vi.fn(),
  toast: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => h.navigate }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: h.rpc,
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({
          data: h.audience ? { audience: h.audience } : null,
          error: h.fail ? new Error('down') : null,
        }),
        then: (done: (v: unknown) => unknown) =>
          done({ data: h.contacts.map((contact_id) => ({ contact_id })), error: null }),
      };
      void table;
      return chain;
    },
  },
}));
vi.mock('@/hooks/useUserRelationships', () => ({
  useUserRelationships: () => ({
    getFriends: () => [
      { user_id: 'me', target_user_id: 'alex' },
      { user_id: 'sam', target_user_id: 'me' },
    ],
    hasLoaded: true,
    error: null,
    refetch: vi.fn(),
  }),
}));
vi.mock('@/hooks/usePageFetchers', () => ({
  fetchProfilesByUserIds: async () => [
    { user_id: 'alex', display_name: 'Alex', avatar_url: null },
    { user_id: 'sam', display_name: 'Sam', avatar_url: null },
  ],
}));

import { SosContactToggle } from '../SosContactToggle';
import { SosContactsSettings } from '@/components/profile/settings/SosContactsSettings';
import { useSosContacts, useSosFriendPrompt } from '@/hooks/useSosContacts';

// Real English strings, so a wrong key or placeholder fails here.
void i18n.use(initReactI18next).init({
  lng: 'en',
  resources: { en: { translation: en } },
  interpolation: { escapeValue: false },
});

const show = (ui: ReactNode) =>
  render(
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        {ui}
      </QueryClientProvider>
    </MemoryRouter>,
  );

beforeEach(() => {
  h.audience = 'all';
  h.contacts = [];
  h.fail = false;
  h.toast.mockReset();
  h.navigate.mockReset();
  h.rpc.mockReset().mockResolvedValue({ error: null });
});

describe('SosContactToggle', () => {
  it('asks before the first choice narrows the SOS from all friends', async () => {
    show(<SosContactToggle userId="alex" name="Alex" />);
    fireEvent.click(await screen.findByRole('button', { name: 'SOS contact: Alex' }));
    expect(h.rpc).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Only chosen people' }));
    await waitFor(() =>
      expect(h.rpc).toHaveBeenCalledWith('sos_contact_set', { p_contact: 'alex', p_on: true }),
    );
  });

  it('switches a chosen person off directly', async () => {
    h.audience = 'chosen';
    h.contacts = ['alex'];
    show(<SosContactToggle userId="alex" name="Alex" />);
    const button = await screen.findByRole('button', { name: 'SOS contact: Alex' });
    expect(button.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(button);
    await waitFor(() =>
      expect(h.rpc).toHaveBeenCalledWith('sos_contact_set', { p_contact: 'alex', p_on: false }),
    );
  });
});

describe('SosContactsSettings', () => {
  it('starts at all friends and can switch to chosen people', async () => {
    h.audience = null;
    show(<SosContactsSettings />);
    const all = await screen.findByRole('radio', { name: 'All friends (2)' });
    expect((all as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole('switch')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Only chosen people (0)' }));
    await waitFor(() =>
      expect(h.rpc).toHaveBeenCalledWith('sos_audience_set', { p_audience: 'chosen' }),
    );
  });

  it('lists every friend, chosen first', async () => {
    h.audience = 'chosen';
    h.contacts = ['sam'];
    show(<SosContactsSettings />);
    await screen.findByRole('switch', { name: 'SOS contact: Alex' });
    const rows = screen.getAllByRole('listitem');
    expect(within(rows[0]).getByText('Sam')).toBeTruthy();
    expect(within(rows[1]).getByText('Alex')).toBeTruthy();
  });

  it('warns when nobody is chosen', async () => {
    h.audience = 'chosen';
    show(<SosContactsSettings />);
    expect(await screen.findByText(/would reach no one/)).toBeTruthy();
  });

  it('shows an error, never "all friends", when the choice cannot be loaded', async () => {
    h.fail = true;
    show(<SosContactsSettings />);
    expect(await screen.findByText('Could not load your SOS contacts.')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
  });
});

describe('useSosFriendPrompt', () => {
  function Prompt({ when }: { when: 'accepted' | 'requested' }) {
    const prompt = useSosFriendPrompt();
    const { audience } = useSosContacts();
    return audience ? <button onClick={() => prompt('alex', when)}>go</button> : null;
  }

  it('offers to add a new friend, and adds them on yes', async () => {
    h.audience = 'chosen';
    show(<Prompt when="accepted" />);
    fireEvent.click(await screen.findByText('go'));
    h.toast.mock.calls[0][0].action.onClick();
    await waitFor(() =>
      expect(h.rpc).toHaveBeenCalledWith('sos_contact_set', { p_contact: 'alex', p_on: true }),
    );
  });

  it('while everyone is alerted, it says so and only links to the settings', async () => {
    show(<Prompt when="accepted" />);
    fireEvent.click(await screen.findByText('go'));
    h.toast.mock.calls[0][0].action.onClick();
    expect(h.navigate).toHaveBeenCalledWith('/settings/security?field=sos');
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('stays quiet about a sent request while everyone is alerted', async () => {
    show(<Prompt when="requested" />);
    fireEvent.click(await screen.findByText('go'));
    expect(h.toast).not.toHaveBeenCalled();
  });
});
