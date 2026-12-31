import { ReadingNote } from './ReadingNote';
import { isAdultVocabulary } from '@/lib/knowledge/adultVocabulary';
import { contentLocaleKey, type I18nMap } from '@/lib/localizeContent';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useArticleTerms } from '@/hooks/knowledge/useArticleTerms';
import { useTagReferenceLinks } from '@/hooks/useTagRelationships';
import { TagWikiContent } from '@/components/tags/TagWikiContent';
import { TagDetailWithGate } from '@/components/age-gate/TagDetailWithGate';
import { termIntros } from '@/lib/knowledge/termIntros';

function Reading({
  id,
  slug,
  body,
  affirmed,
}: {
  affirmed: boolean;
  id: string;
  slug: string;
  body: string;
}) {
  const { data } = useTagReferenceLinks(id);
  const urls = [
    ...new Set(
      (data ?? [])
        .map((s) => s.source_url)
        .filter((url) => affirmed || !isAdultVocabulary(url))
        .filter((url) => /^https?:\/\//i.test(url) && URL.canParse(url)),
    ),
  ];
  return (
    <div className="pb-4" lang="en">
      <ReadingNote slug={slug} references={data} />
      <TagWikiContent currentSlug={slug} html={body} />
      {urls.map((url) => (
        <a
          className="mr-4 inline-block text-13 underline"
          key={url}
          href={url}
          rel="noopener noreferrer"
        >
          {isAdultVocabulary(url) ? 'Term usage only · FetLife 18+' : new URL(url).hostname}
        </a>
      ))}
    </div>
  );
}

export function ArticleTerms({ slug, affirmed }: { slug: string; affirmed: boolean }) {
  const [params, setParams] = useSearchParams();
  const { t, i18n } = useTranslation();
  const locale = contentLocaleKey(i18n?.language);

  const selected = params.get('term') ?? '';
  const { data, error, refetch } = useArticleTerms(slug, affirmed);
  const chosen = data?.find((item) => item.slug === selected);
  const summary = (chosen?.description_i18n as I18nMap)?.[locale];
  useEffect(() => {
    if (chosen && (!chosen.is_adult || affirmed))
      document.getElementById('term-' + chosen.slug)?.scrollIntoView({ block: 'start' });
  }, [chosen, affirmed]);
  function select(value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set('term', value);
    else next.delete('term');
    setParams(next, { preventScrollReset: true, replace: true });
  }
  if (error)
    return (
      <button type="button" onClick={() => void refetch()}>
        {t('common.retry', 'Retry')}
      </button>
    );
  // Two legacy terms had a stricter gate than their destination.
  if (
    !affirmed &&
    ((slug === 'cuddling' && selected === 'middle-spoon') ||
      (slug === 'sex-party' && selected === 'sexparty'))
  )
    return (
      <TagDetailWithGate isAdult affirmed={false} onDecline={() => select('')}>
        {null}
      </TagDetailWithGate>
    );
  if (!data?.length) return null;
  return (
    <section className="my-8 max-w-reading">
      <h2 className="text-headline font-bold">{t('tags.detail.relatedTerms', 'Related terms')}</h2>
      {termIntros[slug] && (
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
          <button
            className="flex w-full items-center justify-between gap-4 py-4 text-left font-bold"
            type="button"
            aria-expanded={row === chosen}
            onClick={() => select(row === chosen ? '' : row.slug)}
          >
            {row.name}
            <span aria-hidden>{row === chosen ? '−' : '+'}</span>
          </button>
          {row === chosen && (
            <>
              {locale !== 'en' && typeof summary === 'string' && summary.trim() && (
                <p lang={locale} className="mb-4 text-body-lg">
                  {summary}
                </p>
              )}
              <Reading
                affirmed={affirmed}
                id={row.id}
                slug={row.slug}
                body={row.long_description || row.description || ''}
              />
            </>
          )}
        </div>
      ))}
    </section>
  );
}
