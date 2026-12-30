/**
 * @vitest-environment jsdom
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/messaging/InboxFilterChips', () => ({
  InboxFilterChips: ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
    <button type="button" data-testid="filter" onClick={() => onChange('alerts')}>
      {value}
    </button>
  ),
}));

vi.mock('@/components/messaging/MessagingInterface', () => ({
  MessagingInterface: ({
    filter,
    search,
    onSearchChange,
  }: {
    filter: string;
    search: string;
    onSearchChange: (value: string) => void;
  }) => (
    <label>
      Search
      <input
        aria-label="Search"
        data-filter={filter}
        value={search}
        onChange={(event) => onSearchChange(event.target.value)}
      />
    </label>
  ),
}));

vi.mock('@/components/layout/AuthGate', () => ({
  AuthGate: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/hooks/useMeta', () => ({ useMeta: () => undefined }));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => vi.fn() }));
import Messages from '@/pages/Messages';

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderAt(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route
          path="/messages"
          element={
            <>
              <Messages />
              <LocationProbe />
            </>
          }
        />
        <Route
          path="/:locale/messages"
          element={
            <>
              <Messages />
              <LocationProbe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe('MessagesModule URL state', () => {
  it('falls back from an invalid filter while retaining the search query', () => {
    renderAt('/messages?filter=unknown&q=hello');
    expect(screen.getByTestId('filter').textContent).toBe('all');
    expect(screen.getByRole('textbox', { name: 'Search' })).toHaveValue('hello');
  });

  it.each([
    ['conversations', 'chats'],
    ['updates', 'alerts'],
    ['matches', 'matches'],
    ['groups', 'groups'],
  ])('accepts the %s deep link', (input, expected) => {
    renderAt(`/messages?filter=${input}&unread=1`);
    expect(screen.getByTestId('filter').textContent).toBe(expected);
    expect(screen.getByTestId('location').textContent).toContain('unread=1');
  });

  it('pushes filter changes and clears selected message parameters', () => {
    renderAt('/messages?conversation=c1&email=e1&tripmail=t1&notification=n1&q=hello');
    fireEvent.click(screen.getByTestId('filter'));
    expect(screen.getByTestId('location').textContent).toBe('/messages?q=hello&filter=alerts');
  });

  it('replaces search state without dropping a locale prefix or filter', () => {
    renderAt('/de/messages?filter=mail');
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), {
      target: { value: 'receipt' },
    });
    expect(screen.getByTestId('location').textContent).toBe('/de/messages?filter=mail&q=receipt');
  });
});
