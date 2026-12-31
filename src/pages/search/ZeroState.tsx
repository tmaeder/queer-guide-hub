import { useTranslation } from 'react-i18next';
import { Search } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import type { SearchErrorKind } from '@/hooks/useSearch';

const SUGGESTED_SEARCHES = [
  'Berlin venues',
  'Pride events',
  'Drag shows',
  'LGBTQ+ history',
  'Queer artists',
  'Safe spaces',
];

/** Render typed service failures without exposing their English diagnostic copy.
 * A failed request is not evidence that a notification was delivered. */
export function SearchFailure({
  errorKind,
  error,
  onRetry,
  inline = false,
}: {
  errorKind: NonNullable<SearchErrorKind>;
  error: string | null;
  onRetry: () => void;
  inline?: boolean;
}) {
  const { t } = useTranslation();
  const unavailable = errorKind === 'unavailable';
  const title = unavailable
    ? t('search.unavailableTitle', 'Search is temporarily unavailable')
    : t('search.error', 'Something went wrong');
  const retryLabel = t('search.retry', 'Retry');

  if (inline) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-4 py-4">
        <p>{unavailable ? title : (error ?? title)}</p>
        <Button variant="outline" onClick={onRetry}>
          {retryLabel}
        </Button>
      </div>
    );
  }

  return (
    <ErrorState
      title={title}
      description={unavailable ? undefined : (error ?? undefined)}
      onRetry={onRetry}
      retryLabel={retryLabel}
    />
  );
}

/** No query yet, an error, or a search with no results. */
export function ZeroState({
  query,
  errorKind,
  error,
  dymTitle,
  onSuggest,
  onAsk,
  onAdjustFilters,
  onRetry,
  hasFilters,
  onBrowse,
}: {
  query: string;
  errorKind: SearchErrorKind;
  error: string | null;
  dymTitle?: string;
  onSuggest: (s: string) => void;
  onAsk: () => void;
  onAdjustFilters: () => void;
  onRetry: () => void;
  hasFilters: boolean;
  onBrowse: (path: string) => void;
}) {
  const { t } = useTranslation();
  const hasQuery = query.trim() !== '';

  if (!hasQuery && !hasFilters && !errorKind) {
    return (
      <Card className="p-6">
        <h3 className="mb-4 text-lg font-semibold">
          {t('search.trySearching', 'Try searching for…')}
        </h3>
        <div className="mb-6 flex flex-wrap gap-2">
          {SUGGESTED_SEARCHES.map((s) => (
            <Button key={s} variant="outline" size="sm" onClick={() => onSuggest(s)}>
              {s}
            </Button>
          ))}
        </div>
        <p className="mb-4 text-sm text-muted-foreground">
          {t('search.orBrowse', 'Or browse by category:')}
        </p>
        <div className="flex flex-wrap gap-2">
          {[
            { label: t('nav.venues', 'Venues'), path: '/venues' },
            { label: t('nav.events', 'Events'), path: '/events' },
            { label: t('nav.personalities', 'Personalities'), path: '/personalities' },
            { label: t('nav.news', 'News'), path: '/news' },
            { label: t('nav.places', 'Places'), path: '/places' },
            { label: t('header.nav.tags', 'Glossary'), path: '/tags' },
          ].map((c) => (
            <Button key={c.label} variant="ghost" size="sm" onClick={() => onBrowse(c.path)}>
              {c.label}
            </Button>
          ))}
        </div>
      </Card>
    );
  }

  if (errorKind) {
    return <SearchFailure errorKind={errorKind} error={error} onRetry={onRetry} />;
  }

  return (
    <div className="space-y-6">
      <EmptyState
        icon={Search}
        variant="filtered"
        title={
          hasQuery
            ? t('search.noResultsFor', 'No results found for "{{q}}"', { q: query })
            : t('search.noFilterResults', 'No results match these filters.')
        }
        description={t('search.tryDifferent', 'Try different keywords or ask the guide.')}
        primaryAction={{ label: t('search.ask.cta2', 'Ask the guide'), onClick: onAsk }}
        secondaryAction={{
          label: t('search.adjustFilters', 'Adjust filters'),
          onClick: onAdjustFilters,
        }}
      >
        {dymTitle && (
          <Button variant="link" onClick={() => onSuggest(dymTitle)}>
            {t('search.didYouMean', 'Did you mean "{{q}}"?', { q: dymTitle })}
          </Button>
        )}
      </EmptyState>
      <div className="rounded-container bg-muted/50 p-6 text-center">
        <p className="mb-4 text-sm text-muted-foreground">
          {t('search.orTry', 'Or try one of these:')}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {SUGGESTED_SEARCHES.map((s) => (
            <Button key={s} variant="outline" size="sm" onClick={() => onSuggest(s)}>
              {s}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}
