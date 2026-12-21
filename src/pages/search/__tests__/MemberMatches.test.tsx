import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemberMatches } from '../MemberMatches';

let user: { id: string } | null = null;
const query = vi.fn();
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user }) }));
vi.mock('@/hooks/useUserDirectoryQuery', async (orig) => ({
  ...(await orig<typeof import('@/hooks/useUserDirectoryQuery')>()),
  useUserDirectoryQuery: (args: unknown) => {
    query(args);
    return {
      data: [
        { user_id: 'me', display_name: 'Me' },
        { user_id: 'u1', display_name: 'Alex Bern', location: 'Bern' },
      ],
    };
  },
}));

const renderIt = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <MemberMatches query="bern" />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('MemberMatches', () => {
  it('renders nothing and does not query for signed-out visitors', () => {
    user = null;
    const { container } = renderIt();
    expect(container).toBeEmptyDOMElement();
    expect(query).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }));
  });

  it('lists matching members for signed-in users, without the viewer', () => {
    user = { id: 'me' };
    renderIt();
    expect(screen.getByRole('heading', { name: /Members/ })).toBeInTheDocument();
    expect(screen.getByText('Alex Bern')).toBeInTheDocument();
    expect(screen.queryByText('Me')).toBeNull();
    expect(screen.getByRole('link', { name: /See all members/ })).toHaveAttribute(
      'href',
      '/search?q=bern&scope=members',
    );
  });
});
