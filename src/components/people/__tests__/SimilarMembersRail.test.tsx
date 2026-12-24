import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
import type { SimilarMember } from '@/hooks/useSimilarMembers';

const auth = { user: { id: 'me' } as { id: string } | null };
let profile: { privacy_settings: Record<string, unknown> } | null = null;
let result: { data?: SimilarMember[]; isLoading: boolean; isError: boolean } = {
  data: [],
  isLoading: false,
  isError: false,
};

// Resolves {{vars}} and i18next's _one/_other plural defaults, so assertions
// read real copy rather than templates.
vi.mock('@/hooks/useUserInterests', () => ({ useSharedInterests: () => ({ data: undefined }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: string | Record<string, unknown>) => {
      if (typeof opts === 'string') return opts;
      const count = opts?.count as number | undefined;
      const template =
        (count !== undefined &&
          ((count === 1 ? opts?.defaultValue_one : opts?.defaultValue_other) as string)) ||
        (opts?.defaultValue as string) ||
        key;
      return template.replace(/\{\{(\w+)\}\}/g, (_m, name) => String(opts?.[name] ?? ''));
    },
  }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@/hooks/useProfile', () => ({ useProfile: () => ({ profile }) }));
vi.mock('@/hooks/useSimilarMembers', () => ({ useSimilarMembers: () => result }));

import { SimilarMembersRail } from '../SimilarMembersRail';
import { isShownInSimilar } from '@/lib/similarMembers';

const wrap = (ui: ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

const member = (over: Partial<SimilarMember> = {}): SimilarMember => ({
  userId: 'u2',
  displayName: 'Robin',
  username: 'robin',
  avatarUrl: null,
  score: 40,
  reasons: [
    { kind: 'vibes', items: ['family-friendly', 'drag'] },
    { kind: 'languages', items: ['de'] },
    { kind: 'groups', count: 2 },
  ],
  ...over,
});

beforeEach(() => {
  auth.user = { id: 'me' };
  profile = { privacy_settings: { profile_visibility: 'public' } };
  result = { data: [], isLoading: false, isError: false };
});

describe('SimilarMembersRail', () => {
  it('shows each member with the named reasons and no percentage', () => {
    result = { data: [member()], isLoading: false, isError: false };
    wrap(<SimilarMembersRail />);
    expect(screen.getByRole('heading', { name: /things in common/i })).toBeInTheDocument();
    expect(screen.getByText('Robin')).toBeInTheDocument();
    expect(screen.getByText('family friendly, drag')).toBeInTheDocument();
    expect(screen.getByText('2 shared groups')).toBeInTheDocument();
    expect(screen.queryByText(/% match/)).toBeNull();
  });

  it('caps a card at three reasons', () => {
    result = {
      data: [
        member({
          reasons: [
            { kind: 'vibes', items: ['drag'] },
            { kind: 'friends', count: 1 },
            { kind: 'groups', count: 1 },
            { kind: 'events', count: 3 },
          ],
        }),
      ],
      isLoading: false,
      isError: false,
    };
    wrap(<SimilarMembersRail />);
    expect(screen.getByText('1 mutual friend')).toBeInTheDocument();
    expect(screen.queryByText('3 shared events')).toBeNull();
  });

  it('full variant: says what would fill an empty list', () => {
    wrap(<SimilarMembersRail />);
    expect(screen.getByText(/no members in common yet/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /add your interests/i })).toHaveAttribute(
      'href',
      '/settings/profile',
    );
  });

  it('compact variant renders nothing when empty', () => {
    const { container } = wrap(<SimilarMembersRail variant="compact" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('nudges a private member who is not opted in, and only them', () => {
    profile = { privacy_settings: { profile_visibility: 'private' } };
    const { unmount } = wrap(<SimilarMembersRail />);
    expect(screen.getByRole('link', { name: /show me to members/i })).toHaveAttribute(
      'href',
      '/settings/privacy?field=show_in_similar',
    );
    unmount();
    profile = { privacy_settings: { profile_visibility: 'private', show_in_similar: true } };
    wrap(<SimilarMembersRail />);
    expect(screen.queryByRole('link', { name: /show me to members/i })).toBeNull();
  });

  it('renders nothing signed out', () => {
    auth.user = null;
    const { container } = wrap(<SimilarMembersRail />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('isShownInSimilar', () => {
  it('is on for member-visible profiles and for an explicit opt-in only', () => {
    expect(isShownInSimilar({ profile_visibility: 'public' })).toBe(true);
    expect(isShownInSimilar({ profile_visibility: 'community' })).toBe(true);
    expect(isShownInSimilar({ profile_visibility: 'private' })).toBe(false);
    expect(isShownInSimilar({ profile_visibility: 'private', show_in_similar: true })).toBe(true);
  });
});
