/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('@/hooks/useLocalizedLocations', async () => {
  const { localizedLocation } = await import('@/lib/localizedLocation');
  return { useLocalizedLocations: () => (l?: string | null) => localizedLocation(l, 'en', []) };
});
vi.mock('@/components/profile/TrustTierBadge', () => ({ TrustTierBadge: () => null }));
vi.mock('@/components/profile/UserRelationshipActions', () => ({
  UserRelationshipActions: () => null,
}));
vi.mock('@/components/messaging/StartConversationButton', () => ({
  StartConversationButton: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));
const auth = vi.hoisted(() => ({ user: { id: 'viewer' } as { id: string } | null }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: auth.user }) }));
vi.mock('@/hooks/useFollows', () => ({
  useFollows: () => ({
    isFollowing: () => false,
    follow: { mutate: () => {}, isPending: false },
    unfollow: { mutate: () => {}, isPending: false },
  }),
}));
vi.mock('@/components/profile/AvatarDisplay', () => ({ AvatarDisplay: () => <span>avatar</span> }));

import { ProfileHeader } from '../ProfileHeader';
import { trackForUser } from '@/components/transit/routeBulletMap';

const decor = vi.hoisted(() => ({
  data: { flagIds: [] as string[], hanky: [] as { colorId: string; side: string }[] },
}));
vi.mock('@/hooks/useAvatarDecor', () => ({ useAvatarDecor: () => ({ data: decor.data }) }));

const profile = {
  user_id: 'c7aef91f-774e-45d4-88ba-898994f76a36',
  username: 'sam',
  pronouns: 'they/them',
  location: 'Zürich',
};

