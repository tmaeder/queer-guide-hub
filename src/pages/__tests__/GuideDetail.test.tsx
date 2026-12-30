/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';

const { useGuideMock } = vi.hoisted(() => ({ useGuideMock: vi.fn() }));

vi.mock('@/hooks/useGuides', async (orig) => {
  const actual = await orig<typeof import('../../hooks/useGuides')>();
  return { ...actual, useGuide: useGuideMock };
});
vi.mock('@/hooks/useCulturalGraph', () => ({ useCulturalContext: () => ({ data: [] }) }));
vi.mock('@/hooks/useGuideReadTracker', () => ({ useGuideReadTracker: () => {} }));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => vi.fn() }));
vi.mock('@/components/share/ShareMenu', () => ({ ShareMenu: () => null }));
vi.mock('@/components/guides/QuestModule', () => ({
  QuestModule: () => <section data-testid="quest-module" />,
}));
vi.mock('@/components/guides/GuidePickBlock', () => ({
  GuidePickBlock: ({ index }: { index: number }) => <div id={`pick-${index + 1}`} />,
  GuideComparisonTable: () => null,
}));
vi.mock('@/components/admin/AdminEditButton', () => ({
  AdminEditButton: (p: { contentType: string; contentId: string; exportable?: boolean }) => (
    <span
      data-testid="admin-edit"
      data-type={p.contentType}
      data-id={p.contentId}
      data-exportable={String(Boolean(p.exportable))}
    />
  ),
}));

import GuideDetail from '../GuideDetail';

