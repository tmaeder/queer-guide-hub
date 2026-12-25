import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/integrations/supabase/client';
import type { CMSPage } from '@/types/cms';

const STALE_TIME = 5 * 60_000;

type Translation = {
  page_id: string;
  title: string | null;
  subtitle: string | null;
  body_html: string | null;
};

/**
 * Overlay cms_pages_translations for a non-English UI. English is the base
 * row. Best-effort: a failed or missing read keeps the English text, so a
 * translation can never take a page down.
 */
async function fetchTranslations(ids: string[], lang: string | null) {
  const map = new Map<string, Translation>();
  if (!lang || ids.length === 0) return map;
  const { data, error } = await supabase
    .from('cms_pages_translations' as const)
    .select('page_id, title, subtitle, body_html')
    .eq('locale', lang)
    .in('page_id', ids);
  if (error) return map;
  for (const row of (data ?? []) as Translation[]) map.set(row.page_id, row);
  return map;
}

function overlay<T extends Partial<CMSPage>>(page: T, tr: Translation | undefined): T {
  if (!tr) return page;
  // The changelog has authored translations of the title, subtitle and full
  // body, but no translated SEO columns. For a complete public translation,
  // use its own title/subtitle rather than advertising the English article.
  // Partial translations and other CMS pages retain their authored metadata.
  const translatedChangelog = Boolean(
    page.workflow_state === 'published' &&
      page.visibility_level === 'public' &&
      (page.slug === 'blog' || (page.parent_slug === 'blog' && page.page_type === 'blog_post')) &&
      tr.title?.trim() &&
      tr.subtitle?.trim() &&
      tr.body_html?.trim(),
  );
  return {
    ...page,
    title: tr.title || page.title,
    subtitle: tr.subtitle || page.subtitle,
    // The excerpt has no translated column; the translated subtitle stands in.
    excerpt: tr.subtitle || page.excerpt,
    body_html: tr.body_html || page.body_html,
    ...(translatedChangelog && {
      meta_title: tr.title?.trim(),
      meta_description: tr.subtitle?.trim(),
    }),
  };
}

/**
 * Fetch a single published CMS page by slug, plus its parent and child
 * pages when the slug exposes a hub hierarchy. Used by CMSRoutePage,
 * Page, and HelpHotlines (DUP-4 hook migration).
 *
 * Returns `notFound: true` when the page does not exist or is unpublished.
 * DUP-4 — fetch a single published CMS page by slug, plus its parent and
 * child pages when the slug exposes a hub hierarchy. Used by CMSRoutePage,
 * Page, and HelpHotlines.
 */
export function useCMSPage(slug: string | null | undefined) {
  const { i18n } = useTranslation();
  const base = (i18n.language || 'en').split('-')[0];
  const lang = base === 'en' ? null : base;
  return useQuery({
    queryKey: ['cms-page', slug, lang],
    enabled: !!slug,
    staleTime: STALE_TIME,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('cms_pages' as const)
        .select('*')
        .eq('slug', slug as string)
        .eq('workflow_state', 'published')
        .maybeSingle();

      // A failed request is not a missing page: throw so callers can offer a
      // retry instead of telling the reader the page does not exist.
      if (error) throw error;
      if (!data) {
        return {
          page: null as CMSPage | null,
          parent: null as CMSPage | null,
          children: [] as CMSPage[],
          notFound: true,
        };
      }

      const page = data as CMSPage;

      const [parentRes, childrenRes] = await Promise.all([
        page.parent_slug
          ? supabase
              .from('cms_pages' as const)
              .select('slug, title, subtitle')
              .eq('slug', page.parent_slug)
              .eq('workflow_state', 'published')
              .single()
          : Promise.resolve({ data: null, error: null }),
        supabase
          .from('cms_pages' as const)
          // body_html is here so a hub can say how long each child document
          // is — the legal hub prints a station count per policy. A hub has a
          // handful of children, so this is tens of KB, not a payload problem.
          .select(
            'id, slug, title, subtitle, excerpt, category, body_html, page_type, published_at',
          )
          .eq('parent_slug', slug as string)
          .eq('workflow_state', 'published')
          .order('title'),
      ]);

      const parent = (parentRes.data ?? null) as CMSPage | null;
      const children = (childrenRes.data ?? []) as CMSPage[];
      const tr = await fetchTranslations(
        [page.id, ...children.map((c) => c.id)].filter(Boolean),
        lang,
      );

      return {
        page: overlay(page, tr.get(page.id)),
        parent,
        children: children.map((c) => overlay(c, tr.get(c.id))),
        notFound: false,
      };
    },
  });
}
