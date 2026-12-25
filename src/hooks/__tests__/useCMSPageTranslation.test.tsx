/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const lang = vi.hoisted(() => ({ value: 'de' }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: lang.value } }) }));

// Minimal PostgREST-shaped chain: every filter returns the builder, and the
// builder resolves to the rows registered for its table.
const rows: Record<string, unknown> = {
  cms_pages: {
    id: 'p1',
    slug: 'blog',
    title: "What's new",
    subtitle: 'EN sub',
    body_html: '<p>EN</p>',
    meta_title: "What's new | Queer Guide",
    meta_description: 'English authored description',
    workflow_state: 'published',
    visibility_level: 'public',
  },
  children: [{ id: 'c1', slug: 'post', title: 'EN post', excerpt: 'EN excerpt' }],
  cms_pages_translations: [
    { page_id: 'p1', title: 'Neuigkeiten', subtitle: 'DE sub', body_html: '<p>DE</p>' },
    { page_id: 'c1', title: 'DE Beitrag', subtitle: 'DE Auszug', body_html: null },
  ],
};
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      let children = false;
      const b: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'in'])
        b[m] = (...a: unknown[]) => {
          if (m === 'eq' && a[0] === 'parent_slug') children = true;
          return b;
        };
      b.order = () => Promise.resolve({ data: rows.children, error: null });
      b.maybeSingle = () => Promise.resolve({ data: rows[table], error: null });
      b.single = () => Promise.resolve({ data: null, error: null });
      b.then = (r: (v: unknown) => unknown) =>
        Promise.resolve({ data: children ? rows.children : rows[table], error: null }).then(r);
      return b;
    },
  },
}));

import { useCMSPage } from '../useCMSPage';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('useCMSPage translations', () => {
  it('overlays the UI language on the page and its children', async () => {
    lang.value = 'de';
    const { result } = renderHook(() => useCMSPage('blog'), { wrapper });
    await waitFor(() => expect(result.current.data).toBeTruthy());
    expect(result.current.data?.page?.title).toBe('Neuigkeiten');
    expect(result.current.data?.page?.body_html).toBe('<p>DE</p>');
    expect(result.current.data?.page?.meta_title).toBe('Neuigkeiten');
    expect(result.current.data?.page?.meta_description).toBe('DE sub');
    expect(result.current.data?.children[0].title).toBe('DE Beitrag');
    expect(result.current.data?.children[0].excerpt).toBe('DE Auszug');
  });

  it('keeps English for an English UI', async () => {
    lang.value = 'en';
    const { result } = renderHook(() => useCMSPage('blog'), { wrapper });
    await waitFor(() => expect(result.current.data).toBeTruthy());
    expect(result.current.data?.page?.title).toBe("What's new");
    expect(result.current.data?.page?.meta_title).toBe("What's new | Queer Guide");
    expect(result.current.data?.page?.meta_description).toBe('English authored description');
  });

  it.each([
    ['blog_post', 'blog', 'public', '<p>DE post</p>', 'DE post title', 'DE post subtitle'],
    ['blog_post', 'blog', 'public', null, 'EN post title', 'EN post description'],
    ['blog_post', 'blog', 'members', '<p>DE post</p>', 'EN post title', 'EN post description'],
    ['page', null, 'public', '<p>DE post</p>', 'EN post title', 'EN post description'],
  ])(
    'uses translated SEO only for a complete public changelog post (%s, %s, %s)',
    async (pageType, parentSlug, visibility, body, expectedTitle, expectedDescription) => {
      const originalPage = rows.cms_pages;
      const originalTranslations = rows.cms_pages_translations;
      lang.value = 'de';
      rows.cms_pages = {
        id: 'p1',
        slug: 'post',
        page_type: pageType,
        parent_slug: parentSlug,
        workflow_state: 'published',
        visibility_level: visibility,
        title: 'EN post',
        subtitle: 'EN subtitle',
        body_html: '<p>EN post</p>',
        meta_title: 'EN post title',
        meta_description: 'EN post description',
      };
      rows.cms_pages_translations = [
        { page_id: 'p1', title: 'DE post title', subtitle: 'DE post subtitle', body_html: body },
      ];
      try {
        const { result } = renderHook(() => useCMSPage('post'), { wrapper });
        await waitFor(() => expect(result.current.data).toBeTruthy());
        expect(result.current.data?.page?.meta_title).toBe(expectedTitle);
        expect(result.current.data?.page?.meta_description).toBe(expectedDescription);
      } finally {
        rows.cms_pages = originalPage;
        rows.cms_pages_translations = originalTranslations;
      }
    },
  );
});
