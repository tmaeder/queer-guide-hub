/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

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

function renderTab(fd: never = formData, focusField?: string) {
  const onPrivacyChange = vi.fn();
  render(
    <MemoryRouter>
      <PrivacyTab formData={fd} onPrivacyChange={onPrivacyChange} focusField={focusField} />
    </MemoryRouter>,
  );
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

  // The switch lives in Security only; Privacy says its state and links there.
  it('similar members: implied (locked on) while the profile is visible to members', () => {
    renderTab();
    const sw = screen.getByRole('switch', { name: /members with things in common/i });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(sw).toBeDisabled();
  });

  it('similar members: opt-in for a private profile, writes a boolean', async () => {
    const onPrivacyChange = renderTab(withPrivacy({ profile_visibility: 'private' }));
    const sw = screen.getByRole('switch', { name: /members with things in common/i });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(sw);
    expect(onPrivacyChange).toHaveBeenCalledWith('show_in_similar', true);
  });

  it('discreet notifications: states off when absent and links to Security, with no switch', () => {
    renderTab();
    expect(screen.getByText(/Discreet notifications are off\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Change in Sign-in & security' })).toHaveAttribute(
      'href',
      '/settings/security',
    );
    expect(screen.queryByRole('switch', { name: /discreet notifications/i })).toBeNull();
  });

  it('discreet notifications: states on when stored true', () => {
    renderTab(withPrivacy({ profile_visibility: 'public', discreet_notifications: true }));
    expect(screen.getByText(/Discreet notifications are on\./)).toBeInTheDocument();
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
    expect(screen.getAllByText('Only you would see it.')).toHaveLength(1); // Decorate only
    expect(screen.getByText('Not available while your profile is Only me.')).toBeTruthy();
    expect(screen.getByRole('switch', { name: /show my recent activity/i })).toBeDisabled();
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

  it.each([
    [
      /about you/i,
      ['pronouns_visibility', 'flags_visibility', 'location_visibility', 'interests_visibility'],
    ],
    [/identity & relationships/i, ['identity_visibility', 'relationships_visibility']],
    [/^activity/i, ['contributions_visibility', 'travel_visibility', 'social_visibility']],
    [/^contact/i, ['contact_visibility']],
  ])('row %s writes exactly its keys', async (name, keys) => {
    const onPrivacyChange = renderTab();
    const listbox = await openSelect(name);
    await userEvent.click(within(listbox).getByRole('option', { name: 'Only me' }));
    expect(onPrivacyChange.mock.calls.map((c) => c[0]).sort()).toEqual([...keys].sort());
    for (const call of onPrivacyChange.mock.calls) expect(call[1]).toBe('private');
  });

  it.each([
    [
      'contributions_visibility',
      { travel_visibility: 'public', social_visibility: 'public' },
      /^activity/i,
      'Everyone',
    ],
    [
      'travel_visibility',
      { contributions_visibility: 'public', social_visibility: 'public' },
      /^activity/i,
      'Everyone',
    ],
    [
      'social_visibility',
      { contributions_visibility: 'community', travel_visibility: 'community' },
      /^activity/i,
      'Members',
    ],
    ['contact_visibility', {}, /^contact/i, 'Friends'],
  ])('unset %s shows its default', (_key, others, row, shown) => {
    renderTab(withPrivacy({ profile_visibility: 'public', ...others }));
    expect(screen.getByRole('combobox', { name: row })).toHaveTextContent(shown);
  });

  it('reads a legacy boolean on a row key', () => {
    renderTab(withPrivacy({ profile_visibility: 'public', contact_visibility: 'false' }));
    expect(screen.getByRole('combobox', { name: /^contact/i })).toHaveTextContent('Only me');
  });

  it('Open web is disabled at Members, with its reason', () => {
    renderTab(withPrivacy({ profile_visibility: 'community' }));
    expect(screen.getByRole('switch', { name: /open web/i })).toBeDisabled();
    expect(screen.getByText('Needs your profile set to Everyone.')).toBeTruthy();
  });

  it('Decorate stays enabled when on under Only me, so it can be turned off', () => {
    renderTab(withPrivacy({ profile_visibility: 'private', decorate_avatar: true }));
    expect(screen.getByRole('switch', { name: /decorate my avatar/i })).not.toBeDisabled();
    expect(screen.queryByText('Only you would see it.')).toBeNull();
  });

  it.each([
    ['friends', 'Your recent activity is still visible to friends.'],
    ['community', 'Your recent activity is still visible to members.'],
    ['public', 'Your recent activity is still visible to members.'],
  ])('recent activity left at %s under Only me says who still sees it', (level, note) => {
    renderTab(withPrivacy({ profile_visibility: 'private', activity_visibility: level }));
    const sw = screen.getByRole('switch', { name: /show my recent activity/i });
    expect(sw).not.toBeDisabled();
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText(note)).toBeTruthy();
    expect(sw.getAttribute('aria-describedby')).toContain('activity_visibility-note');
  });

  it('says when row choices above the main level are kept, and links it to the main select', () => {
    renderTab(withPrivacy({ profile_visibility: 'friends', contact_visibility: 'public' }));
    const line = screen.getByText(/fine-tune choices above this level are kept/i);
    expect(screen.getByRole('combobox', { name: /your profile/i })).toHaveAttribute(
      'aria-describedby',
      line.id,
    );
  });

  it('does not show the kept line when nothing is above the main level', () => {
    renderTab();
    expect(screen.queryByText(/fine-tune choices above this level are kept/i)).toBeNull();
  });

  it('links the Only me line to the main select', () => {
    renderTab(withPrivacy({ profile_visibility: 'private' }));
    const line = screen.getByText(/members still see your username/i);
    expect(
      screen.getByRole('combobox', { name: /your profile/i }).getAttribute('aria-describedby'),
    ).toContain(line.id);
  });

  it('an old link to a single key focuses the row that holds it', () => {
    renderTab(formData, 'pronouns_visibility');
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: /about you/i }));
  });

  it('friends: list, number only or hide; defaults to number only', async () => {
    const onPrivacyChange = renderTab();
    expect(screen.getByRole('combobox', { name: /show friends as/i })).toHaveTextContent(
      'Number only',
    );
    const listbox = await openSelect(/show friends as/i);
    expect(optionNames(listbox)).toEqual(['List', 'Number only', 'Hide']);
    await userEvent.click(within(listbox).getByRole('option', { name: 'Hide' }));
    expect(onPrivacyChange).toHaveBeenCalledWith('friends_display', 'hidden');
  });

  it('groups: list, number only or hide; defaults to list', async () => {
    const onPrivacyChange = renderTab(withPrivacy({ profile_visibility: 'public' }));
    expect(screen.getByRole('combobox', { name: /show groups as/i })).toHaveTextContent('List');
    const listbox = await openSelect(/show groups as/i);
    expect(optionNames(listbox)).toEqual(['List', 'Number only', 'Hide']);
    await userEvent.click(within(listbox).getByRole('option', { name: 'Number only' }));
    expect(onPrivacyChange).toHaveBeenCalledWith('groups_display', 'count');
  });
});
