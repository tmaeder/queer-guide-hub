import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useSearchParams } from 'react-router';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { HandbookContent } from '@/components/admin/handbook/HandbookContent';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { HANDBOOK_PAGES, searchHandbook, type HandbookLang } from '@/lib/handbook/handbook';

const TEXT = {
  de: {
    title: 'Handbuch',
    language: 'Sprache',
    search: 'Handbuch durchsuchen',
    pages: 'Seiten',
    contents: 'Auf dieser Seite',
    results: (n: number) => (n === 1 ? '1 Treffer' : `${n} Treffer`),
    none: 'Keine Treffer.',
    missing: 'Diese Seite gibt es nicht.',
  },
  en: {
    title: 'Handbook',
    language: 'Language',
    search: 'Search the handbook',
    pages: 'Pages',
    contents: 'On this page',
    results: (n: number) => (n === 1 ? '1 result' : `${n} results`),
    none: 'No results.',
    missing: 'This page does not exist.',
  },
};

const ROW = 'rounded-element px-2.5 py-2 text-sm no-underline hover:bg-muted';
const NAV_ROW = `flex items-center ${ROW}`;

/** `/admin/handbook`: how to run the platform, from docs/handbook. */
export default function AdminHandbook() {
  const { i18n } = useTranslation();
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const [query, setQuery] = useState('');

  const wanted = params.get('lang');
  const lang: HandbookLang =
    wanted === 'de' || wanted === 'en' ? wanted : i18n.language?.startsWith('de') ? 'de' : 'en';
  const t = TEXT[lang];
  const pages = HANDBOOK_PAGES[lang];
  const slug = params.get('page') ?? pages[0]?.slug;
  const page = pages.find((p) => p.slug === slug);
  const searching = query.trim() !== '';
  const hits = searchHandbook(pages, query);
  const to = (p: string | undefined, l: HandbookLang, section = '') => ({
    search: `?${new URLSearchParams({ ...(p ? { page: p } : {}), lang: l })}`,
    hash: section,
  });

  useEffect(() => {
    if (searching || !hash) return;
    const target = document.getElementById(hash.slice(1));
    target?.scrollIntoView?.({ block: 'start' });
    target?.focus({ preventScroll: true });
  }, [hash, slug, searching]);

  return (
    <div className="flex flex-col gap-6" lang={lang}>
      <AdminArchetypeHeader
        title={t.title}
        actions={
          <div role="group" aria-label={t.language} className="flex gap-2">
            {(['de', 'en'] as const).map((l) => (
              <Button key={l} asChild size="sm" variant={l === lang ? 'default' : 'outline'}>
                <Link
                  to={to(slug, l, hash)}
                  replace
                  lang={l}
                  aria-current={l === lang ? 'true' : undefined}
                >
                  {l === 'de' ? 'Deutsch' : 'English'}
                </Link>
              </Button>
            ))}
          </div>
        }
      />
      <div className="grid gap-8 md:grid-cols-[16rem_1fr]">
        <div className="flex flex-col gap-6 md:sticky md:top-4 md:self-start">
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.search}
            aria-label={t.search}
          />
          <nav aria-label={t.pages}>
            <ul className="flex flex-col">
              {pages.map((p) => (
                <li key={p.slug}>
                  <Link
                    to={to(p.slug, lang)}
                    onClick={() => setQuery('')}
                    aria-current={p.slug === slug ? 'page' : undefined}
                    className={`${NAV_ROW} aria-[current=page]:bg-muted aria-[current=page]:font-bold`}
                  >
                    {p.title}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          {page && !searching && (
            <nav aria-label={t.contents} className="hidden md:block">
              <p className="px-2.5 pb-2 text-xs font-bold text-muted-foreground">{t.contents}</p>
              <ul className="flex flex-col">
                {page.sections
                  .filter((s) => s.id)
                  .map((s) => (
                    <li key={s.id}>
                      <Link to={to(page.slug, lang, s.id)} className={NAV_ROW}>
                        {s.title}
                      </Link>
                    </li>
                  ))}
              </ul>
            </nav>
          )}
        </div>
        <div className="min-w-0">
          {searching ? (
            <div className="flex max-w-reading flex-col gap-4">
              <p role="status" className="text-sm text-muted-foreground">
                {hits.length ? t.results(hits.length) : t.none}
              </p>
              <ul className="flex flex-col gap-2">
                {hits.map(({ page: p, section, excerpt }) => (
                  <li key={`${p.slug}#${section.id}`}>
                    <Link
                      to={to(p.slug, lang, section.id)}
                      onClick={() => setQuery('')}
                      className={`block ${ROW}`}
                    >
                      <span className="block font-bold">
                        {section.title ? `${p.title}: ${section.title}` : p.title}
                      </span>
                      <span className="line-clamp-2 text-muted-foreground">{excerpt}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : page ? (
            <div className="flex flex-col gap-4">
              <p className="text-headline">{page.title}</p>
              <HandbookContent page={page} />
            </div>
          ) : (
            <p>{t.missing}</p>
          )}
        </div>
      </div>
    </div>
  );
}
