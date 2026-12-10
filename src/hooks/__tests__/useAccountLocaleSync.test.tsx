/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';

const state = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  profile: null as { preferences: Record<string, unknown> | null } | null,
  updates: [] as unknown[],
}));

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock('@/hooks/useProfile', () => ({
  useProfile: () => ({ profile: state.profile }),
  profileQueryKey: (id: string) => ['profile', id],
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ setQueryData: vi.fn() }),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      update: (row: unknown) => {
        state.updates.push(row);
        return { eq: () => Promise.resolve({ error: null }) };
      },
    }),
  },
}));

import { AccountLocaleSync } from '../useAccountLocaleSync';
import { getLocaleChoice, setLocaleChoice } from '@/i18n/localeChoice';

beforeEach(() => {
  localStorage.clear();
  state.user = { id: 'u1' };
  state.profile = null;
  state.updates = [];
});

describe('AccountLocaleSync', () => {
  it('applies the account language on sign-in and does not write it back', () => {
    setLocaleChoice('fr');
    state.profile = { preferences: { currency: 'EUR', locale: 'de' } };
    render(<AccountLocaleSync />);
    expect(getLocaleChoice()).toBe('de');
    expect(state.updates).toEqual([]);
  });

  it('saves a later pick to the account, keeping other preferences', () => {
    state.profile = { preferences: { currency: 'EUR', locale: 'de' } };
    render(<AccountLocaleSync />);
    act(() => setLocaleChoice('es'));
    expect(state.updates).toEqual([{ preferences: { currency: 'EUR', locale: 'es' } }]);
  });

  it('adopts this device’s choice when the account has none', () => {
    setLocaleChoice('it');
    state.profile = { preferences: null };
    render(<AccountLocaleSync />);
    expect(state.updates).toEqual([{ preferences: { locale: 'it' } }]);
  });

  it('ignores an unsupported saved value and writes nothing for signed-out readers', () => {
    state.profile = { preferences: { locale: 'xx' } };
    render(<AccountLocaleSync />);
    expect(getLocaleChoice()).toBeNull();
    state.user = null;
    act(() => setLocaleChoice('de'));
    expect(state.updates).toEqual([]);
  });
});
