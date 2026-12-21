/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, fallback: string, vars?: Record<string, unknown>) =>
      fallback.replace(/\{\{(\w+)\}\}/g, (_m, v: string) => String(vars?.[v] ?? '')),
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));

const { fetchNextPage } = vi.hoisted(() => ({ fetchNextPage: vi.fn() }));

vi.mock('@/hooks/useTagContent', () => ({
  useCatalogueKnowledgeLinkPages: (_tagId: string, enabled: boolean) => ({
    hasNextPage: enabled,
    fetchNextPage,
    data: enabled
      ? {
          pages: [
            {
              links: [
                {
                  entity_id: 'g1',
                  content_type: 'guide',
                  slug: 'pride-travel',
                  title: 'Pride travel guide',
                },
                {
                  entity_id: 'g2',
                  content_type: 'guide',
                  slug: 'festival-guide',
                  title: 'Festival guide',
                },
              ],
            },
          ],
        }
      : undefined,
  }),
  useCatalogueKnowledgeLinks: () => ({
    data: [
      {
        entity_id: 'p1',
        content_type: 'cms_page',
        slug: 'pride-history',
        title: 'Pride history',
      },
      {
        entity_id: 'g1',
        content_type: 'guide',
        slug: 'pride-travel',
        title: 'Pride travel guide',
      },
      {
        entity_id: 'n1',
        content_type: 'news',
        slug: 'pride-march',
        title: 'Pride march draws record crowd',
      },
      {
        entity_id: 'c1',
        content_type: 'competition',
        slug: 'drag-series/rpdr-us',
        title: 'Drag Race',
      },
      {
        entity_id: 'e1',
        content_type: 'competition_edition',
        slug: 'drag-series/us-2',
        title: 'Drag Race season two',
      },
      { entity_id: 'post1', content_type: 'community_post', slug: null, title: 'Community notes' },
      { entity_id: 'trip1', content_type: 'trip', slug: null, title: 'Public trip itinerary' },
    ],
  }),
  useTagContent: () => ({
    isLoading: false,
    data: {
      venues: [],
      events: [],
      personalities: [],
      marketplace: [],
      queer_villages: [],
      groups: [],
      news: [
        {
          id: 'n1',
          title: 'Pride march draws record crowd',
          excerpt: null,
          published_at: null,
          image_url: null,
          url: 'https://example-paper.test/pride',
          news_sources: { name: 'Example Paper' },
        },
        {
          id: 'n2',
          title: 'Unsourced item',
          excerpt: null,
          published_at: null,
          image_url: null,
          url: 'https://elsewhere.test/a',
          news_sources: null,
        },
      ],
    },
  }),
}));

import { TagLinkedContent } from '../TagLinkedContent';

describe('TagLinkedContent — news handoff', () => {
  it('labels publisher articles as external and opens them in a new tab', () => {
    render(
      <MemoryRouter>
        <TagLinkedContent tagId="t1" tagName="Pride" tagSlug="pride" />
      </MemoryRouter>,
    );
    expect(screen.getByText('At Example Paper ↗')).toBeInTheDocument();
    const link = screen.getByRole('link', {
      name: 'Pride march draws record crowd, at Example Paper (opens in a new tab)',
    });
    expect(link).toHaveAttribute('href', 'https://example-paper.test/pride');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    expect(screen.getByText('External article ↗')).toBeInTheDocument();
  });

  it('adds links to catalogue formats without duplicating the news links', () => {
    render(
      <MemoryRouter>
        <TagLinkedContent tagId="t1" tagName="Pride" tagSlug="pride" />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Pride travel guide' })).toHaveAttribute(
      'href',
      '/guides/pride-travel',
    );
    expect(screen.getByRole('link', { name: 'Pride history' })).toHaveAttribute(
      'href',
      '/p/pride-history',
    );
    expect(screen.getAllByRole('link', { name: /Pride march draws record crowd/ })).toHaveLength(1);
  });

  it('routes linked competitions, seasons, posts, and trips to supported pages', () => {
    render(
      <MemoryRouter>
        <TagLinkedContent tagId="t1" tagName="Pride" tagSlug="pride" />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Drag Race' })).toHaveAttribute(
      'href',
      '/competitions/drag-series?competition=rpdr-us',
    );
    expect(screen.getByRole('link', { name: 'Drag Race season two' })).toHaveAttribute(
      'href',
      '/competitions/drag-series?season=us-2',
    );
    expect(screen.getByRole('link', { name: 'Community notes' })).toHaveAttribute(
      'href',
      '/posts/post1',
    );
    expect(screen.getByRole('link', { name: 'Public trip itinerary' })).toHaveAttribute(
      'href',
      '/trips/trip1',
    );
  });

  it('loads catalogue links beyond the preview and requests another page', () => {
    render(
      <MemoryRouter>
        <TagLinkedContent tagId="t1" tagName="Pride" tagSlug="pride" />
      </MemoryRouter>,
    );

    expect(screen.queryByRole('link', { name: 'Festival guide' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(screen.getByRole('link', { name: 'Festival guide' })).toHaveAttribute(
      'href',
      '/guides/festival-guide',
    );
    expect(screen.getAllByRole('link', { name: 'Pride travel guide' })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(fetchNextPage).toHaveBeenCalledOnce();
  });
});
