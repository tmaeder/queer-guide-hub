/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import '@/i18n';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expectNoNestedInteractive } from '@/test/test-utils';
import { UserDirectoryGrid } from '../UserDirectoryGrid';
import { defaultUserFilters, type Profile } from '@/hooks/useUserDirectoryQuery';

vi.mock('@/hooks/useLocalizedLocations', async () => {
  const { localizedLocation } = await import('@/lib/localizedLocation');
  return { useLocalizedLocations: () => (l?: string | null) => localizedLocation(l, 'en', []) };
});
vi.mock('@/components/people/PhotoDecor', () => ({ PhotoDecor: () => null }));

const marks = vi.hoisted(() => ({ ids: new Set<string>() }));
vi.mock('@/hooks/useIntimateProfile', () => ({
  useDatingMarks: () => ({ data: marks.ids }),
}));
vi.mock('@/components/messaging/StartConversationButton', () => ({
  StartConversationButton: () => <button type="button">Message</button>,
}));

function renderGrid(
  profiles: Profile[] | undefined,
  opts: { isAuthed?: boolean; activeFiltersCount?: number } = {},
) {
  return render(
    <MemoryRouter>
      <UserDirectoryGrid
        profiles={profiles}
        filters={defaultUserFilters}
        setFilters={vi.fn()}
        activeFiltersCount={opts.activeFiltersCount ?? 0}
        isAuthed={opts.isAuthed ?? false}
        clearAllFilters={vi.fn()}
      />
    </MemoryRouter>,
  );
}

describe('UserDirectoryGrid', () => {
  it('marks opted-in members with a Dating link outside the card link', () => {
    marks.ids = new Set(['u2']);
    const { container } = renderGrid(
      [
        { user_id: 'u1', display_name: 'Alex' },
        { user_id: 'u2', display_name: 'Sam' },
      ],
      { isAuthed: true },
    );
    expectNoNestedInteractive(container);
    const links = screen.getAllByRole('link', { name: /^dating$/i });
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('/user/u2/dating');
    marks.ids = new Set();
  });

  it('uses the photo tile: card link and message button side by side, not nested', () => {
    const { container } = renderGrid([{ user_id: 'u1', display_name: 'Alex' }], {
      isAuthed: true,
    });
    expectNoNestedInteractive(container);
    expect(screen.getByRole('link', { name: 'Alex' })).toHaveAttribute('href', '/user/u1');
    expect(screen.getByRole('button', { name: 'Message' })).toBeInTheDocument();
    expect(screen.getByText('A')).toBeInTheDocument(); // initial when there is no photo
  });

  it('tells a signed-out visitor to sign in, not that there are no members', () => {
    // Members' profiles are signed-in-only (RLS), so an empty list for a
    // visitor is not "no members".
    const onSignIn = vi.fn();
    render(
      <MemoryRouter>
        <UserDirectoryGrid
          profiles={[]}
          filters={defaultUserFilters}
          setFilters={vi.fn()}
          activeFiltersCount={0}
          isAuthed={false}
          clearAllFilters={vi.fn()}
          onSignIn={onSignIn}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('Sign in to see members')).toBeInTheDocument();
    expect(screen.getByText('Member profiles are visible once you sign in.')).toBeInTheDocument();
    expect(screen.queryByText(/no members found/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/no public profiles/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(onSignIn).toHaveBeenCalled();
  });

  it('renders the signed-in empty state', () => {
    renderGrid([], { isAuthed: true });
    expect(screen.getByText(/no members found/i)).toBeInTheDocument();
    expect(screen.queryByText('Sign in to see members')).not.toBeInTheDocument();
  });

  it('renders display names and counts people', () => {
    renderGrid(
      [
        { user_id: 'u1', display_name: 'Alex' },
        { user_id: 'u2', display_name: 'Sam' },
      ],
      { isAuthed: true },
    );
    expect(screen.getByText('Alex')).toBeInTheDocument();
    expect(screen.getByText('Sam')).toBeInTheDocument();
    expect(screen.getByText('People: 2')).toBeInTheDocument();
  });

  it('shows gender, pronouns, age, place and occupation to members, and none of it to visitors', () => {
    const profile = {
      user_id: 'u1',
      display_name: 'Alex',
      pronouns: 'they/them',
      age: 34,
      location: 'Berlin',
      gender_identity: 'Non-binary',
      occupation: 'Nurse',
    };
    const { unmount } = renderGrid([profile], { isAuthed: true });
    // No i18n instance in this suite, so the {{age}} placeholder stays unfilled.
    expect(screen.getByText(/^Non-binary · they\/them · .*years$/)).toBeInTheDocument();
    expect(screen.getByText('Berlin')).toBeInTheDocument();
    expect(screen.getByText('Nurse')).toBeInTheDocument();
    unmount();
    renderGrid([profile], { isAuthed: false });
    expect(screen.getByText('Alex')).toBeInTheDocument();
    expect(screen.queryByText(/they\/them/)).not.toBeInTheDocument();
    expect(screen.queryByText('Berlin')).not.toBeInTheDocument();
    expect(screen.queryByText('Nurse')).not.toBeInTheDocument();
    expect(screen.queryByText(/Non-binary/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Message' })).not.toBeInTheDocument();
  });

  it('marks verified and business accounts', () => {
    renderGrid(
      [{ user_id: 'u1', display_name: 'Bar Fado', verified_identity: true, is_business: true }],
      {
        isAuthed: true,
      },
    );
    expect(screen.getByRole('img', { name: 'Verified' })).toBeInTheDocument();
    expect(screen.getByText('Business')).toBeInTheDocument();
  });

  it('returns null-safe when profiles is undefined', () => {
    renderGrid(undefined);
    expect(screen.queryByText(/no members found/i)).not.toBeInTheDocument();
  });

  it('leaves the age out when member_ages gave none', () => {
    renderGrid([{ user_id: 'u1', display_name: 'Alex', pronouns: 'they/them' }], {
      isAuthed: true,
    });
    expect(screen.getByText('they/them')).toBeInTheDocument();
    expect(screen.queryByText(/years/)).not.toBeInTheDocument();
  });
});
