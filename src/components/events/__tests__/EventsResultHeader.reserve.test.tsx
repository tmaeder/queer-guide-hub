import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EventsResultHeader } from '../EventsResultHeader';

/**
 * With an automatic city the count line changes from "0 events near X" to the
 * longer empty-city note while the skeleton is on screen. A line that grows
 * then pushes the controls and skeleton down (CLS 0.013 on /events), so it
 * holds two lines whenever an automatic city is in play.
 */
const base = {
  eventsCount: 0,
  totalCount: undefined,
  cities: ['Council Bluffs'],
  onShowWorldwide: vi.fn(),
  sort: 'date-asc' as const,
  onSortChange: vi.fn(),
  userLocation: null,
  nearMe: false,
  viewMode: 'grid' as const,
  onViewModeChange: vi.fn(),
};

describe('EventsResultHeader — count line height', () => {
  it('holds two lines when asked', () => {
    render(<EventsResultHeader {...base} autoLocationLabel="Council Bluffs" reserveNoteLines />);
    expect(screen.getByText(/0 events near Council Bluffs/).closest('p')).toHaveClass(
      'min-h-[2lh]',
    );
  });

  it('does not hold space otherwise', () => {
    render(<EventsResultHeader {...base} cities={[]} autoLocationLabel={null} />);
    expect(screen.getByText(/0 events/).closest('p')).not.toHaveClass('min-h-[2lh]');
  });

  it('keeps the inline "Show worldwide" control from making its line taller', () => {
    render(<EventsResultHeader {...base} autoLocationLabel="Council Bluffs" />);
    expect(screen.getByRole('button', { name: 'Show worldwide' })).toHaveClass('min-h-0');
  });
});
