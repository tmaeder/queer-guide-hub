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
    expect(result.current.data?.children[0].title).toBe('DE Beitrag');
    expect(result.current.data?.children[0].excerpt).toBe('DE Auszug');
  });

  it('keeps English for an English UI', async () => {
    lang.value = 'en';
    const { result } = renderHook(() => useCMSPage('blog'), { wrapper });
    await waitFor(() => expect(result.current.data).toBeTruthy());
    expect(result.current.data?.page?.title).toBe("What's new");
  });
});
