/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router';

const { useCMSPageMock } = vi.hoisted(() => ({ useCMSPageMock: vi.fn() }));

vi.mock('@/hooks/useCMSPage', () => ({ useCMSPage: useCMSPageMock }));
vi.mock('dompurify', () => ({
  default: { sanitize: (s: string) => s },
}));

import Page from '../Page';

function renderAt(slug: string, prefix = '') {
  return render(
    <MemoryRouter initialEntries={[`${prefix}/p/${slug}`]}>
      <Routes>
        <Route path="/p/:slug" element={<Page />} />
        <Route path="/:locale/p/:slug" element={<Page />} />
      </Routes>
    </MemoryRouter>,
  );
}

function canonicalHref() {
  return document.querySelector('link[rel="canonical"]')?.getAttribute('href');
}

function metaContent(name: string) {
  return document.querySelector(`meta[name="${name}"]`)?.getAttribute('content');
}

function robotsContent() {
  return metaContent('robots');
}

beforeEach(() => useCMSPageMock.mockReset());

describe('Page (CMS renderer)', () => {
  it('shows loading state', () => {
    useCMSPageMock.mockReturnValue({ data: undefined, isLoading: true });
    renderAt('about');
    expect(screen.getByLabelText('Loading')).toBeInTheDocument();
  });

  it('renders not-found message', () => {
    useCMSPageMock.mockReturnValue({ data: { page: null, notFound: true }, isLoading: false });
    renderAt('missing');
    expect(screen.getByText(/Page Not Found/i)).toBeInTheDocument();
  });

  it('renders page with title + sanitized body + tags', () => {
    useCMSPageMock.mockReturnValue({
      data: {
        page: {
          title: 'About',
          subtitle: 'sub',
          body_html: '<p>hello</p>',
          tags: ['queer', 'travel'],
          category: 'guides',
          published_at: '2026-05-15',
        },
        notFound: false,
      },
      isLoading: false,
    });
    renderAt('about');
    expect(screen.getByRole('heading', { name: 'About' })).toBeInTheDocument();
    expect(screen.getByText('queer')).toBeInTheDocument();
    expect(screen.getByText('guides')).toBeInTheDocument();
  });
});

/**
 * Every cms_pages row carries authored meta_title/meta_description. This
 * renderer used to emit neither, so /p/* kept whatever <title> the previously
 * visited SPA route had set.
 */
describe('Page SEO meta', () => {
  function mockPage(page: Record<string, unknown>) {
    useCMSPageMock.mockReturnValue({ data: { page, notFound: false }, isLoading: false });
  }

  it('prefers the authored meta_title over the display title', () => {
    mockPage({ title: 'About', meta_title: 'About Queer Guide', body_html: '<p>x</p>' });
    renderAt('about');
    expect(document.title).toBe('About Queer Guide | Queer Guide');
  });

  it('falls back to the display title when meta_title is empty', () => {
    mockPage({ title: 'Contact', body_html: '<p>x</p>' });
    renderAt('contact');
    expect(document.title).toBe('Contact | Queer Guide');
  });

  it('emits meta_description, falling back to excerpt', () => {
    mockPage({ title: 'About', meta_description: 'The authored description.', excerpt: 'ex' });
    renderAt('about');
    expect(metaContent('description')).toBe('The authored description.');

    mockPage({ title: 'About', excerpt: 'The excerpt.' });
    renderAt('about');
    expect(metaContent('description')).toBe('The excerpt.');
  });

  it('canonicalises the locale-prefixed form to the unprefixed URL', () => {
    mockPage({ title: 'About', body_html: '<p>x</p>' });
    renderAt('about', '/de');
    expect(canonicalHref()).toBe('https://queer.guide/p/about');
  });

  it('noindexes a missing /p/ page instead of publishing an empty-titled indexable page', () => {
    // `useMeta` used to be called with `page?.meta_title || page?.title || ''`
    // — all undefined on a dead slug — with no `noIndex` at all: an empty
    // title falls back to the default "Queer Guide" title with a live
    // canonical and no robots tag, the same soft-404 shape as TagDetail.
    useCMSPageMock.mockReturnValue({ data: { page: null, notFound: true }, isLoading: false });
    renderAt('missing');
    expect(robotsContent()).toBe('noindex,nofollow');
    expect(document.title).toBe('Page Not Found | Queer Guide');
  });
});

describe('Page — one public address per page', () => {
  function renderWithTargets(path: string) {
    return render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/p/:slug" element={<Page />} />
          <Route path="/:locale/p/:slug" element={<Page />} />
          <Route path="/privacy" element={<div>FIXED_PRIVACY</div>} />
          <Route path="/de/terms" element={<div>FIXED_DE_TERMS</div>} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it('redirects a slug with a fixed route to that route without fetching it', () => {
    useCMSPageMock.mockReturnValue({ data: undefined, isLoading: false });
    renderWithTargets('/p/privacy');
    expect(screen.getByText('FIXED_PRIVACY')).toBeInTheDocument();
    expect(useCMSPageMock).toHaveBeenCalledWith(undefined);
  });

  it('keeps the locale prefix when redirecting', () => {
    useCMSPageMock.mockReturnValue({ data: undefined, isLoading: false });
    renderWithTargets('/de/p/terms');
    expect(screen.getByText('FIXED_DE_TERMS')).toBeInTheDocument();
  });

  it('labels freshness with the last update, like the fixed routes', () => {
    useCMSPageMock.mockReturnValue({
      data: {
        page: {
          title: 'About',
          body_html: '<p>x</p>',
          published_at: '2025-01-01T00:00:00Z',
          updated_at: '2026-05-15T00:00:00Z',
        },
        notFound: false,
      },
      isLoading: false,
    });
    renderAt('about');
    expect(screen.queryByText(/Published/)).toBeNull();
    expect(screen.getByText(/Updated/)).toBeInTheDocument();
  });
});
