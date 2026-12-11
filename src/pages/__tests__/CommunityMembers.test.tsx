/**
 * @vitest-environment jsdom
 */
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { authState } = vi.hoisted(() => ({
  authState: { user: { id: 'user-1' } as { id: string } | null, loading: false },
}));

vi.mock('@/components/meet/MeetNav', () => ({ MeetNavBar: () => null }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => authState }));
vi.mock('@/hooks/useMeta', () => ({ useMeta: () => {} }));
vi.mock('@/hooks/useIntentLocation', () => ({
  useIntentLocation: () => ({ cityId: undefined, loading: false }),
}));
vi.mock('../UserDirectory', () => ({
  default: ({ leading }: { leading?: ReactNode }) => (
    <div>
      {leading}
      <div>member directory</div>
    </div>
  ),
}));

import Community from '../Community';

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname + loc.search}</div>;
}

function renderMembers(path = '/meet/members') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/meet/members" element={<Community tab="members" />} />
        <Route path="/meet/dating" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  authState.user = { id: 'user-1' };
});

describe('Community members (/meet/members): one People list, Dating as a filter', () => {
  it('offers Dating as an unpressed toggle that keeps city context', async () => {
    renderMembers('/meet/members?cityId=c1');
    expect(screen.getByRole('heading', { level: 1, name: 'People' })).toBeInTheDocument();
    expect(await screen.findByText('member directory')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'People view' })).not.toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'Dating' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(screen.getByTestId('where').textContent).toBe('/meet/dating?cityId=c1');
  });

  it('shows signed-out visitors the list without the Dating toggle', async () => {
    authState.user = null;
    renderMembers();
    expect(screen.getByRole('heading', { level: 1, name: 'People' })).toBeInTheDocument();
    expect(await screen.findByText('member directory')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dating' })).not.toBeInTheDocument();
  });
});
