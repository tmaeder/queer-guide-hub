/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '@/i18n/locales/en.json';

const h = vi.hoisted(() => ({
  audience: 'all' as string | null,
  marks: {} as Record<string, boolean>,
  fail: false,
  run: vi.fn(),
  calls: [] as string[],
  rpc: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }));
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
          done({
            data: Object.entries(h.marks).map(([contact_id, active]) => ({ contact_id, active })),
            error: null,
          }),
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
vi.mock('@/hooks/useFriendProfiles', () => ({
  useFriendProfiles: () => [
    { user_id: 'alex', display_name: 'Alex', avatar_url: null },
    { user_id: 'sam', display_name: 'Sam', avatar_url: null },
  ],
}));

import { SosContactToggle } from '../SosContactToggle';
import { SosContactsSettings } from '@/components/profile/settings/SosContactsSettings';
import { useSosAsk } from '../useSosAsk';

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
  h.marks = {};
  h.calls = [];
  h.run.mockReset().mockImplementation(async () => {
    h.calls.push('run');
    return { error: null };
  });
  h.fail = false;
  h.toast.mockReset();
  h.rpc.mockReset().mockImplementation(async (_name: string, args: { p_on: boolean }) => {
    h.calls.push(args.p_on ? 'on' : 'off');
    return { error: null };
  });
});

describe('SosContactToggle', () => {
  it('shows a friend as on by default and switches only them off', async () => {
    show(<SosContactToggle userId="alex" name="Alex" />);
    const button = await screen.findByRole('button', { name: 'SOS contact: Alex' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    await waitFor(() =>
      expect(h.rpc).toHaveBeenCalledWith('sos_recipient_set', { p_contact: 'alex', p_on: false }),
    );
  });
});

describe('SosContactsSettings', () => {
  const alex = () => screen.findByRole('switch', { name: 'SOS contact: Alex' });
  const sam = () => screen.findByRole('switch', { name: 'SOS contact: Sam' });

  it('lists every friend, on until switched off', async () => {
    h.audience = null;
    h.marks = { sam: false };
    show(<SosContactsSettings />);
    expect(await alex()).toBeChecked();
    expect(await sam()).not.toBeChecked();
    fireEvent.click(await sam());
    await waitFor(() =>
      expect(h.rpc).toHaveBeenCalledWith('sos_recipient_set', { p_contact: 'sam', p_on: true }),
    );
  });

  it('shows an earlier choice of people as it is: everyone else is off', async () => {
    h.audience = 'chosen';
    h.marks = { sam: true };
    show(<SosContactsSettings />);
    expect(await alex()).not.toBeChecked();
    expect(await sam()).toBeChecked();
  });

  it('warns when everyone is off', async () => {
    h.marks = { alex: false, sam: false };
    show(<SosContactsSettings />);
    expect(await screen.findByText(/would reach no one/)).toBeTruthy();
  });

  it('shows an error, never a guess, when the choice cannot be loaded', async () => {
    h.fail = true;
    show(<SosContactsSettings />);
    expect(await screen.findByText('Could not load your SOS contacts.')).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
  });
});

describe('useSosAsk', () => {
  function Ask({ when }: { when: 'request' | 'accept' }) {
    const { askSos, sosDialog } = useSosAsk();
    return (
      <>
        <button onClick={() => askSos({ userId: 'kim', name: 'Kim', when, run: h.run })}>go</button>
        {sosDialog}
      </>
    );
  }
  const answer = async (when: 'request' | 'accept', label: string) => {
    show(<Ask when={when} />);
    fireEvent.click(screen.getByText('go'));
    expect(await screen.findByText('Should Kim get your SOS?')).toBeTruthy();
    expect(h.run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: label }));
  };

  it('yes: sends the request, then marks the person', async () => {
    await answer('request', 'Yes, and send request');
    await waitFor(() => expect(h.calls).toEqual(['run', 'on']));
  });

  it.each([
    ['request', 'No, just send request'],
    ['accept', 'No, just accept'],
  ] as const)('no: is saved before the %s happens', async (when, label) => {
    await answer(when, label);
    await waitFor(() => expect(h.calls).toEqual(['off', 'run']));
  });

  it('no: does not send anything if the answer cannot be saved', async () => {
    h.rpc.mockResolvedValue({ error: new Error('down') });
    await answer('accept', 'No, just accept');
    await waitFor(() => expect(h.toast).toHaveBeenCalled());
    expect(h.run).not.toHaveBeenCalled();
  });

  it('yes: does not mark anyone if the request fails', async () => {
    h.run.mockResolvedValue({ error: 'blocked' });
    await answer('request', 'Yes, and send request');
    await waitFor(() => expect(h.run).toHaveBeenCalled());
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('cancel does nothing at all', async () => {
    await answer('request', 'Cancel');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(h.calls).toEqual([]);
  });
});
