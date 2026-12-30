import { flagById } from '@/lib/flags';
import type { CulturalContext } from '@/types/cultural';
import { AdaptedFlagBundle } from './AdaptedFlagBundle';
import { HistoricSymbolChip } from './HistoricSymbol';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { LocalizedLink } from '@/components/routing/LocalizedLink';

export function CulturalContextRail({ context }: { context: CulturalContext }) {
  if (context.length === 0) return null;

  return (
    <aside
      aria-labelledby="cultural-context-heading"
      className="rounded-container bg-muted p-6 md:p-8"
    >
      <div className="flex items-center gap-2 text-2xs font-bold uppercase tracking-label text-muted-foreground">
        <TransitIcon name="route" size={20} />
        Visual culture graph
      </div>
      <h2 id="cultural-context-heading" className="mt-2 font-display text-headline">
        Signals on this route
      </h2>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {context.map((item) => {
          const registryId = String(item.variant?.renderSpec.registryId ?? item.slug);
          const flag = item.artifactKind === 'flag' ? flagById(registryId) : undefined;
          return (
            <article
              key={item.assignmentId}
              className="overflow-hidden rounded-container bg-background"
            >
              {flag && (
                <div className="h-24 bg-foreground" aria-hidden="true">
                  <AdaptedFlagBundle flag={flag} />
                </div>
              )}
              <div className="p-4">
                {item.artifactKind === 'historic_symbol' && (
                  <HistoricSymbolChip id={String(item.variant?.renderSpec.symbolId ?? item.slug)} />
                )}
                <h3 className="mt-2 text-title font-bold">{item.name}</h3>
                {item.eraLabel && (
                  <p className="text-2xs font-bold uppercase tracking-label">{item.eraLabel}</p>
                )}
                {item.description && (
                  <p className="mt-2 text-13 leading-relaxed">{item.description}</p>
                )}
                <p className="mt-4 text-2xs text-muted-foreground">Why here: {item.rationale}</p>
                <LocalizedLink
                  to={`/culture/${item.slug}`}
                  className="mt-4 inline-flex items-center gap-2 text-xs font-bold underline underline-offset-4"
                >
                  View sources and connections
                  <TransitIcon name="route" size={14} />
                </LocalizedLink>
              </div>
            </article>
          );
        })}
      </div>
    </aside>
  );
}
