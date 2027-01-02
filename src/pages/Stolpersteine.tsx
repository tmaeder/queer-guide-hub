import { localizedCountryName } from '@/lib/localizedCountryName';
import { useTranslation } from 'react-i18next';
import { Footprints } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { PageContainer } from '@/components/layout/PageContainer';
import { useMeta } from '@/hooks/useMeta';
import { groupStolpersteine, useStolpersteine } from '@/hooks/useGeoPlaces';

/**
 * /stolpersteine — every Stolperstein on the site laid for a person the Nazis
 * persecuted as homosexual or for their gender identity, grouped by country
 * and city. Each stone has its own landmark page (/place/:slug).
 */
export default function Stolpersteine() {
  const { t, i18n } = useTranslation();
  const { data, isLoading, error } = useStolpersteine();
  const groups = groupStolpersteine(data ?? []);
  const total = data?.length ?? 0;

  useMeta({
    title: t('stolpersteine.title', 'Stolpersteine for LGBTQ+ victims of the Nazis'),
    description: t(
      'stolpersteine.metaDescription',
      'Stolpersteine for people persecuted by the Nazis as homosexual or for their gender identity, by city, each with the person’s story.',
    ),
  });

  return (
    <PageContainer size="reading">
      <header className="mb-8 flex flex-col gap-4">
        <p className="flex items-center gap-2 text-2xs uppercase tracking-wide text-muted-foreground">
          <Footprints className="size-4" aria-hidden />
          {t('stolpersteine.eyebrow', 'Stolpersteine')}
        </p>
        <h1 className="font-display text-headline leading-tight md:text-display">
          {t('stolpersteine.title', 'Stolpersteine for LGBTQ+ victims of the Nazis')}
        </h1>
        <p className="text-body-lg leading-relaxed">
          {t(
            'stolpersteine.intro',
            'Stolpersteine are small brass plaques set into the pavement outside the last freely chosen home of a victim of the Nazis. This list shows the stones laid for people persecuted as homosexual, under Paragraph 175, or for their gender identity. Each entry links to the person’s story.',
          )}
        </p>
        {total > 0 && (
          <p className="text-15 text-muted-foreground">
            {t('stolpersteine.count', 'Stones: {{count}}', { count: total })}
          </p>
        )}
      </header>

      {isLoading && <p className="text-muted-foreground">{t('common.loading', 'Loading…')}</p>}
      {error && (
        <p className="text-destructive">
          {t('stolpersteine.error', 'The list could not be loaded.')}
        </p>
      )}
      {!isLoading && !error && total === 0 && (
        <p className="text-muted-foreground">{t('stolpersteine.empty', 'No stones yet.')}</p>
      )}

      <div className="flex flex-col gap-12">
        {groups.map((g) => (
          <section key={g.country} aria-labelledby={`country-${g.country}`}>
            <h2 id={`country-${g.country}`} className="mb-4 text-title font-bold">
              {localizedCountryName(g.country, i18n?.language ?? 'en') ||
                t('stolpersteine.unknownCountry', 'Other')}
            </h2>
            <div className="flex flex-col gap-8">
              {g.cities.map((c) => (
                <div key={c.city} className="flex flex-col gap-2">
                  <h3 className="text-2xs uppercase tracking-wide text-muted-foreground">
                    {c.city || t('stolpersteine.unknownCity', 'Other places')} · {c.stones.length}
                  </h3>
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {c.stones.map((s) => (
                      <li key={s.id}>
                        <LocalizedLink
                          to={`/place/${s.slug}`}
                          className="flex flex-col rounded-element px-2 py-2 no-underline hover:bg-accent"
                        >
                          <span className="font-bold">{s.name}</span>
                          {s.address && (
                            <span className="text-13 text-muted-foreground">{s.address}</span>
                          )}
                          {s.description && <span className="text-15">{s.description}</span>}
                        </LocalizedLink>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </PageContainer>
  );
}
