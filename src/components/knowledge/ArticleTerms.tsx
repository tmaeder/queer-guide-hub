import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useArticleTerms } from '@/hooks/knowledge/useArticleTerms';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { termIntros } from '@/lib/knowledge/termIntros';
import { termsByArticle } from '@/lib/knowledge/indexPolicy';

export function ArticleTerms({
  slug,
  affirmed,
  checking,
}: {
  slug: string;
  affirmed: boolean;
  checking: boolean;
}) {
  const [params] = useSearchParams();
  const { t } = useTranslation();
  const selected = params.get('term') ?? '';
  const { data, error, refetch, ready, isFetching } = useArticleTerms(slug, affirmed, checking);
  const chosen =
    ready && !isFetching && !error ? data?.find((item) => item.slug === selected) : undefined;
  useEffect(() => {
    // Legacy parent?term= links may still focus a verified original term link.
    if (chosen) document.getElementById('term-' + chosen.slug)?.scrollIntoView({ block: 'start' });
  }, [chosen]);
  if (!ready || isFetching) return null;
  if (error)
    return (
      <button type="button" onClick={() => void refetch()}>
        {t('common.retry', 'Retry')}
      </button>
    );
  if (!data?.length) return null;
  return (
    <section className="my-8 max-w-reading">
      <h2 className="text-headline font-bold">{t('tags.detail.relatedTerms', 'Related terms')}</h2>
      {termIntros[slug] && data.length === termsByArticle.get(slug)?.length && (
        <p lang="en" className="my-4 text-body-lg">
          {termIntros[slug]}
        </p>
      )}
      {data.map((row) => (
        <div
          key={row.id}
          id={'term-' + row.slug}
          className="scroll-mt-32 border-t border-border-hairline"
        >
          <LocalizedLink
            className="flex w-full items-center justify-between gap-4 py-4 text-left font-bold"
            to={'/tags/' + encodeURIComponent(row.slug)}
          >
            {row.name}
            <span aria-hidden>→</span>
          </LocalizedLink>
        </div>
      ))}
    </section>
  );
}
