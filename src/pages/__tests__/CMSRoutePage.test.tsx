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

  it('links the licence and governance documents and names the operator on the legal hub', () => {
    useCMSPageMock.mockReturnValue({
      data: {
        page: { slug: 'legal', title: 'Legal Hub', subtitle: null, body_html: '' },
        parent: null,
        children: [],
        notFound: false,
      },
      isLoading: false,
    });
    render(
      <MemoryRouter>
        <CMSRoutePage slug="legal" />
      </MemoryRouter>,
    );
    const repo = 'https://github.com/tmaeder/queer-guide-hub/blob/main/';
    const hrefs = screen
      .getAllByRole('link')
      .map((a) => a.getAttribute('href') ?? '')
      .filter((h) => h.startsWith(repo))
      .map((h) => h.slice(repo.length));
    expect(hrefs).toEqual([
      'LICENSE',
      'DATA-LICENSE.md',
      'TRADEMARKS.md',
      'CODE_OF_CONDUCT.md',
      'SECURITY.md',
      'GOVERNANCE.md',
      'CONTRIBUTING.md',
    ]);
    expect(screen.getByRole('link', { name: 'Verein Querverbindung' })).toHaveAttribute(
      'href',
      '/verein',
    );
  });

  it('every linked repository document exists', async () => {
    const { existsSync } = await import('node:fs');
    for (const f of [
      'LICENSE',
      'DATA-LICENSE.md',
      'TRADEMARKS.md',
      'CODE_OF_CONDUCT.md',
      'SECURITY.md',
      'GOVERNANCE.md',
      'CONTRIBUTING.md',
    ]) {
      expect(existsSync(f), f).toBe(true);
    }
  });
});
