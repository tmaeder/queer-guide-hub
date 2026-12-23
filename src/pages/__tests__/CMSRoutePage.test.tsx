/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const { useCMSPageMock } = vi.hoisted(() => ({ useCMSPageMock: vi.fn() }));
vi.mock('@/hooks/useCMSPage', () => ({ useCMSPage: useCMSPageMock }));

import CMSRoutePage from '../CMSRoutePage';

function robotsContent() {
  return document.querySelector('meta[name="robots"]')?.getAttribute('content');
}

describe('CMSRoutePage', () => {
  it('renders without crashing', () => {
    useCMSPageMock.mockReturnValue({ data: null, isLoading: false });
    const { container } = render(
      <MemoryRouter>
        <CMSRoutePage slug="about" />
      </MemoryRouter>,
    );
    expect(container).toBeTruthy();
  });

  it('noindexes a missing route instead of publishing an empty-titled indexable page', () => {
    // `useMeta` used to be called with `page?.meta_title || page?.title || ''`
    // and a fixed `canonicalPath: '/${slug}'` regardless of whether the slug
    // resolved — an unknown fixed route shipped the default title with a
    // live self-referential canonical and no robots tag.
    useCMSPageMock.mockReturnValue({ data: { page: null, notFound: true }, isLoading: false });
    render(
      <MemoryRouter>
        <CMSRoutePage slug="not-a-real-route" />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Page Not Found/i)).toBeInTheDocument();
    expect(robotsContent()).toBe('noindex,nofollow');
  });

  it('lists the licence and governance pages once, in their own section, and names the operator', () => {
    const child = (slug: string, title: string) => ({ slug, title, subtitle: null });
    useCMSPageMock.mockReturnValue({
      data: {
        page: { slug: 'legal', title: 'Legal Hub', subtitle: null, body_html: '' },
        parent: null,
        // The governance pages are children of /legal too; they must not also
        // appear as cards among the policies.
        children: [child('terms', 'Terms of Service'), child('governance', 'Governance')],
        notFound: false,
      },
      isLoading: false,
    });
    render(
      <MemoryRouter>
        <CMSRoutePage slug="legal" />
      </MemoryRouter>,
    );
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs.filter((h) => h === '/governance')).toHaveLength(1);
    expect(hrefs).toContain('/terms');
    for (const slug of [
      '/code-licence',
      '/data-licence',
      '/trademarks',
      '/code-of-conduct',
      '/security-policy',
      '/governance',
      '/contributing',
    ]) {
      expect(hrefs).toContain(slug);
    }
    // Every one of these links is on queer.guide now, none on GitHub.
    const hosts = hrefs.map((h) => new URL(h ?? '', 'https://queer.guide').hostname);
    expect(hosts).not.toContain('github.com');
    expect(screen.getByRole('link', { name: 'Verein Querverbindung' })).toHaveAttribute(
      'href',
      '/verein',
    );
  });
  it('lists blog posts newest first and links them through /p/', () => {
    const post = (slug: string, title: string, published_at: string) => ({
      slug,
      title,
      subtitle: null,
      page_type: 'blog_post',
      published_at,
    });
    useCMSPageMock.mockReturnValue({
      data: {
        page: { slug: 'blog', title: "What's new", subtitle: null, body_html: '' },
        parent: null,
        children: [
          post('older', 'Older post', '2026-11-01T00:00:00Z'),
          post('newer', 'Newer post', '2026-12-23T00:00:00Z'),
        ],
        notFound: false,
      },
      isLoading: false,
    });
    render(
      <MemoryRouter>
        <CMSRoutePage slug="blog" />
      </MemoryRouter>,
    );
    const links = screen
      .getAllByRole('link')
      .filter((a) => a.getAttribute('href')?.startsWith('/p/'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/p/newer', '/p/older']);
    expect(screen.queryByText('Related pages')).not.toBeInTheDocument();
  });
});
