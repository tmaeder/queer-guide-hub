/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, d?: string, o?: Record<string, unknown>) =>
      (d ?? _k).replace(/{{(\w+)}}/g, (m, k: string) => (o?.[k] != null ? String(o[k]) : m)),
  }),
}));
vi.mock('@/hooks/useMeta', () => ({ useMeta: () => {} }));
vi.mock('@/hooks/audioPlayerContext', () => ({
  useAudioPlayer: () => ({ play: vi.fn(), playing: false, isCurrent: () => false }),
}));

const episode = {
  id: 'e1',
  slug: 'drive-ep-264',
  title: 'Drive episode 264',
  excerpt: null,
  image_url: null,
  published_at: '2026-11-20T00:00:00Z',
  audio_url: 'https://example.com/264.mp3',
  duration_seconds: 1800,
  media_type: 'podcast',
  source_id: 's1',
  author: null,
};
vi.mock('@/hooks/usePodcasts', () => ({
  usePodcastShow: () => ({
    data: {
      id: 's1',
      name: 'JOY Drive with Warren',
      slug: 'joy-drive',
      description: null,
      website_url: 'https://joy.org.au/drive',
      url: 'https://joy.org.au/drive/feed',
      artwork_url: null,
      episode_count: 264,
      apple_podcasts_url: 'https://podcasts.apple.com/x',
      spotify_url: null,
      youtube_url: null,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  usePodcastEpisodes: () => ({
    data: [episode],
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

import PodcastShow from '../PodcastShow';

function renderShow() {
  return render(
    <MemoryRouter initialEntries={['/podcasts/joy-drive']}>
      <Routes>
        <Route path="/podcasts/:slug" element={<PodcastShow />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('PodcastShow', () => {
  // The header carried "Play latest episode" directly above the latest-episode
  // unit, i.e. two play controls for one episode.
  it('offers exactly one play control for the latest episode', () => {
    renderShow();
    expect(screen.getAllByRole('button', { name: /^Play /i })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Play latest episode/i })).toBeNull();
  });

  it('groups platform, RSS and website links under one Follow heading', () => {
    renderShow();
    const heading = screen.getByRole('heading', { name: 'Follow' });
    const group = within(heading.parentElement as HTMLElement);
    expect(group.getByRole('link', { name: 'Apple Podcasts' })).toBeInTheDocument();
    expect(group.getByRole('link', { name: 'RSS feed' })).toHaveAttribute(
      'href',
      'https://joy.org.au/drive/feed',
    );
    expect(group.getByRole('link', { name: 'Website' })).toBeInTheDocument();
  });

  it('keeps the episode count and archive search', () => {
    renderShow();
    expect(screen.getByText('264 episodes')).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
  });
});
