import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { DEFAULT_EMAIL_DELIVERY } from '@/hooks/useEmailSettings';

const state = vi.hoisted(() => ({
  push: { supported: true, subscribed: false, pending: false, error: null as string | null },
  change: vi.fn(),
  setPreference: vi.fn(),
  updateProfile: vi.fn(),
  delivery: {} as Record<string, unknown>,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, fallback: string | { defaultValue: string; [k: string]: string }) => {
      if (typeof fallback === 'string') return fallback;
      return fallback.defaultValue.replace(/\{\{(\w+)\}\}/g, (_m, name) => fallback[name] ?? '');
    },
  }),
}));
vi.mock('@/hooks/usePushSubscription', () => ({
  usePushSubscription: () => ({ ...state.push, subscribe: vi.fn(), unsubscribe: vi.fn() }),
}));
vi.mock('@/hooks/useInboxPreferences', () => ({
  useInboxPreferences: () => ({
    preferences: { post_likes: true, post_comments: false, post_mentions: true },
    isLoading: false,
    error: null,
    setPreference: state.setPreference,
  }),
}));
vi.mock('@/hooks/useProfile', () => ({
  useProfile: () => ({
    profile: { dm_push_enabled: true, privacy_settings: { discreet_notifications: true } },
    updateProfile: state.updateProfile,
  }),
}));
vi.mock('@/hooks/useEmailSettings', async (orig) => ({
  ...(await orig<typeof import('@/hooks/useEmailSettings')>()),
  useEmailDelivery: () => ({
    delivery: state.delivery,
    status: 'idle',
    change: state.change,
    isLoading: false,
    isError: false,
    reload: vi.fn(),
  }),
}));
vi.mock('@/components/safety/DiscreetModePrompt', () => ({ DiscreetModePrompt: () => null }));

import { NotificationsGrid } from '../NotificationsGrid';

function renderGrid() {
  return render(
    <MemoryRouter>
      <NotificationsGrid />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  state.push = { supported: true, subscribed: false, pending: false, error: null };
  state.delivery = { ...DEFAULT_EMAIL_DELIVERY, operational_topics: ['payments'] };
  state.change.mockReset();
  state.setPreference.mockReset();
  state.updateProfile.mockReset();
});

describe('NotificationsGrid', () => {
  it('lays every notification out by channel', () => {
    renderGrid();
    const table = screen.getByRole('table', { name: 'Notifications by event and channel' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Inbox', 'This device', 'Email']);
    expect(within(table).getByRole('checkbox', { name: 'Likes on my posts: Inbox' })).toBeChecked();
    expect(
      within(table).getByRole('checkbox', { name: 'Comments on my posts: Inbox' }),
    ).not.toBeChecked();
    expect(
      within(table).getByRole('checkbox', {
        name: 'Email me when a verified payment confirmation is ready',
      }),
    ).toBeChecked();
  });

  it('saves an email box as soon as it changes, with no Save button', () => {
    renderGrid();
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Email me mentions and replies in my groups' }),
    );
    expect(state.change).toHaveBeenCalledWith({
      operational_topics: ['payments', 'group_comments'],
    });
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Email me a daily unread-message digest' }),
    );
    expect(state.change).toHaveBeenCalledWith({ dm_digest_enabled: true });
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
  });

  it('saves inbox boxes as they change', () => {
    renderGrid();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Comments on my posts: Inbox' }));
    expect(state.setPreference).toHaveBeenCalledWith({ post_comments: true });
  });

  it('shows each email setting exactly once', () => {
    renderGrid();
    for (const name of [
      'Email me a daily unread-message digest',
      'Email me when I receive a trip invitation',
      'Email me when I am mentioned in a group post',
      'Email me mentions and replies in my groups',
      'Email me mentions and replies in the community',
      'Email me claim and service updates for businesses I represent',
      'Hold activity emails during quiet hours',
    ]) {
      expect(screen.getAllByRole('checkbox', { name })).toHaveLength(1);
    }
  });

  it('keeps the device column locked until push is on', () => {
    renderGrid();
    expect(screen.getByRole('checkbox', { name: 'New messages: This device' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Turn on' })).toBeTruthy();
  });

  it('lets push messages be switched once push is on; reminders come with push', () => {
    state.push = { ...state.push, subscribed: true };
    renderGrid();
    const dm = screen.getByRole('checkbox', { name: 'New messages: This device' });
    expect(dm).toBeEnabled();
    fireEvent.click(dm);
    expect(state.updateProfile).toHaveBeenCalledWith({ dm_push_enabled: false });
    const reminders = screen.getByRole('checkbox', {
      name: 'Reservation and document reminders: This device',
    });
    expect(reminders).toBeChecked();
    expect(reminders).toBeDisabled();
  });

  it('drops the device column where the browser has no push', () => {
    state.push = { ...state.push, supported: false };
    renderGrid();
    expect(screen.queryByRole('columnheader', { name: 'This device' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull();
  });

  it('says quiet hours are not saved when start and end match', () => {
    state.delivery = { ...state.delivery, quiet_hours_enabled: true, quiet_end: 22 };
    renderGrid();
    expect(screen.getByRole('alert')).toHaveTextContent('different start and end');
  });

  it('saves the time zone when the field is left, not on every key', () => {
    renderGrid();
    const tz = screen.getByLabelText('Time zone');
    fireEvent.change(tz, { target: { value: 'Europe/Zurich' } });
    expect(state.change).not.toHaveBeenCalled();
    fireEvent.blur(tz);
    expect(state.change).toHaveBeenCalledWith({ timezone: 'Europe/Zurich' });
  });

  it('shows the discreet-notifications state with a link to change it', () => {
    renderGrid();
    expect(screen.getByText(/Discreet notifications are on/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Change in Sign-in & security' })).toHaveAttribute(
      'href',
      expect.stringContaining('/settings/security'),
    );
  });
});
