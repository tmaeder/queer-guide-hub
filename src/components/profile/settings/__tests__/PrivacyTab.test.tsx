/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));

import { PrivacyTab } from '../PrivacyTab';

const formData = {
  privacy_settings: {
    profile_visibility: 'public',
    identity_visibility: 'friends',
    relationships_visibility: 'friends',
    travel_visibility: 'public',
  },
} as never;

function withPrivacy(privacy_settings: Record<string, unknown>) {
  return { privacy_settings } as never;
}

function renderTab(fd: never = formData) {
  const onPrivacyChange = vi.fn();
  render(<PrivacyTab formData={fd} hasPasskey={false} onPrivacyChange={onPrivacyChange} />);
  return onPrivacyChange;
}

async function openSelect(name: RegExp) {
  await userEvent.click(screen.getByRole('combobox', { name }));
  return screen.getByRole('listbox');
}

const optionNames = (listbox: HTMLElement) =>
  within(listbox)
    .getAllByRole('option')
    .map((o) => o.textContent);

describe('PrivacyTab', () => {
  it('one switch decorates the avatar (flag ring and hanky pin), off when absent', async () => {
    const onPrivacyChange = renderTab();
    const sw = screen.getByRole('switch', { name: /decorate my avatar/i });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(sw);
    expect(onPrivacyChange).toHaveBeenCalledWith('decorate_avatar', true);
    expect(screen.queryByRole('switch', { name: /hanky/i })).toBeNull();
  });

  it('the main question offers four levels and writes profile_visibility', async () => {
    const onPrivacyChange = renderTab();
    const listbox = await openSelect(/your profile/i);
    expect(optionNames(listbox)).toEqual(['Everyone', 'Members', 'Friends', 'Only me']);
    await userEvent.click(within(listbox).getByRole('option', { name: 'Friends' }));
    expect(onPrivacyChange).toHaveBeenCalledWith('profile_visibility', 'friends');
  });

  it('reads a legacy boolean main level the way the server does', () => {
    renderTab(withPrivacy({ profile_visibility: 'false' }));
    expect(screen.getByRole('combobox', { name: /your profile/i })).toHaveTextContent('Only me');
  });

  it('Only me hides the fine-tune rows and disables switches that cannot apply, with a reason', () => {
    renderTab(withPrivacy({ profile_visibility: 'private' }));
    expect(screen.getByText(/members still see your username, avatar and join date/i)).toBeTruthy();
    expect(screen.queryByText('Fine-tune')).toBeNull();
    expect(screen.queryByRole('combobox', { name: /about you/i })).toBeNull();
    expect(screen.queryByRole('combobox', { name: /contact/i })).toBeNull();

    expect(screen.getByRole('switch', { name: /decorate my avatar/i })).toBeDisabled();
    expect(screen.getByRole('switch', { name: /open web/i })).toBeDisabled();
    expect(screen.getByText('Needs your profile set to Everyone.')).toBeTruthy();
    expect(screen.getAllByText('Only you would see it.').length).toBeGreaterThan(0);
    expect(screen.getByRole('switch', { name: /share birthday/i })).not.toBeDisabled();
  });

  it('a switch left on can still be turned off when it no longer applies', () => {
    renderTab(withPrivacy({ profile_visibility: 'private', open_web: true }));
    expect(screen.getByRole('switch', { name: /open web/i })).not.toBeDisabled();
  });

  it('row options stop at the main level', async () => {
    renderTab(withPrivacy({ profile_visibility: 'community' }));
    const listbox = await openSelect(/about you/i);
    expect(optionNames(listbox)).toEqual(['Members', 'Friends', 'Only me']);
  });

  it('picking a level in About you writes all four keys', async () => {
    const onPrivacyChange = renderTab();
    const listbox = await openSelect(/about you/i);
    await userEvent.click(within(listbox).getByRole('option', { name: 'Friends' }));
    for (const key of [
      'pronouns_visibility',
      'flags_visibility',
      'location_visibility',
      'interests_visibility',
    ]) {
      expect(onPrivacyChange).toHaveBeenCalledWith(key, 'friends');
    }
    expect(onPrivacyChange).toHaveBeenCalledTimes(4);
  });

  it('a row whose keys disagree shows Custom', () => {
    // Defaults: pronouns/flags/location public, interests community.
    renderTab();
    expect(screen.getByRole('combobox', { name: /about you/i })).toHaveTextContent('Custom');
    expect(screen.getByRole('combobox', { name: /identity/i })).toHaveTextContent('Friends');
  });

  it('a key stored above the main level shows the level it really gets', () => {
    renderTab(withPrivacy({ profile_visibility: 'friends', contact_visibility: 'public' }));
    expect(screen.getByRole('combobox', { name: /contact/i })).toHaveTextContent('Friends');
  });

  it('recent activity is its own switch, off by default, and not part of the Activity row', async () => {
    const onPrivacyChange = renderTab();
    const sw = screen.getByRole('switch', { name: /show my recent activity/i });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(sw);
    expect(onPrivacyChange).toHaveBeenCalledWith('activity_visibility', 'friends');

    onPrivacyChange.mockClear();
    const listbox = await openSelect(/^activity/i);
    await userEvent.click(within(listbox).getByRole('option', { name: 'Members' }));
    expect(onPrivacyChange).toHaveBeenCalledTimes(3);
    expect(onPrivacyChange).not.toHaveBeenCalledWith('activity_visibility', expect.anything());
  });
});
