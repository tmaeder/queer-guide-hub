import { publicPagePhoto } from '@/lib/publicPagePhotos';
/**
 * Public page renderer for cms_pages.
 * Route: /p/:slug
 * Fetches published page by slug and renders HTML body. A slug that has its
 * own fixed route (/privacy, /terms, …) redirects there instead.
 *
 * SEO: every cms_pages row carries authored `meta_title`/`meta_description`,
 * which this renderer previously dropped on the floor — /p/* inherited whatever
 * <title> the previous SPA route left behind. Meta is emitted via the same
 * useMeta call CMSRoutePage uses, with an explicit canonicalPath so the
 * locale-prefixed form (/de/p/about) canonicalises to the unprefixed URL
 * instead of minting a separate one per locale.
 */

import { Navigate, useLocation, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { TrackLoader } from '@/components/transit/TrackLoader';

import { Badge } from '@/components/ui/badge';
import { sanitizeArticle } from '@/lib/sanitize';
import { useCMSPage } from '@/hooks/useCMSPage';
import { useDetailMeta } from '@/hooks/useDetailMeta';
import { PageContainer } from '@/components/layout/PageContainer';
import { CmsArticle, CmsPageUnavailable } from '@/components/cms/CmsArticle';
import { isFixedCmsRouteSlug } from '@/lib/cms/fixedCmsRoutes';
import { DEFAULT_LOCALE, isSupportedLocale } from '@/i18n/languages';

export default function Page() {
  const { t } = useTranslation();
  const { slug, locale } = useParams<{ slug: string; locale?: string }>();
  const location = useLocation();
  // /p/privacy and /privacy render the same row; the fixed route is the one
  // with the page's task actions, so it is the only address we serve.
  const fixed = isFixedCmsRouteSlug(slug);
  const { data, isLoading: loading, isError, refetch } = useCMSPage(fixed ? undefined : slug);
  const page = data?.page ?? null;
  const notFound = !!data && data.notFound;

  useDetailMeta({
    status: loading ? 'loading' : notFound || !page ? 'notFound' : 'ready',
    notFoundTitle: 'Page Not Found',
    title: page?.meta_title || page?.title || '',
    description: page?.meta_description || page?.excerpt || '',
    ogImage: page?.og_image_url || page?.cover_image_url,
    canonicalPath: slug ? `/p/${slug}` : undefined,
  });

  if (fixed) {
    const prefix =
      locale && isSupportedLocale(locale) && locale !== DEFAULT_LOCALE ? `/${locale}` : '';
    return (
      <Navigate to={`${prefix}/${slug.toLowerCase()}${location.search}${location.hash}`} replace />
    );
  }

  if (loading) {
    return (
      <PageContainer className="text-center">
        <TrackLoader size={32} label="Loading" className="mx-auto" />
      </PageContainer>
    );
  }

  if (isError && !page) return <CmsPageUnavailable failed onRetry={() => void refetch()} />;
  if (notFound || !page) return <CmsPageUnavailable />;

  // Sanitised first (DOMPurify, ids kept so authored anchors still work);
  // CmsArticle then fixes the heading outline.
  const sanitizedHtml = page.body_html ? sanitizeArticle(page.body_html) : '';

  return (
    <CmsArticle
      title={page.title}
      subtitle={page.subtitle}
      html={sanitizedHtml}
      eyebrow={page.category}
      // Same freshness fact the fixed CMS routes print: when the text last
      // changed, not when it first went live.
      dateLabel={t('cms.updated', 'Updated')}
      date={page.updated_at}
      photo={publicPagePhoto(page.slug, page.parent_slug)}
      cover={
        page.cover_image_url
          ? { url: page.cover_image_url, alt: page.cover_image_alt || page.title }
          : null
      }
    >
      {page.tags && page.tags.length > 0 && (
        <div className="mt-8 flex flex-wrap gap-1 pt-4">
          {page.tags.map((tag) => (
            <Badge key={tag} variant="secondary">
              {tag}
            </Badge>
          ))}
        </div>
      )}
    </CmsArticle>
  );
}
