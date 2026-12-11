import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('@/components/layout/PageLoadingState', () => ({
  PageLoadingState: () => <div>Loading...</div>,
}));

import { GroupCard } from '../GroupCard';

function makeGroup(overrides: Record<string, unknown> = {}) {
  return {
    id: 'g-1',
    name: 'Zurich Queers',
    description: 'Community group for LGBTQ+ folks in Zurich',
    image_url: null,
    is_private: false,
    member_count: 42,
    rules: null,
    created_by: 'u-1',
    created_at: '2024-01-01',
    updated_at: '2024-01-01',
    tags: ['zurich', 'community'],
    user_role: undefined,
    is_member: false,
    ...overrides,
  };
}

describe('GroupCard', () => {
  it('should render group name', () => {
    render(
      <MemoryRouter>
        <GroupCard
          group={makeGroup() as unknown as React.ComponentProps<typeof GroupCard>['group']}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('Zurich Queers')).toBeInTheDocument();
  });

  it('should render member count', () => {
    render(
      <MemoryRouter>
        <GroupCard
          group={makeGroup() as unknown as React.ComponentProps<typeof GroupCard>['group']}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('members')).toBeInTheDocument();
  });

  it('should render description', () => {
    render(
      <MemoryRouter>
        <GroupCard
          group={makeGroup() as unknown as React.ComponentProps<typeof GroupCard>['group']}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(/community group/i)).toBeInTheDocument();
  });

  it('should render tags', () => {
    render(
      <MemoryRouter>
        <GroupCard
          group={makeGroup() as unknown as React.ComponentProps<typeof GroupCard>['group']}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('zurich')).toBeInTheDocument();
    expect(screen.getByText('community')).toBeInTheDocument();
  });

  it('should show Join button when not a member', () => {
    render(
      <MemoryRouter>
        <GroupCard
          group={makeGroup() as unknown as React.ComponentProps<typeof GroupCard>['group']}
          onJoin={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Join' })).toBeInTheDocument();
  });

  it('should show Leave button when a member', () => {
    render(
      <MemoryRouter>
        <GroupCard
          group={
            makeGroup({ is_member: true }) as unknown as React.ComponentProps<
              typeof GroupCard
            >['group']
          }
          onLeave={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Leave' })).toBeInTheDocument();
  });

  it('should show loading skeleton when loading', () => {
    render(
      <MemoryRouter>
        <GroupCard loading />
      </MemoryRouter>,
    );
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('should link to group detail page', () => {
    render(
      <MemoryRouter>
        <GroupCard
          group={makeGroup() as unknown as React.ComponentProps<typeof GroupCard>['group']}
        />
      </MemoryRouter>,
    );
    const links = screen.getAllByRole('link');
    expect(links.some((l) => l.getAttribute('href') === '/meet/groups/g-1')).toBe(true);
  });

  it('should show Request to Join for private non-member without pending request', () => {
    render(
      <MemoryRouter>
        <GroupCard
          group={
            makeGroup({ is_private: true }) as unknown as React.ComponentProps<
              typeof GroupCard
            >['group']
          }
          onRequestJoin={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Request to join' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Join' })).not.toBeInTheDocument();
  });

  it('should show Requested (disabled) for private non-member with pending request', () => {
    render(
      <MemoryRouter>
        <GroupCard
          group={
            makeGroup({
              is_private: true,
              has_pending_request: true,
            }) as unknown as React.ComponentProps<typeof GroupCard>['group']
          }
          onRequestJoin={vi.fn()}
        />
      </MemoryRouter>,
    );
    const btn = screen.getByRole('button', { name: /Requested/i });
    expect(btn).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Request to join' })).not.toBeInTheDocument();
    expect(screen.getByText('Pending')).toBeInTheDocument();
  });

  it('should show +N more for excess tags', () => {
    render(
      <MemoryRouter>
        <GroupCard
          group={
            makeGroup({ tags: ['a', 'b', 'c', 'd', 'e'] }) as unknown as React.ComponentProps<
              typeof GroupCard
            >['group']
          }
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('+2 more')).toBeInTheDocument();
  });

  it('leads with text without a picture and retains the badge over a real photo', () => {
    const G = (o: Record<string, unknown>) =>
      makeGroup(o) as unknown as React.ComponentProps<typeof GroupCard>['group'];
    const bare = render(
      <MemoryRouter>
        <GroupCard group={G({})} />
      </MemoryRouter>,
    );
    expect(bare.container.querySelector('[data-fallback="station"]')).toBeNull();
    expect(bare.container.querySelector('img')).toBeNull();
    expect(bare.container.querySelector('[data-station-badge]')).toBeNull();

    const pic = render(
      <MemoryRouter>
        <GroupCard group={G({ image_url: 'https://example.com/g.jpg' })} />
      </MemoryRouter>,
    );
    expect(pic.container.querySelector('[data-station-badge="community"]')).not.toBeNull();
  });

  it('does not invent an "active" member count', () => {
    render(
      <MemoryRouter>
        <GroupCard
          group={makeGroup() as unknown as React.ComponentProps<typeof GroupCard>['group']}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByText(/active/i)).toBeNull();
  });

  it('offers a labelled sign-in that returns to the current page when signed out', () => {
    render(
      <MemoryRouter initialEntries={['/meet/groups?tab=popular']}>
        <GroupCard
          group={makeGroup() as unknown as React.ComponentProps<typeof GroupCard>['group']}
          isAuthenticated={false}
        />
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', { name: 'Sign in to join' });
    expect(link).toHaveAttribute('href', '/auth?redirect=%2Fmeet%2Fgroups%3Ftab%3Dpopular');
    expect(link).toHaveTextContent('Sign in to join');
  });

  it('labels only what is not the default: private groups and cities', () => {
    const { rerender } = render(
      <MemoryRouter>
        <GroupCard
          group={makeGroup() as unknown as React.ComponentProps<typeof GroupCard>['group']}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByText(/public group/i)).not.toBeInTheDocument();
    rerender(
      <MemoryRouter>
        <GroupCard
          group={
            makeGroup({ is_private: true, city: 'Zurich' }) as unknown as React.ComponentProps<
              typeof GroupCard
            >['group']
          }
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('Private group · Zurich')).toBeInTheDocument();
  });

  describe('mine variant', () => {
    const G = (o: Record<string, unknown>) =>
      makeGroup({ is_member: true, user_role: 'member', ...o }) as unknown as React.ComponentProps<
        typeof GroupCard
      >['group'];

    it('leads with Open group and keeps Leave behind a confirmation', () => {
      const onLeave = vi.fn();
      render(
        <MemoryRouter>
          <GroupCard group={G({})} variant="mine" onLeave={onLeave} />
        </MemoryRouter>,
      );
      expect(screen.getByRole('link', { name: 'Open group' })).toHaveAttribute(
        'href',
        '/meet/groups/g-1',
      );
      fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
      expect(onLeave).not.toHaveBeenCalled();
      const dialog = screen.getByRole('alertdialog');
      // The test env has no i18next instance, so interpolation is not applied here.
      expect(dialog).toHaveTextContent(/You can join again anytime/);
      fireEvent.click(
        screen.getAllByRole('button', { name: 'Leave' }).find((b) => dialog.contains(b))!,
      );
      expect(onLeave).toHaveBeenCalledWith('g-1');
    });

    it('does not badge a plain member, but labels admins', () => {
      const { rerender } = render(
        <MemoryRouter>
          <GroupCard group={G({})} variant="mine" />
        </MemoryRouter>,
      );
      expect(screen.queryByText('member')).toBeNull();
      rerender(
        <MemoryRouter>
          <GroupCard group={G({ user_role: 'admin' })} variant="mine" />
        </MemoryRouter>,
      );
      expect(screen.getByText('Admin')).toBeInTheDocument();
      expect(screen.queryByText('admin')).toBeNull();
    });
  });
});