function renderAt(slug: string) {
  return render(
    <MemoryRouter initialEntries={[`/guides/${slug}`]}>
      <Routes>
        <Route path="/guides/:slug" element={<GuideDetail />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('GuideDetail — SEO', () => {
  it('noindexes an unknown slug instead of shipping the fallback "Guide" title indexable', async () => {
    // The not-found branch (`error || !data`) rendered `EmptyState` with
    // "Guide not found." but `useMeta` was called with the loading-branch
    // shape (`data?.guide?.title ?? 'Guide'` — the fallback title, not the
    // not-found one) and no `noIndex` at all: same soft-404 shape as
    // TagDetail's fix.
    useGuideMock.mockReturnValue({ data: null, isLoading: false, error: null });
    renderAt('dead-slug');
    await screen.findByText(/Guide not found/i);
    await waitFor(() => {
      expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(
        'noindex,nofollow',
      );
    });
    expect(document.title).not.toMatch(/^Guide \|/);
  });

  it('leaves a loading guide un-noindexed while the fetch is in flight', () => {
    useGuideMock.mockReturnValue({ data: undefined, isLoading: true, error: null });
    renderAt('some-guide');
    expect(document.querySelector('meta[name="robots"]')).toBeNull();
  });
});

describe('GuideDetail — admin menu', () => {
  it('opts the guide admin menu into the record export', async () => {
    useGuideMock.mockReturnValue({
      data: {
        guide: {
          id: 'g1',
          format: 'guide',
          slug: 'berlin',
          title: 'Berlin',
          dek: null,
          intro_md: null,
          hero_image_path: null,
          category: null,
          primary_entity_type: null,
          city_id: null,
          audience_tags: [],
          status: 'published',
          starts_at: null,
          ends_at: null,
          criteria: {},
          recap_article_id: null,
          published_at: null,
          reading_time_min: null,
          pick_count: 0,
          review_due_at: null,
          is_featured: false,
          safety_gated: false,
          meta: {},
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
        picks: [],
        sections: [],
      },
      isLoading: false,
      error: null,
    });
    renderAt('berlin');
    const btn = await screen.findByTestId('admin-edit');
    expect(btn).toHaveAttribute('data-type', 'guides');
    expect(btn).toHaveAttribute('data-id', 'g1');
    expect(btn).toHaveAttribute('data-exportable', 'true');
  });
});

describe('GuideDetail — resolved recommendations', () => {
  it('counts only visible picks and gives a useful state when every target is hidden', async () => {
    useGuideMock.mockReturnValue({
      data: {
        guide: {
          id: 'g2',
          title: 'Verified guide',
          slug: 'verified',
          format: 'guide',
          status: 'published',
          meta: {},
          pick_count: 4,
          audience_tags: [],
          category: null,
          intro_md: 'Evidence is being checked.',
          updated_at: '2026-10-30',
        },
        picks: [{ id: 'p1', entity: null }],
        sections: [],
      },
      isLoading: false,
      error: null,
    });
    renderAt('verified');
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Recommendations are being reviewed',
    );
    expect(screen.queryByText(/4 picks/)).toBeNull();
  });
});

function guideData(overrides: Record<string, unknown>, pickCount: number) {
  return {
    data: {
      guide: {
        id: 'g3',
        title: 'Long guide',
        slug: 'long',
        format: 'guide',
        status: 'published',
        meta: {},
        audience_tags: [],
        category: null,
        intro_md: 'Intro paragraph text.',
        updated_at: '2026-10-30T00:00:00Z',
        last_verified_at: null,
        ...overrides,
      },
      picks: Array.from({ length: pickCount }, (_, i) => ({
        id: `p${i}`,
        entity: { name: `Place ${i + 1}`, href: `/venue/p${i}` },
      })),
      sections: [],
    },
    isLoading: false,
    error: null,
  };
}

function precedes(a: Element, b: Element) {
  return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

describe('GuideDetail — orientation', () => {
  it('puts the contents index of a long guide before the introduction', async () => {
    useGuideMock.mockReturnValue(guideData({}, 5));
    renderAt('long');
    const nav = await screen.findByRole('navigation', { name: 'Contents' });
    expect(nav.querySelectorAll('a[href^="#pick-"]')).toHaveLength(5);
    expect(precedes(nav, screen.getByText('Intro paragraph text.'))).toBe(true);
  });

  it('gives a short guide no contents chrome', async () => {
    useGuideMock.mockReturnValue(guideData({}, 1));
    renderAt('long');
    await screen.findByText('Intro paragraph text.');
    expect(screen.queryByRole('navigation', { name: 'Contents' })).toBeNull();
    expect(screen.getByRole('link', { name: /see the picks/i })).toHaveAttribute(
      'href',
      '#guide-picks',
    );
  });

  it('leads a quest with the challenge module before the introduction', async () => {
    useGuideMock.mockReturnValue(guideData({ format: 'quest' }, 0));
    renderAt('long');
    const quest = await screen.findByTestId('quest-module');
    expect(precedes(quest, screen.getByText('Intro paragraph text.'))).toBe(true);
  });

  it('states the update date once when no source check is recorded', async () => {
    useGuideMock.mockReturnValue(guideData({}, 1));
    renderAt('long');
    await screen.findByText(/Updated/);
    expect(screen.queryByText(/Last updated/)).toBeNull();
  });

  it('keeps the update date in the footer when the header shows the source check', async () => {
    useGuideMock.mockReturnValue(guideData({ last_verified_at: '2026-10-01T00:00:00Z' }, 1));
    renderAt('long');
    expect(await screen.findByText(/Sources checked/)).toBeInTheDocument();
    expect(screen.getByText(/Last updated/)).toBeInTheDocument();
  });
});

it('links credited section photographs and prose to local detail pages', () => {
  useGuideMock.mockReturnValue({
    data: {
      guide: {
        id: 'g3',
        slug: 'music',
        format: 'guide',
        title: 'Music',
        updated_at: '2026-12-29',
        meta: {
          section_photos: {
            first: {
              src: '/images/guides/judy.webp',
              href: '/personalities/judy-garland',
              alt: 'Judy on stage',
              caption: 'Judy Garland',
              credit: 'MGM',
            },
            second: {
              src: '/images/guides/judy.webp',
              href: '//bad.example',
              alt: 'invalid',
              caption: 'Invalid',
              credit: 'unknown',
            },
          },
        },
      },
      picks: [],
      sections: [
        {
          id: 'first',
          kind: 'prose',
          body_md: '[Stonewall](https://queer.guide/history/stonewall-1969)',
        },
        { id: 'second', kind: 'prose', body_md: '## Pride' },
      ],
    },
  });
  renderAt('music');
  expect(screen.getByAltText('Judy on stage').closest('a')).toHaveAttribute(
    'href',
    '/personalities/judy-garland',
  );
  expect(screen.getByText('MGM')).toBeInTheDocument();
  expect(screen.getByText('Stonewall').closest('a')).not.toHaveAttribute('target');
  expect(screen.queryByAltText('invalid')).toBeNull();
});
