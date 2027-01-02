/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import '@/i18n';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { useState } from 'react';
vi.mock('@/hooks/useUserInterests', () => ({
  useInterestVocabulary: () => ({
    data: [
      {
        tagId: 't-hike',
        name: 'Hiking',
        slug: 'hiking',
        category: 'active',
        sortOrder: 0,
        isPrivate: false,
      },
      {
        tagId: 't-kink',
        name: 'Kink',
        slug: 'kink',
        category: 'scene',
        sortOrder: 0,
        isPrivate: true,
      },
    ],
  }),
}));

import { UserDirectoryFilters } from '../UserDirectoryFilters';
import { defaultUserFilters, type UserFilters } from '@/hooks/useUserDirectoryQuery';

function Harness({ isAuthed, initial }: { isAuthed: boolean; initial?: Partial<UserFilters> }) {
  const [filters, setFilters] = useState<UserFilters>({ ...defaultUserFilters, ...initial });
  const count =
    (filters.location ? 1 : 0) +
    (filters.ageRange !== 'all' ? 1 : 0) +
    (filters.interests.length ? 1 : 0) +
    (filters.isVerified ? 1 : 0);
  return (
    <MemoryRouter>
      <UserDirectoryFilters
        filters={filters}
        setFilters={setFilters}
        activeFiltersCount={count}
        clearAllFilters={() => setFilters(defaultUserFilters)}
        isAuthed={isAuthed}
      />
      <output data-testid="state">{JSON.stringify(filters)}</output>
    </MemoryRouter>
  );
}

const state = () => JSON.parse(screen.getByTestId('state').textContent || '{}') as UserFilters;

describe('UserDirectoryFilters', () => {
  it('renders the search input', () => {
    render(<Harness isAuthed={false} />);
    expect(screen.getByLabelText(/search members/i)).toBeInTheDocument();
  });

  it('gives anonymous visitors search only: the filters need an account', () => {
    render(<Harness isAuthed={false} />);
    for (const name of ['Location', 'Age', 'Gender', 'Interests', 'More']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('uses the same menu-button row as the Dating view', () => {
    render(<Harness isAuthed />);
    for (const name of ['Location', 'Age', 'Gender', 'Interests', 'More']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    // No open-panel toggle any more.
    expect(screen.queryByRole('button', { name: /^Filters/ })).not.toBeInTheDocument();
  });

  it('picks one age range, shows it as a chip, and removes it from the chip', () => {
    render(<Harness isAuthed />);
    fireEvent.click(screen.getByRole('button', { name: 'Age' }));
    fireEvent.click(screen.getByRole('button', { name: '26-35' }));
    expect(state().ageRange).toBe('26-35');
    fireEvent.click(screen.getByRole('button', { name: '36-45' }));
    expect(state().ageRange).toBe('36-45');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove 36-45 filter' }));
    expect(state().ageRange).toBe('all');
  });

  it('lists every active filter as a chip and clears them all', () => {
    render(
      <Harness isAuthed initial={{ location: 'Berlin', ageRange: '26-35', isVerified: true }} />,
    );
    expect(screen.getByRole('button', { name: 'Remove Berlin filter' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove 26-35 filter' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Remove Verified profiles filter' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(state()).toEqual(defaultUserFilters);
  });

  it('offers shared interests only, by name, and stores tag ids', () => {
    render(<Harness isAuthed />);
    fireEvent.click(screen.getByRole('button', { name: 'Interests' }));
    expect(screen.queryByRole('button', { name: 'Kink' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hiking' }));
    expect(state().interests).toEqual(['t-hike']);
    expect(screen.getByRole('button', { name: 'Remove Hiking filter' })).toBeInTheDocument();
  });
});
