import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/components/hub/TripsStrip', () => ({
  TripsStrip: () => <div data-testid="trips-workspace" />,
}));

vi.mock('@/components/hub/calendar/useCalendarItems', () => ({
  useCalendarItems: () => ({ byDay: new Map(), loading: false }),
}));

vi.mock('@/hooks/useCalendarFeed', () => ({
  useCalendarFeed: () => ({ copyCalendarFeedUrl: vi.fn(), loading: false }),
}));

vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => true }));

import { PlansWorkspace } from '../../modules/PlansWorkspace';

function renderAt(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/hub/plans" element={<PlansWorkspace />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('PlansWorkspace', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to Calendar and opens Trips from the section tabs', () => {
    renderAt('/hub/plans');
    expect(screen.queryByTestId('trips-workspace')).toBeNull();
    expect(screen.queryByRole('grid')).toBeNull();
    expect(screen.getByText('Nothing on this day.')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Trips' }));
    expect(screen.getByTestId('trips-workspace')).toBeTruthy();
  });

  it('opens Trips for an existing geographic seed', () => {
    renderAt('/hub/plans?cityId=c1&cityName=Berlin');
    expect(screen.getByTestId('trips-workspace')).toBeTruthy();
  });

  it('lets an explicit Calendar section override a geographic seed', () => {
    renderAt('/hub/plans?section=calendar&cityId=c1');
    expect(screen.queryByTestId('trips-workspace')).toBeNull();
  });

  it('honours an explicit desktop-style calendar view on mobile', () => {
    renderAt('/hub/plans?view=month');
    expect(screen.getByRole('grid')).toBeTruthy();
  });
});
