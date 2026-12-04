import { beforeEach, describe, it, expect, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderWithProviders, screen } from '@/test/test-utils';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_k: string, d?: string) => d ?? _k }),
}));

vi.mock('@/hooks/useMeta', () => ({ useMeta: () => {} }));
// The bands below the fold mount on IntersectionObserver, which never fires in
// jsdom; render them straight away so the band assertions see the real tree.
vi.mock('@/components/home/DeferredSection', () => ({
  DeferredSection: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock('@/hooks/useEditorsPick', () => ({ useEditorsPick: () => newsState.pick }));
vi.mock('@/hooks/useNewsStories', () => ({ useNewsStories: () => ({ stories: [], heroes: [] }) }));
vi.mock('@/hooks/useEntityImageAssets', () => ({
  useEntityImageAssets: () => ({ assets: new Map() }),
}));

type ArticleStub = { id: string; slug: string; title: string; published_at: string };
const newsState = vi.hoisted(() => ({
  articles: [] as ArticleStub[],
  frontArticles: [] as ArticleStub[],
  pick: null as ArticleStub | null,
  loading: false,
  error: null as string | null,
  refetch: vi.fn(),
}));
vi.mock('@/hooks/useNewsFront', () => ({
  useNewsFront: () => ({
    articles: newsState.frontArticles,
    loading: newsState.loading,
    error: newsState.error,
    refetch: newsState.refetch,
  }),
}));
vi.mock('@/hooks/useRealtimeNewsInserts', () => ({
  useRealtimeNewsInserts: () => ({ count: 0, reset: vi.fn() }),
}));
vi.mock('@/hooks/useNews', () => ({
  useNewsArticles: () => ({
    articles: newsState.articles,
    loading: newsState.loading,
    error: newsState.error,
    refetch: newsState.refetch,
  }),
  incrementArticleViews: vi.fn(),
  useNewsSources: () => [],
  useNewsCategories: () => [],
  useNewsCategoryCounts: () => ({ categoryCounts: {}, totalArticles: 0 }),
}));

// Mock all editorial components so tests don't need their deps
vi.mock('@/components/news/editorial/IssueMasthead', () => ({
  IssueMasthead: () => <div data-testid="issue-masthead" />,
}));
vi.mock('@/components/news/editorial/LeadStory', () => ({ LeadStory: () => null }));
vi.mock('@/components/news/editorial/AboveTheFold', () => ({
  AboveTheFold: ({ articles }: { articles: ArticleStub[] }) => (
    <div data-testid="latest-headlines">{articles.map((article) => article.id).join(',')}</div>
  ),
}));
vi.mock('@/components/news/editorial/SectionBand', () => ({ SectionBand: () => null }));
vi.mock('@/components/news/editorial/StoryCollectionsBand', () => ({
  StoryCollectionsBand: () => null,
}));
vi.mock('@/components/news/editorial/WeekInReview', () => ({ WeekInReview: () => null }));
// DeferredSection waits for an IntersectionObserver hit jsdom never delivers;
// render below-the-fold bands immediately so the archive band is testable.
vi.mock('@/components/home/DeferredSection', () => ({
  DeferredSection: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/components/news/editorial/ReaderRail', () => ({ ReaderRail: () => null }));
// ForYouSection calls useForYouNews → useAuth; mock it out like its siblings so
// the page renders without an AuthProvider tree (and survives the full suite).
vi.mock('@/components/news/editorial/ForYouSection', () => ({
  ForYouSection: ({ excludeIds }: { excludeIds: string[] }) => (
    <div data-testid="personalized">{excludeIds.join(',')}</div>
  ),
}));
vi.mock('@/components/routing/LocalizedLink', () => ({
  LocalizedLink: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
}));

import News from '../News';

describe('News page', () => {
  beforeEach(() => {
    newsState.loading = false;
    newsState.articles = [];
    newsState.frontArticles = [];
    newsState.pick = null;
    newsState.error = null;
    newsState.refetch.mockClear();
  });
  it('shows unique latest stories, excluding lead and editor pick', () => {
    const article = (id: string, hour: string): ArticleStub => ({
      id,
      slug: id,
      title: id,
      published_at: `2026-12-04T${hour}:00:00Z`,
    });
    newsState.frontArticles = [
      article('lead', '11'),
      article('newer', '10'),
      article('older', '08'),
    ];
    newsState.articles = [
      article('older', '08'),
      article('middle', '09'),
      article('newer', '10'),
      article('pick', '12'),
    ];
    newsState.pick = article('pick', '12');
    renderWithProviders(<News />);
    expect(screen.getByTestId('latest-headlines')).toHaveTextContent('newer,middle,older');
    expect(screen.getByTestId('personalized')).toHaveTextContent('lead,newer,middle,older,pick');
  });

  it('puts archive discovery before the feed', () => {
    renderWithProviders(<News />);
    expect(screen.getByRole('navigation', { name: 'Browse news' })).toHaveTextContent(
      'Search all news',
    );
  });
  it('announces loading', () => {
    newsState.loading = true;
    renderWithProviders(<News />);
    expect(screen.getByRole('status', { name: 'Loading news' })).toBeInTheDocument();
  });
  it('provides a retry when feeds fail', () => {
    newsState.error = 'Network error';
    renderWithProviders(<News />);
    expect(screen.getByRole('alert')).toHaveTextContent('Some news could not be loaded');
    screen.getByRole('button', { name: 'Try again' }).click();
    expect(newsState.refetch).toHaveBeenCalledTimes(2);
  });
  it('announces an empty feed', () => {
    renderWithProviders(<News />);
    expect(screen.getByRole('status')).toHaveTextContent('No stories available yet');
  });
  it('renders without crashing when articles list is empty', () => {
    renderWithProviders(<News />);
    expect(screen.getByTestId('issue-masthead')).toBeInTheDocument();
  });

  // The archive band is the last thing on the page. While the feed above it
  // loads it would sit in a phone's first viewport and then be pushed down — a
  // 0.48 layout shift on /news (Lighthouse mobile). It renders once loaded.
  it('holds the archive band back while the feed is loading', () => {
    newsState.loading = true;
    renderWithProviders(<News />);
    // Positive control: the page rendered, so the absence below is not an empty tree.
    expect(screen.getByTestId('issue-masthead')).toBeInTheDocument();
    expect(screen.queryByText('Every story we have ever told.')).toBeNull();
    newsState.loading = false;
  });

  it('shows the archive band once the feed has loaded', () => {
    newsState.loading = false;
    // The lower bands mount on approach (DeferredSection); the shared jsdom
    // stub never intersects, so report the section as on screen.
    const saved = window.IntersectionObserver;
    window.IntersectionObserver = class {
      constructor(private cb: IntersectionObserverCallback) {}
      observe() {
        this.cb([{ isIntersecting: true } as IntersectionObserverEntry], this as never);
      }
      disconnect() {}
      unobserve() {}
      takeRecords() {
        return [];
      }
    } as unknown as typeof IntersectionObserver;
    renderWithProviders(<News />);
    window.IntersectionObserver = saved;
    expect(screen.getByText('Every story we have ever told.')).toBeInTheDocument();
  });
});
