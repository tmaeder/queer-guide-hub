/**
 * @vitest-environment jsdom
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/useNewsSavedSearches', () => ({
  useNewsSavedSearches: () => ({ searches: [{ id: '1' }, { id: '2' }] }),
}));

vi.mock('@/components/hub/SavedSearchesList', () => ({
  SavedSearchesList: () => <div data-testid="saved-searches" />,
}));

vi.mock('@/components/profile/tabs/SavedTab', () => ({
  SavedTab: ({
    activeType,
    layout,
    searchCount,
    onTypeChange,
    onLayoutChange,
  }: {
    activeType: string;
    layout: string;
    searchCount: number;
    onTypeChange: (value: string) => void;
    onLayoutChange: (value: string) => void;
  }) => (
    <div data-testid="saved-tab" data-type={activeType} data-layout={layout}>
      <span>{searchCount}</span>
      <button type="button" onClick={() => onTypeChange('venue')}>
        Places
      </button>
      <button type="button" onClick={() => onLayoutChange('grid')}>
        Grid
      </button>
    </div>
  ),
}));

import { SavedModule } from '../SavedModule';

function LocationProbe() {
  const location = useLocation();
  const navigationType = useNavigationType();
  return (
    <output data-testid="location" data-navigation={navigationType}>
      {`${location.pathname}${location.search}`}
    </output>
  );
}

function renderAt(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route
          path="/hub/saved"
          element={
            <>
              <SavedModule />
              <LocationProbe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe('SavedModule URL state', () => {
  beforeEach(() => localStorage.clear());

  it('falls back safely for invalid params and uses the persisted layout', () => {
    localStorage.setItem('qg:hub:saved:layout', 'grid');
    renderAt('/hub/saved?type=unknown&layout=unknown');
    expect(screen.getByTestId('saved-tab')).toHaveAttribute('data-type', 'all');
    expect(screen.getByTestId('saved-tab')).toHaveAttribute('data-layout', 'grid');
    expect(screen.getByText('2')).toBeTruthy();
  });

  it('pushes taxonomy changes using the public query vocabulary', () => {
    renderAt('/hub/saved');
    fireEvent.click(screen.getByRole('button', { name: 'Places' }));
    expect(screen.getByTestId('location').textContent).toBe('/hub/saved?type=places');
    expect(screen.getByTestId('location')).toHaveAttribute('data-navigation', 'PUSH');
  });

  it('persists layout changes and replaces browser history', () => {
    renderAt('/hub/saved?type=events');
    fireEvent.click(screen.getByRole('button', { name: 'Grid' }));
    expect(localStorage.getItem('qg:hub:saved:layout')).toBe('grid');
    expect(screen.getByTestId('location').textContent).toBe('/hub/saved?type=events&layout=grid');
    expect(screen.getByTestId('location')).toHaveAttribute('data-navigation', 'REPLACE');
  });
});
