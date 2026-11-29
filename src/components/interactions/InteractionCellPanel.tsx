import { useTranslation } from 'react-i18next';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useIsMobile } from '@/hooks/use-mobile';
import { interactionVisual, sourceLabel } from '@/lib/substanceRisk';
import { SourcedText } from './SourcedText';
import type { Rating, Substance } from '@/lib/interactions/lookupModel';
import { StandaloneWarningNote } from './StandaloneWarningNote';

interface Props {
  pair: { a: Substance; b: Substance; rating: Rating | undefined; covers: Substance[] } | null;
  onClose: () => void;
  /** Load this pair into the lookup at the top of the page. */
  onCheck: (a: Substance, b: Substance) => void;
}

/** One chart cell, opened: side panel on desktop, bottom sheet on a phone. */
export function InteractionCellPanel({ pair, onClose, onCheck }: Props) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const v = pair?.rating ? interactionVisual(pair.rating.status) : null;
  const Icon = v?.Icon;

  return (
    <Sheet open={pair !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side={isMobile ? 'bottom' : 'right'}>
        {pair && (
          <>
            <SheetHeader>
              <SheetTitle>
                {pair.a.name} + {pair.b.name}
              </SheetTitle>
              {/* The pill below shows the rating; this keeps it in the dialog's
                  accessible description without printing it twice. */}
              <SheetDescription className="sr-only">
                {v ? v.label : t('interactions.noEntry', 'no entry')}
              </SheetDescription>
            </SheetHeader>
            <div className="mt-4 flex flex-col gap-4 text-13 leading-relaxed">
              <StandaloneWarningNote slug={pair.a.slug} name={pair.a.name} />
              <StandaloneWarningNote slug={pair.b.slug} name={pair.b.name} />
              {v && pair.rating ? (
                <>
                  <p
                    className="inline-flex items-center gap-2 self-start rounded-badge px-2 py-1 font-bold"
                    style={{ backgroundColor: `hsl(${v.tint})`, color: `hsl(${v.ink})` }}
                  >
                    {Icon && <Icon className="h-4 w-4" aria-hidden="true" />}
                    {v.label}
                  </p>
                  <p>{v.meaning}</p>
                  {pair.rating.note && (
                    <p>
                      <SourcedText text={pair.rating.note} from={sourceLabel(pair.rating.source)} />
                    </p>
                  )}
                  <p className="text-2xs uppercase tracking-label text-muted-foreground">
                    {t('interactions.perPairCredit', 'Source')}:{' '}
                    {pair.rating.source_url ? (
                      <a href={pair.rating.source_url} target="_blank" rel="noopener noreferrer">
                        {sourceLabel(pair.rating.source)}
                      </a>
                    ) : (
                      sourceLabel(pair.rating.source)
                    )}
                  </p>
                  {pair.covers.length > 0 && (
                    <p className="text-muted-foreground">
                      {t('interactions.alsoCovers', 'Also covers {{names}}.', {
                        names: pair.covers.map((x) => x.name).join(', '),
                      })}
                    </p>
                  )}
                </>
              ) : (
                <p>
                  {t(
                    'interactions.noData',
                    'This chart has no entry for that pair. That means no information, not a clean bill of health.',
                  )}
                </p>
              )}
              <button
                type="button"
                onClick={() => onCheck(pair.a, pair.b)}
                className="min-h-11 self-start rounded-element bg-foreground px-4 text-13 font-bold text-background"
              >
                {t('interactions.checkInLookup', 'Check in the lookup')}
              </button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