describe('ProfileHeader', () => {
  it('gives each member a stable track of the four', () => {
    expect(trackForUser(profile.user_id)).toBe(trackForUser(profile.user_id));
    const seen = new Set(Array.from({ length: 40 }, (_, i) => trackForUser(`user-${i}`)));
    expect([...seen].sort()).toEqual(['blue', 'green', 'pink', 'yellow']);
  });

  it('draws the member’s line and lists their facts as stops', () => {
    const { container } = render(
      <MemoryRouter>
        <ProfileHeader profile={profile} isOwnProfile={false} />
      </MemoryRouter>,
    );
    const band = container.querySelector('[data-track]');
    expect(band?.getAttribute('data-track')).toBe(trackForUser(profile.user_id));
    expect(band).toHaveAttribute('aria-hidden', 'true');
    const stops = screen.getByRole('list', { name: 'About' });
    expect(stops.textContent).toContain('they/them');
    expect(stops.textContent).toContain('Zürich');
    expect(screen.getByRole('button', { name: 'Say hi' })).toBeTruthy();
  });

  it('uses the member’s flags as the banner instead of the colour band', () => {
    const { container } = render(
      <MemoryRouter>
        <ProfileHeader
          profile={{ ...profile, identity_flags: ['rainbow-pride', 'transgender-pride'] }}
          isOwnProfile={false}
        />
      </MemoryRouter>,
    );
    expect(container.querySelector('[data-track]')).toBeNull();
    const banner = screen.getByRole('group', { name: 'Flags' });
    expect(banner).toHaveAttribute('data-flag-banner');
    expect(banner.querySelectorAll('button')).toHaveLength(2);
    // Banner only: no separate chip row repeating the names.
    expect(screen.queryByText('Rainbow Pride Flag')).toBeNull();
  });

  it('explains a flag when it is tapped', () => {
    render(
      <MemoryRouter>
        <ProfileHeader
          profile={{ ...profile, identity_flags: ['rainbow-pride'] }}
          isOwnProfile={false}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Rainbow Pride Flag' }));
    expect(screen.getByText('Rainbow Pride Flag')).toBeTruthy();
    const stripes = screen.getByRole('list', { name: 'What the stripes mean' });
    expect(stripes.textContent).toContain('Life');
    expect(stripes.textContent).toContain('Spirit');
  });

  it('keeps the colour band when no known flag is shown', () => {
    const { container } = render(
      <MemoryRouter>
        <ProfileHeader
          profile={{ ...profile, identity_flags: ['not-a-flag'] }}
          isOwnProfile={false}
        />
      </MemoryRouter>,
    );
    expect(container.querySelector('[data-track]')).not.toBeNull();
    expect(container.querySelector('[data-flag-banner]')).toBeNull();
  });

  it('lines every worn hanky colour up under the banner, not on the avatar', () => {
    decor.data = {
      flagIds: ['rainbow-pride'],
      hanky: [
        { colorId: 'black', side: 'left' },
        { colorId: 'red', side: 'right' },
      ],
    };
    const { container } = render(
      <MemoryRouter>
        <ProfileHeader
          profile={{ ...profile, identity_flags: ['rainbow-pride'] }}
          isOwnProfile={false}
        />
      </MemoryRouter>,
    );
    decor.data = { flagIds: [], hanky: [] };
    const line = screen.getByRole('list', { name: 'Hanky code' });
    expect(line.querySelectorAll('li')).toHaveLength(2);
    const black = screen.getByRole('button', { name: /^Black \(Heavy S&M\), Left/ });
    // Tapping a pocket says what the colour means and where it is worn.
    fireEvent.click(black);
    expect(screen.getByText('Heavy S&M')).toBeTruthy();
    expect(screen.getByText('Left · top / giving')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'More about the hanky code' }).getAttribute('href'),
    ).toContain('/tags/handkerchief-code');
    // The line follows the banner and comes before the avatar row.
    const banner = container.querySelector('[data-flag-banner]')!;
    expect(banner.compareDocumentPosition(line) & 4).toBeTruthy();
    expect(container.querySelector('[data-avatar-pin]')).toBeNull();
    expect(container.querySelector('[data-avatar-ring]')).toBeNull();
  });

  it('shows no hanky line when the viewer may see none', () => {
    render(
      <MemoryRouter>
        <ProfileHeader profile={profile} isOwnProfile={false} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('list', { name: 'Hanky code' })).toBeNull();
  });

  it('puts who the member is before the contact actions and explains them', () => {
    auth.user = { id: 'viewer' };
    render(
      <MemoryRouter>
        <ProfileHeader profile={{ ...profile, bio: 'Hiking and zines.' }} isOwnProfile={false} />
      </MemoryRouter>,
    );
    const heading = screen.getByRole('heading', { level: 1, name: '@sam' });
    const sayHi = screen.getByRole('button', { name: 'Say hi' });
    const bio = screen.getByText('Hiking and zines.');
    // DOCUMENT_POSITION_FOLLOWING = 4: the action comes after identity and bio.
    expect(heading.compareDocumentPosition(sayHi) & 4).toBeTruthy();
    expect(bio.compareDocumentPosition(sayHi) & 4).toBeTruthy();
    expect(screen.getByText(/Say hi opens a private message now/)).toBeTruthy();
  });

  it('shows no contact actions to a signed-out visitor', () => {
    auth.user = null;
    render(
      <MemoryRouter>
        <ProfileHeader profile={profile} isOwnProfile={false} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: 'Say hi' })).toBeNull();
    expect(screen.queryByText(/Say hi opens/)).toBeNull();
    auth.user = { id: 'viewer' };
  });

  it('lists the age only when the profile carries one, never the date of birth', () => {
    const { rerender } = render(
      <MemoryRouter>
        <ProfileHeader profile={profile} isOwnProfile={false} />
      </MemoryRouter>,
    );
    // No i18n instance in this suite, so the {{age}} placeholder is not filled.
    expect(screen.getByRole('list', { name: 'About' }).textContent).not.toMatch(/years/);
    rerender(
      <MemoryRouter>
        <ProfileHeader profile={{ ...profile, age: 34 }} isOwnProfile={false} />
      </MemoryRouter>,
    );
    const stops = screen.getByRole('list', { name: 'About' });
    expect(stops.textContent).toMatch(/years/);
  });
});
