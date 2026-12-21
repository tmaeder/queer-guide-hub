/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expectNoNestedInteractive } from '@/test/test-utils';

const state = vi.hoisted(() => ({
  me: null as Record<string, unknown> | null,
  cards: [] as Record<string, unknown>[],
  liked: [] as string[],
  matches: [] as { other_id: string }[],
  ranked: [] as { userId: string; score: number; shared: Record<string, number> }[],
}));

vi.mock('@/hooks/useDatingMatching', () => ({
  useDatingMatchingSettings: () => ({ data: {}, isLoading: false }),
}));
vi.mock('@/hooks/useIntimateProfile', () => ({
  useMyIntimateProfile: () => ({ data: state.me, isLoading: false }),
  useIntimateDiscovery: () => ({ data: state.cards, isLoading: false }),
}));

// useIntimateMatches reaches useAuth (via useMyIntimateLikes); mock it so the
// component renders without an AuthProvider, mirroring the profile-hook mock.
vi.mock('@/hooks/useIntimateMatches', () => ({
  useIntimateMatches: () => ({ data: state.matches }),
  useMyIntimateLikes: () => ({ data: state.liked }),
  useMyIntimatePasses: () => ({ data: [] }),
  useLikeTarget: () => ({ mutate: vi.fn(), isPending: false }),
  usePassTarget: () => ({ mutate: vi.fn(), isPending: false }),
  useIncomingLikeListener: () => {},
}));
vi.mock('@/hooks/usePeopleDiscovery', () => ({
  usePeopleDiscovery: () => ({ data: state.ranked }),
}));
vi.mock('@/hooks/useHankySignals', () => ({
  useMyHankySignals: () => ({ data: {} }),
  useHankyVariants: () => ({ data: [] }),
}));
vi.mock('@/hooks/useKinkTaxonomy', () => ({
  useKinkTaxonomy: () => ({ data: undefined, isLoading: false, isError: false }),
}));
vi.mock('@/hooks/useNearMe', () => ({ useNearMe: () => ({ liveStatus: null }) }));
vi.mock('@/components/people/LivePresenceControl', () => ({ LivePresenceControl: () => null }));

import IntimateDiscovery from '../IntimateDiscovery';
import { tileMeta } from '@/lib/intimate/tileMeta';

const card = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  user_id: id,
  display_name: name,
  avatar_url: null,
  discovery_city_id: null,
  role: ['vers'],
  into_tags: [],
  body_type: null,
  age_band: '30-34',
  height_cm: null,
  last_active_at: '2020-01-01T00:00:00Z',
  ...extra,
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <IntimateDiscovery embedded />
    </MemoryRouter>,
  );

beforeEach(() => {
  state.me = { id: 'me', opted_in_at: '2026-01-01' };
  state.cards = [];
  state.liked = [];
  state.matches = [];
  state.ranked = [];
});

describe('tileMeta', () => {
  it('puts role first, spaces compound roles and uses an en dash for the age band', () => {
    expect(tileMeta({ role: ['vers-top'], age_band: '25-29' })).toBe('Vers top · 25–29');
    expect(tileMeta({ role: ['top', 'vers'], age_band: null })).toBe('Top, vers');
    expect(tileMeta({ role: [], age_band: '18' })).toBe('18');
    expect(tileMeta({ role: [], age_band: null })).toBe('');
  });
});

describe('IntimateDiscovery', () => {
  it('asks a member who is not opted in to get started', () => {
    state.me = null;
    renderPage();
    expect(screen.getByRole('button', { name: 'Set matching preferences' })).toBeInTheDocument();
  });

  it('keeps the Dating toggle reachable when not opted in, so the reader can switch back', () => {
    state.me = null;
    render(
      <MemoryRouter>
        <IntimateDiscovery embedded leading={<button type="button">Dating toggle</button>} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Dating toggle' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set matching preferences' })).toBeInTheDocument();
  });

  it('shows people as tiles that open the dating tab, with a like button each', () => {
    state.cards = [card('a', 'Sam'), card('b', 'Kai'), card('c', 'Lio')];
    state.liked = ['b'];
    state.matches = [{ other_id: 'c' }];
    state.ranked = [{ userId: 'a', score: 42, shared: {} }];
    const { container } = renderPage();

    expect(screen.getByText('3 people')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sam' }).getAttribute('href')).toBe('/user/a/dating');
    expect(screen.queryByText('42%')).not.toBeInTheDocument();
    // Said once, on the count line, not repeated on every tile.
    expect(screen.getAllByText(/meet mutual requirements/i)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Like Sam' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByRole('button', { name: 'Liked Kai' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Lio/ })).toBeNull();
    expect(screen.getByText('Match')).toBeInTheDocument();
    expectNoNestedInteractive(container);
  });

  it('Face photos keeps only people whose photo the photo check found a face in', () => {
    const photo = 'https://img.queer.guide/avatars/p.webp';
    state.cards = [
      card('a', 'Sam', { avatar_url: `${photo}#qg-face=1` }),
      card('b', 'Kai', { avatar_url: `${photo}#qg-face=0` }),
      card('c', 'Lio', { avatar_url: photo }),
    ];
    renderPage();
    expect(screen.getByText('3 people')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Face photos' }));
    expect(screen.getByRole('button', { name: 'Face photos' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText('1 person')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sam' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Kai' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Lio' })).toBeNull();
  });

  it('marks members active in the last half hour', () => {
    state.cards = [card('a', 'Sam', { last_active_at: new Date().toISOString() })];
    renderPage();
    expect(screen.getByText('Active now')).toBeInTheDocument();
  });
});
