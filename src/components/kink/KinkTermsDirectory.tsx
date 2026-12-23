import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { AgeAffirmationModal } from '@/components/age-gate/AgeAffirmationModal';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { FilterChip } from '@/components/transit/FilterChip';
import { useAgeAffirmation } from '@/hooks/useAgeAffirmation';
import { useKinkFilterTerms, type KinkFilterTerm } from '@/hooks/useKinkFilterTerms';

/**
 * Every kink & feature filter term with live counts, each linking to its
 * glossary page (/tags/:slug), which lists the parties and venues. Lives on
 * /tags/sex-relationships (#kinks-features); /kinks redirects there.
 * Without the 18+ confirmation only the public feature terms show, plus one
 * button that opens the shared age dialog.
 */
export function KinkTermsDirectory({ id }: { id?: string }) {
  const { t } = useTranslation();
  const { affirmed } = useAgeAffirmation();
  const { data: terms, isLoading } = useKinkFilterTerms();
  const [asking, setAsking] = useState(false);

  const visible = (terms ?? []).filter((term) => affirmed || term.public_without_18);
  const hasLocked = !affirmed && (terms ?? []).some((term) => !term.public_without_18);

  const group = (g: KinkFilterTerm['term_group'], title: string) => {
    const items = visible.filter((term) => term.term_group === g);
    if (items.length === 0) return null;
    return (
      <div className="flex flex-col gap-4">
        <h3 className="text-title font-bold">{title}</h3>
        <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((term) => (
            <li key={term.slug} className="relative rounded-container bg-background p-4">
              <p className="m-0 text-body font-bold">{term.label}</p>
              {term.short_description && (
                <p className="mt-1 text-13 text-muted-foreground">{term.short_description}</p>
              )}
              <p className="mt-2 text-13 tabular-nums">
                {t('kinkHub.counts', '{{events}} upcoming events · {{venues}} venues', {
                  events: term.event_count,
                  venues: term.venue_count,
                })}
              </p>
              <LocalizedLink
                to={`/tags/${term.slug}`}
                aria-label={term.label}
                className="absolute inset-0 no-underline"
              />
            </li>
          ))}
        </ul>
      </div>
    );
  };

  return (
    <section
      id={id}
      data-testid="kink-terms-directory"
      aria-labelledby="kinks-features-heading"
      className="scroll-mt-40 flex flex-col gap-6 rounded-panel bg-card p-4 md:p-8"
    >
      <header className="flex flex-col gap-2">
        <h2
          id="kinks-features-heading"
          className="text-balance font-display text-headline leading-tight"
        >
          {t('kinkHub.title', 'Kinks & features')}
        </h2>
        <p className="max-w-reading text-body leading-relaxed text-muted-foreground">
          {t(
            'kinkHub.lead',
            'Find parties and venues by what they have and what happens there. Each term opens its glossary page with upcoming events and venues.',
          )}
        </p>
      </header>
      {isLoading ? (
        <TrackLoader label={t('kinkHub.loading', 'Loading')} />
      ) : (
        <>
          {group('feature', t('kinkFilters.features', 'Features'))}
          {group('kink', t('kinkFilters.kinks', 'Kinks'))}
        </>
      )}
      {hasLocked && (
        <div>
          <FilterChip
            active={false}
            aria-pressed={undefined}
            data-testid="kink-filter-unlock"
            onClick={() => setAsking(true)}
            label={t('kinkFilters.unlock', 'Show kink & fetish filters (18+)')}
          />
        </div>
      )}
      <AgeAffirmationModal active={asking} onDecline={() => setAsking(false)} />
    </section>
  );
}
