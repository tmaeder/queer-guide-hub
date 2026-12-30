import { describe, expect, it } from 'vitest';
import { renderWithProviders, screen, within } from '@/test/test-utils';
import { PeopleNav } from '../PeopleNav';

describe('Meet navigation', () => {
  it('groups travel and nearby under People and keeps explicit context in localized links', () => {
    renderWithProviders(<PeopleNav />, {
      route: '/de/people/travel?city=zurich&tripId=t1&q=private-search&panel=spots',
    });
    const lists = screen.getAllByRole('list');
    expect(within(lists[0]).getAllByRole('link')).toHaveLength(5);
    expect(screen.getByRole('link', { name: 'People' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Dating' })).toHaveAttribute(
      'href',
      '/de/people/dating?city=zurich&tripId=t1',
    );
    expect(screen.getByRole('link', { name: 'Nearby' })).toHaveAttribute(
      'href',
      '/de/people/nearby?city=zurich&tripId=t1',
    );
    expect(screen.getByRole('link', { name: 'Travel buddies' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('keeps discovery modes out of the primary overview navigation', () => {
    renderWithProviders(<PeopleNav />, { route: '/people' });
    expect(screen.getAllByRole('link')).toHaveLength(5);
    expect(screen.getByRole('link', { name: 'Discover' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('link', { name: 'Nearby' })).not.toBeInTheDocument();
  });

  it('makes cruising an explicit secondary dating choice', () => {
    renderWithProviders(<PeopleNav />, { route: '/people/cruising' });
    expect(screen.getByRole('link', { name: 'Cruising' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('link', { name: 'Dating' })[0]).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getAllByRole('link', { name: 'Dating' })[1]).not.toHaveAttribute('aria-current');
  });
});
