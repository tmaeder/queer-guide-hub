/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expectNoNestedInteractive } from '@/test/test-utils';
import { UserDirectoryGrid } from '../UserDirectoryGrid';
import { defaultUserFilters, type Profile } from '@/hooks/useUserDirectoryQuery';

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

  it('renders the empty state', () => {
    renderGrid([]);
    expect(screen.getByText(/no members found/i)).toBeInTheDocument();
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
    expect(screen.getByText('2 people')).toBeInTheDocument();
  });

  it('shows pronouns, age and place to members, and none of it to visitors', () => {
    const profile = {
      user_id: 'u1',
      display_name: 'Alex',
      pronouns: 'they/them',
      age_range: '26-35',
      location: 'Berlin',
    };
    const { unmount } = renderGrid([profile], { isAuthed: true });
    expect(screen.getByText('they/them · 26-35')).toBeInTheDocument();
    expect(screen.getByText('Berlin')).toBeInTheDocument();
    unmount();
    renderGrid([profile], { isAuthed: false });
    expect(screen.getByText('Alex')).toBeInTheDocument();
    expect(screen.queryByText('they/them · 26-35')).not.toBeInTheDocument();
    expect(screen.queryByText('Berlin')).not.toBeInTheDocument();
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
});
