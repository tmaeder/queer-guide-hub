import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageContainer } from '@/components/layout/PageContainer';
import { FlagSwatch } from '@/components/tags/FlagSwatch';
import { AdaptedFlagBundle } from '@/components/cultural/AdaptedFlagBundle';
import { HistoricSymbol } from '@/components/cultural/HistoricSymbol';
import { HankyPocket } from '@/components/cultural/HankySignal';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { PRIDE_FLAGS, HANKY_CODE } from '@/lib/flags';
import { HISTORIC_SYMBOLS } from '@/lib/cultural/historicSymbols';
import { WAYFINDING_CONCEPT_ICON } from '@/lib/cultural/wayfindingConceptMap';
import { useSafeMode } from '@/providers/SafeModeProvider';
import { useAgeAffirmation } from '@/hooks/useAgeAffirmation';
import { AgeAffirmationModal } from '@/components/age-gate/AgeAffirmationModal';
import { Button } from '@/components/ui/button';
import { useCulturalNodes } from '@/hooks/useCulturalGraph';
import { useMeta } from '@/hooks/useMeta';
import { LocalizedLink } from '@/components/routing/LocalizedLink';

type Lens = 'all' | 'flags' | 'history' | 'hanky' | 'wayfinding';

export default function VisualCulture() {
  const { t } = useTranslation();
  const [lens, setLens] = useState<Lens>('all');
  const [hankyRequested, setHankyRequested] = useState(false);
  const safeMode = useSafeMode();
  const { affirmed } = useAgeAffirmation();
  const graph = useCulturalNodes({ includeAdult: affirmed && !safeMode.enabled });
  useMeta({
    title: t('culture.metaTitle', 'Visual culture'),
    description: t(
      'culture.metaDescription',
      'Explore queer flags, historic symbols, scene signals and Queer Guide wayfinding.',
    ),
  });

  const graphCount = graph.data?.length ?? 0;
  const lenses = useMemo(
    () =>
      [
        ['all', 'All lines', 'route'],
        ['flags', 'Flags', 'pride'],
        ['history', 'Historic symbols', 'library'],
        ['hanky', 'Hanky code', 'after-dark'],
        ['wayfinding', 'Wayfinding', 'map'],
      ] as const,
    [],
  );

  return (
    <main>
      <PageContainer as="header" className="py-12 md:py-20">
        <p className="text-2xs font-bold uppercase tracking-label text-muted-foreground">
          Signal Lens
        </p>
        <h1 className="mt-2 max-w-reading font-display text-hero leading-none">
          Visual culture is a route, not decoration.
        </h1>
        <p className="mt-6 max-w-reading text-body-lg leading-relaxed text-muted-foreground">
          Follow the flags, reclaimed marks, scene codes and wayfinding symbols that connect Queer
          Guide’s people, places and histories. Every association is selected or reviewed; none is
          inferred from identity.
        </p>
        <p className="mt-4 text-2xs text-muted-foreground">
          {graphCount > 0
            ? `${graphCount} published graph nodes available`
            : 'Local reference vocabulary · graph data connects after deployment'}
        </p>
      </PageContainer>

      <nav
        className="sticky top-0 z-sticky bg-background/95 backdrop-blur"
        aria-label="Visual culture lines"
      >
        <PageContainer className="flex gap-2 overflow-x-auto py-4">
          {lenses.map(([value, label, icon]) => (
            <Button
              key={value}
              size="sm"
              variant={lens === value ? 'default' : 'ghost'}
              onClick={() => setLens(value)}
              aria-pressed={lens === value}
            >
              <TransitIcon name={icon} size={18} />
              {label}
            </Button>
          ))}
        </PageContainer>
      </nav>

      {(lens === 'all' || lens === 'flags') && (
        <PageContainer as="section" className="py-12" aria-labelledby="culture-flags">
          <h2 id="culture-flags" className="font-display text-display">
            Flags
          </h2>
          <p className="mt-2 max-w-reading text-13 text-muted-foreground">
            Literal flags stay flat and exact. Their transit bundles are contextual artwork, never
            substitutes for the flag.
          </p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PRIDE_FLAGS.map((flag) => (
              <LocalizedLink
                key={flag.id}
                to={`/culture/${flag.id}`}
                className="overflow-hidden rounded-container bg-muted"
              >
                <FlagSwatch flag={flag} className="border-0" />
                <div className="h-24 bg-foreground">
                  <AdaptedFlagBundle flag={flag} />
                </div>
                <div className="p-4">
                  <h3 className="text-title font-bold">{t(flag.nameKey, flag.nameEn)}</h3>
                  <p className="text-2xs text-muted-foreground">
                    {[flag.designer, flag.year].filter(Boolean).join(' · ')}
                  </p>
                </div>
              </LocalizedLink>
            ))}
          </div>
        </PageContainer>
      )}

      {(lens === 'all' || lens === 'history') && (
        <PageContainer as="section" className="py-12" aria-labelledby="culture-history">
          <h2 id="culture-history" className="font-display text-display">
            Historic symbols
          </h2>
          <p className="mt-2 max-w-reading text-13 text-muted-foreground">
            Dates travel with every mark. Several were imposed before communities reclaimed them.
          </p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {HISTORIC_SYMBOLS.filter((symbol) => symbol.sensitivity !== 'adult').map((symbol) => (
              <LocalizedLink
                key={symbol.id}
                to={`/culture/${symbol.id}`}
                className="rounded-container bg-muted p-6"
              >
                <HistoricSymbol id={symbol.id} size={112} />
                <p className="mt-4 text-2xs font-bold uppercase tracking-label text-muted-foreground">
                  {symbol.era}
                </p>
                <h3 className="mt-1 text-title font-bold">{symbol.name}</h3>
                <p className="mt-2 text-13 leading-relaxed">{symbol.description}</p>
              </LocalizedLink>
            ))}
          </div>
        </PageContainer>
      )}

      {(lens === 'all' || lens === 'hanky') && !safeMode.enabled && (
        <PageContainer as="section" className="py-12" aria-labelledby="culture-hanky">
          <h2 id="culture-hanky" className="font-display text-display">
            Hanky code
          </h2>
          <p className="mt-2 max-w-reading text-13 text-muted-foreground">
            A regional, changing scene language documented without pretending one list is universal.
          </p>
          {!affirmed ? (
            <div className="mt-6 rounded-container bg-muted p-6">
              <p className="text-13">The color meanings name explicit sexual practices.</p>
              <Button className="mt-4" onClick={() => setHankyRequested(true)}>
                Show the 18+ reference
              </Button>
              <AgeAffirmationModal
                active={hankyRequested}
                onDecline={() => setHankyRequested(false)}
              />
            </div>
          ) : (
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {HANKY_CODE.map((entry) => (
                <LocalizedLink
                  key={entry.id}
                  to={`/culture/hanky-${entry.id}`}
                  className="rounded-container bg-muted p-4"
                >
                  <div className="flex items-center gap-4">
                    <HankyPocket
                      entry={entry}
                      side="both"
                      size={52}
                      label={`${entry.colorEn}, both sides`}
                    />
                    <h3 className="text-title font-bold">{t(entry.colorKey, entry.colorEn)}</h3>
                  </div>
                  <p className="mt-4 text-13">{t(entry.meaningKey, entry.meaningEn)}</p>
                  <p className="mt-1 text-2xs text-muted-foreground">
                    Left: giving · Right: receiving
                  </p>
                </LocalizedLink>
              ))}
            </div>
          )}
        </PageContainer>
      )}

      {(lens === 'all' || lens === 'wayfinding') && (
        <PageContainer as="section" className="py-12" aria-labelledby="culture-wayfinding">
          <h2 id="culture-wayfinding" className="font-display text-display">
            Wayfinding concepts
          </h2>
          <p className="mt-2 max-w-reading text-13 text-muted-foreground">
            Cultural journeys use the transit icon grammar; generic interface chrome stays outside
            this vocabulary.
          </p>
          <ul className="mt-8 grid list-none grid-cols-2 gap-4 p-0 sm:grid-cols-3 lg:grid-cols-6">
            {Object.entries(WAYFINDING_CONCEPT_ICON).map(([concept, icon]) => (
              <li key={concept}>
                <LocalizedLink
                  to={`/culture/wayfinding-${concept}`}
                  className="block rounded-container bg-muted p-4 text-center"
                >
                  <TransitIcon name={icon} size={44} className="mx-auto" />
                  <span className="mt-2 block text-2xs font-bold capitalize">
                    {concept.replace('-', ' ')}
                  </span>
                </LocalizedLink>
              </li>
            ))}
          </ul>
        </PageContainer>
      )}
    </main>
  );
}
