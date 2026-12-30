import { useParams } from 'react-router';
import { PageContainer } from '@/components/layout/PageContainer';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/EmptyState';
import { AgeAffirmationModal } from '@/components/age-gate/AgeAffirmationModal';
import { HistoricSymbol } from '@/components/cultural/HistoricSymbol';
import { AdaptedFlagBundle } from '@/components/cultural/AdaptedFlagBundle';
import { HankyPocket } from '@/components/cultural/HankySignal';
import { FlagSwatch } from '@/components/tags/FlagSwatch';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { flagById, HANKY_CODE } from '@/lib/flags';
import { useCulturalNeighborhood, useCulturalNode } from '@/hooks/useCulturalGraph';
import { useSafeMode } from '@/providers/SafeModeProvider';
import { useAgeAffirmation } from '@/hooks/useAgeAffirmation';
import { useMeta } from '@/hooks/useMeta';
import { ArrowLeft, Shapes } from '@/components/icons';
import { useState } from 'react';

export default function CulturalNodeDetail() {
  const { slug } = useParams<{ slug: string }>();
  const safeMode = useSafeMode();
  const { affirmed } = useAgeAffirmation();
  const [requested, setRequested] = useState(false);
  const nodeQuery = useCulturalNode(slug);
  const node = nodeQuery.data;
  const neighborhood = useCulturalNeighborhood(node?.id);
  const blocked = node?.sensitivity === 'adult' && (safeMode.enabled || !affirmed);

  useMeta({
    title: node?.name ?? 'Visual culture reference',
    description: node?.description ?? 'A sourced entry in Queer Guide’s Visual Culture Graph.',
    noIndex: node?.sensitivity === 'adult' || !node,
  });

  if (nodeQuery.isLoading) {
    return (
      <PageContainer className="py-16">
        <div className="h-64 animate-pulse rounded-container bg-muted" />
      </PageContainer>
    );
  }
  if (!node) {
    return (
      <PageContainer className="py-16">
        <EmptyState
          icon={Shapes}
          title="Cultural reference not found"
          description="This visual-culture entry may have moved, been disputed, or not yet been published."
        />
      </PageContainer>
    );
  }
  if (blocked) {
    if (safeMode.enabled) {
      return (
        <PageContainer className="py-16">
          <EmptyState
            icon={Shapes}
            title="Hidden in Safe Mode"
            description="Turn off Safe Mode to request this adult reference."
          />
        </PageContainer>
      );
    }
    return (
      <PageContainer className="py-16">
        <div className="rounded-container bg-muted p-8">
          <h1 className="font-display text-display">Adult cultural reference</h1>
          <p className="mt-4 text-muted-foreground">
            This historical reference includes explicit scene-language meanings.
          </p>
          <Button className="mt-6" onClick={() => setRequested(true)}>
            Affirm 18+ and continue
          </Button>
          <AgeAffirmationModal active={requested} onDecline={() => setRequested(false)} />
        </div>
      </PageContainer>
    );
  }

  const variant = node.cultural_variants[0];
  const registryId = String(variant?.render_spec.registryId ?? node.slug);
  const flag = node.artifact_kind === 'flag' ? flagById(registryId) : undefined;
  const hanky =
    node.artifact_kind === 'hanky_code'
      ? HANKY_CODE.find((item) => item.id === registryId)
      : undefined;
  const related = (neighborhood.data ?? []).filter((item) => item.id !== node.id);

  return (
    <main>
      <PageContainer as="header" className="py-10 md:py-16">
        <LocalizedLink
          to="/culture/visual"
          className="inline-flex items-center gap-2 text-13 text-muted-foreground"
        >
          <ArrowLeft size={15} /> Visual culture
        </LocalizedLink>
        <p className="mt-8 text-2xs font-bold uppercase tracking-label text-muted-foreground">
          {node.artifact_kind?.replace('_', ' ') ?? node.node_kind}
        </p>
        <h1 className="mt-2 font-display text-hero leading-none">{node.name}</h1>
        {node.era_label && <p className="mt-4 font-bold">{node.era_label}</p>}
        {node.description && (
          <p className="mt-6 max-w-reading text-body-lg leading-relaxed">{node.description}</p>
        )}
      </PageContainer>

      <PageContainer className="grid gap-8 pb-16 lg:grid-cols-[1.4fr_1fr]">
        <section
          className="overflow-hidden rounded-container bg-muted"
          aria-label={`${node.name} rendering`}
        >
          {flag && (
            <>
              <FlagSwatch flag={flag} />
              <div className="h-40 bg-foreground">
                <AdaptedFlagBundle flag={flag} />
              </div>
            </>
          )}
          {node.artifact_kind === 'historic_symbol' && (
            <div className="grid min-h-72 place-items-center">
              <HistoricSymbol id={String(variant?.render_spec.symbolId ?? node.slug)} size={220} />
            </div>
          )}
          {hanky && (
            <div className="grid min-h-72 place-items-center">
              <HankyPocket entry={hanky} side="both" size={150} label={`${hanky.colorEn} hanky`} />
            </div>
          )}
          {node.artifact_kind === 'wayfinding_concept' && (
            <div className="grid min-h-72 place-items-center">
              <TransitIcon
                name={String(variant?.render_spec.iconName ?? 'route') as 'route'}
                size={160}
              />
            </div>
          )}
        </section>

        <aside className="rounded-container bg-muted p-6" aria-labelledby="provenance-heading">
          <h2 id="provenance-heading" className="font-display text-headline">
            Provenance
          </h2>
          <p className="mt-2 text-13 text-muted-foreground">
            Published variants and claims remain attached to their reviewed sources.
          </p>
          <ul className="mt-6 space-y-4">
            {node.cultural_variants.map((item) => (
              <li key={item.id} className="text-13">
                <span className="block font-bold">{item.label}</span>
                {item.region_code && <span className="block">Region: {item.region_code}</span>}
                {item.cultural_sources?.url ? (
                  <a
                    className="underline"
                    href={item.cultural_sources.url}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {item.cultural_sources.title}
                  </a>
                ) : (
                  <span>{item.cultural_sources?.title}</span>
                )}
              </li>
            ))}
          </ul>
        </aside>
      </PageContainer>

      {related.length > 0 && (
        <PageContainer as="section" className="pb-20" aria-labelledby="related-signals-heading">
          <h2 id="related-signals-heading" className="font-display text-display">
            Connected signals
          </h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {related.map((item) => (
              <LocalizedLink
                key={item.id}
                to={`/culture/${item.slug}`}
                className="rounded-container bg-muted p-6"
              >
                <span className="text-title font-bold">{item.name}</span>
                {item.eraLabel && <span className="mt-1 block text-2xs">{item.eraLabel}</span>}
              </LocalizedLink>
            ))}
          </div>
        </PageContainer>
      )}
    </main>
  );
}
