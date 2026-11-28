/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, d?: string, o?: Record<string, unknown>) =>
      (d ?? _k).replace(/{{(\w+)}}/g, (m, k: string) => (o?.[k] != null ? String(o[k]) : m)),
  }),
}));

const { profileMock } = vi.hoisted(() => ({ profileMock: vi.fn() }));
vi.mock('@/hooks/useNewsSourceProfile', () => ({
  useNewsSourceProfile: () => ({ data: profileMock() }),
}));

import { articleEnding, SourceCard } from '../NewsDetail.parts';

describe('articleEnding', () => {
  // One ending continuation per page. A cut excerpt gets the prominent
  // "continue" link, which already names the publisher — no second sentence.
  it('a truncated article ends on one prominent continue link that names the source', () => {
    const e = articleEnding({ isPodcast: false, truncated: true, sourceName: 'LGBTQ Nation' });
    expect(e.prominent).toBe(true);
    expect(e.lead).toBeNull();
    expect(e.link.key).toBe('newsDetail.continueAtSource');
    expect(e.link.values).toEqual({ source: 'LGBTQ Nation' });
  });

  it('a complete article ends on a quiet credit with one link', () => {
    const e = articleEnding({ isPodcast: false, truncated: false, sourceName: 'Them' });
    expect(e.prominent).toBe(false);
    expect(e.lead?.key).toBe('newsDetail.originallyPublishedBy');
    expect(e.link.key).toBe('newsDetail.viewOriginal');
  });

  it('a podcast episode credits the show and links its original episode', () => {
    const e = articleEnding({ isPodcast: true, truncated: true, sourceName: 'JOY Drive' });
    expect(e.prominent).toBe(false);
    expect(e.lead?.values).toEqual({ source: 'JOY Drive' });
    expect(e.link.key).toBe('podcasts.originalEpisode');
  });

  it('falls back to generic copy without a source name', () => {
    const e = articleEnding({ isPodcast: false, truncated: true, sourceName: '' });
    expect(e.lead).toBeNull();
    expect(e.link.key).toBe('newsDetail.continueAtSourceGeneric');
  });
});

function renderCard(isPodcast: boolean) {
  return render(
    <MemoryRouter>
      <SourceCard
        sourceName="JOY Drive with Warren"
        sourceUrl="https://joy.org.au/drive"
        sourceId="src-1"
        isPodcast={isPodcast}
      />
    </MemoryRouter>,
  );
}

describe('SourceCard', () => {
  it('counts a podcast’s items as episodes and sends "More from" to the show page', () => {
    profileMock.mockReturnValue({
      description: null,
      websiteUrl: null,
      logoUrl: null,
      orgSlug: null,
      articleCount: 264,
      podcastShowSlug: 'joy-drive-with-warren',
    });
    renderCard(true);
    expect(screen.getByText('264 episodes on Queer Guide')).toBeInTheDocument();
    expect(screen.queryByText(/articles on Queer Guide/)).toBeNull();
    expect(screen.getByRole('link', { name: 'More from JOY Drive with Warren' })).toHaveAttribute(
      'href',
      '/podcasts/joy-drive-with-warren',
    );
  });

  it('keeps an article publisher on the source-filtered archive', () => {
    profileMock.mockReturnValue({
      description: null,
      websiteUrl: null,
      logoUrl: null,
      orgSlug: null,
      articleCount: 12,
      podcastShowSlug: null,
    });
    renderCard(false);
    expect(screen.getByText('12 articles on Queer Guide')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'More from JOY Drive with Warren' })).toHaveAttribute(
      'href',
      '/news/all?source=src-1',
    );
  });
});
