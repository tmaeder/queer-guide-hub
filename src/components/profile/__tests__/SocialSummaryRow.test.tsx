import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { SocialSummary } from '@/hooks/useSocialSummary';

let summary: SocialSummary | undefined;
vi.mock('@/hooks/useSocialSummary', () => ({
  useSocialSummary: () => ({ data: summary }),
}));
vi.mock('@/components/routing/LocalizedLink', () => ({
  LocalizedLink: ({
    to,
    children,
    className,
  }: {
    to: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

import { SocialSummaryRow } from '../SocialSummaryRow';

function renderRow(isOwnProfile = false) {
  return render(<SocialSummaryRow userId="u1" isOwnProfile={isOwnProfile} />);
}

describe('SocialSummaryRow', () => {
  beforeEach(() => {
    summary = undefined;
  });

  it('shows the friend count and the mutual count', () => {
    summary = {
      friends: 12,
      mutual: 3,
      groups: 0,
      posts: 0,
      friendsDisplay: null,
      groupsDisplay: null,
    };
    renderRow();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('friends')).toBeInTheDocument();
    expect(screen.getByText(/3 mutual/)).toBeInTheDocument();
  });

  it('hides the mutual line when there are none or it does not apply', () => {
    summary = {
      friends: 5,
      mutual: 0,
      groups: 1,
      posts: 0,
      friendsDisplay: null,
      groupsDisplay: null,
    };
    const { rerender } = renderRow();
    expect(screen.queryByText(/mutual/)).not.toBeInTheDocument();

    summary = {
      friends: 5,
      mutual: null,
      groups: 1,
      posts: 0,
      friendsDisplay: null,
      groupsDisplay: null,
    };
    rerender(<SocialSummaryRow userId="u1" isOwnProfile />);
    expect(screen.queryByText(/mutual/)).not.toBeInTheDocument();
  });

  it('renders nothing when every count is zero', () => {
    summary = {
      friends: 0,
      mutual: null,
      groups: 0,
      posts: 0,
      friendsDisplay: null,
      groupsDisplay: null,
    };
    const { container } = renderRow();
    expect(container).toBeEmptyDOMElement();
  });

  it('leaves out a count the member hid (NULL from the RPC)', () => {
    summary = {
      friends: null,
      mutual: null,
      groups: 4,
      posts: 0,
      friendsDisplay: 'hidden',
      groupsDisplay: 'count',
    };
    renderRow();
    expect(screen.queryByText(/friend/)).not.toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('groups')).toBeInTheDocument();
  });

  it('drops friends and groups in an owner preview that hides them', () => {
    summary = {
      friends: 9,
      mutual: null,
      groups: 2,
      posts: 3,
      friendsDisplay: 'hidden',
      groupsDisplay: 'hidden',
    };
    render(<SocialSummaryRow userId="u1" isOwnProfile hideFriends hideGroups />);
    expect(screen.queryByText('9')).not.toBeInTheDocument();
    expect(screen.queryByText('2')).not.toBeInTheDocument();
    expect(screen.getByText('posts')).toBeInTheDocument();
  });
});
