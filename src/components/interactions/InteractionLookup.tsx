import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronsUpDown, X } from '@/components/icons';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { interactionVisual, sourceLabel } from '@/lib/substanceRisk';
import { SourcedText } from './SourcedText';
import { StandaloneWarningNote } from './StandaloneWarningNote';
import {
  answerFor,
  ratingsFor,
  resolvePick,
  type Rating,
  type Substance,
} from '@/lib/interactions/lookupModel';

export const MAX_PICKS = 2;

/** One-tap pairs people ask about most, chemsex first. Slugs from the chart axis. */
const COMMON_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['ghb', 'alcohol'],
  ['poppers', 'viagra'],
  ['mdma', 'ssris'],
  ['methamphetamine', 'alcohol'],
];

/** The name the reader typed: the brand when the pick is one, not its generic. */
const pickLabel = (slug: string, axis: Props['axis']) => {
  const r = resolvePick(slug, axis)!;
  return (r.brand ?? r.substance).name;
};

interface Props {
  axis: readonly Substance[];
  byPair: ReadonlyMap<string, Rating>;
  /** tag id → approved aliases, for search only. */
  aliases?: ReadonlyMap<string, string[]>;
  /** Picked substance slugs, in pick order. */
  picks: readonly string[];
  onPicksChange: (slugs: string[]) => void;
}

function StatusPill({ status }: { status: string }) {
  const v = interactionVisual(status);
  const Icon = v.Icon;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-badge px-2 py-0.5 text-2xs font-bold"
      style={{ backgroundColor: `hsl(${v.tint})`, color: `hsl(${v.ink})` }}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {v.label}
    </span>
  );
}

function Source({ rating }: { rating: Rating }) {
  const label = sourceLabel(rating.source);
  return rating.source_url ? (
    <a href={rating.source_url} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  ) : (
    <>{label}</>
  );
}

/**
 * The top of /tags/interactions: pick one substance to see everything it is
 * rated against (worst first), or two to get one answer.
 */
export function InteractionLookup({ axis, byPair, aliases, picks, onPicksChange }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const resolved = picks.map((slug) => resolvePick(slug, axis)).filter((x) => x !== null);
  const atLimit = picks.length >= MAX_PICKS;
  const bySlug = new Map(axis.map((x) => [x.slug, x]));

  const add = (slug: string) => {
    if (!picks.includes(slug) && !atLimit) onPicksChange([...picks, slug]);
    setOpen(false);
  };
  const remove = (slug: string) => onPicksChange(picks.filter((p) => p !== slug));

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {picks.map((slug) => (
          <span
            key={slug}
            className="inline-flex h-11 items-center gap-1 rounded-element bg-foreground pl-4 pr-1 text-13 font-bold text-background"
          >
            {bySlug.get(slug)?.name ?? slug}
            <button
              type="button"
              onClick={() => remove(slug)}
              aria-label={t('interactions.remove', 'Remove {{name}}', {
                name: bySlug.get(slug)?.name ?? slug,
              })}
              className="inline-flex h-9 min-h-9 w-9 items-center justify-center rounded-element hover:bg-background/20"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </span>
        ))}
        {!atLimit && (
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                role="combobox"
                aria-expanded={open}
                aria-label={
                  picks.length === 0
                    ? t('interactions.pickFirst', 'Choose a substance')
                    : t('interactions.pickSecond', 'Add a second substance')
                }
                className="min-h-11 min-w-64 justify-between rounded-element px-4 font-normal text-muted-foreground"
              >
                {picks.length === 0
                  ? t('interactions.pickFirst', 'Choose a substance')
                  : t('interactions.pickSecond', 'Add a second substance')}
                <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-72 p-0" align="start">
              <Command>
                <CommandInput placeholder={t('interactions.search', 'Name or street name…')} />
                <CommandList>
                  <CommandEmpty>
                    {t('interactions.noMatch', 'No substance with that name.')}
                  </CommandEmpty>
                  <CommandGroup>
                    {axis
                      .filter((x) => !picks.includes(x.slug))
                      .map((x) => (
                        <CommandItem
                          key={x.id}
                          value={x.slug}
                          keywords={[
                            x.name,
                            ...(x.nameEn ? [x.nameEn] : []),
                            ...(aliases?.get(x.id) ?? []),
                          ]}
                          onSelect={() => add(x.slug)}
                        >
                          {x.name}
                        </CommandItem>
                      ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        )}
      </div>

      {picks.length === 0 && (
        <div className="mt-4">
          <p className="text-2xs font-bold uppercase tracking-label text-muted-foreground">
            {t('interactions.commonPairs', 'Common combinations')}
          </p>
          <ul className="m-0 mt-2 flex list-none flex-wrap gap-2 p-0">
            {COMMON_PAIRS.filter(([a, b]) => resolvePick(a, axis) && resolvePick(b, axis)).map(
              ([a, b]) => (
                <li key={`${a}+${b}`}>
                  <button
                    type="button"
                    onClick={() => onPicksChange([a, b])}
                    className="min-h-9 rounded-badge bg-card px-2.5 py-1.5 text-13 font-bold shadow-soft hover:bg-foreground hover:text-background"
                  >
                    {pickLabel(a, axis)} + {pickLabel(b, axis)}
                  </button>
                </li>
              ),
            )}
          </ul>
        </div>
      )}

      <div aria-live="polite" className="mt-4">
        {resolved
          .filter((p) => p.brand)
          .map((p) => (
            <p key={p.brand!.id} className="text-13 text-muted-foreground">
              {t('interactions.brandIs', '{{brand}} is {{generic}}.', {
                brand: p.brand!.name,
                generic: p.substance.name,
              })}
            </p>
          ))}

        {resolved.length > 0 && (
          <div className="mb-4 flex flex-col gap-2">
            {resolved.map((p) => (
              <StandaloneWarningNote
                key={p.substance.id}
                slug={p.substance.slug}
                name={p.substance.name}
              />
            ))}
          </div>
        )}

        {resolved.length === 1 && (
          <OneSubstance subject={resolved[0].substance} axis={axis} byPair={byPair} />
        )}

        {resolved.length === 2 &&
          (resolved[0].substance.id === resolved[1].substance.id ? (
            <p className="text-13 text-muted-foreground">
              {t('interactions.same', 'Pick two different substances.')}
            </p>
          ) : (
            <PairAnswer
              a={resolved[0].substance}
              b={resolved[1].substance}
              aName={(resolved[0].brand ?? resolved[0].substance).name}
              bName={(resolved[1].brand ?? resolved[1].substance).name}
              byPair={byPair}
              onOnly={(slug) => onPicksChange([slug])}
            />
          ))}
      </div>
    </div>
  );
}

function PairAnswer({
  a,
  b,
  aName,
  bName,
  byPair,
  onOnly,
}: {
  a: Substance;
  b: Substance;
  /** What the reader picked: a brand stays a brand in the heading. */
  aName: string;
  bName: string;
  byPair: ReadonlyMap<string, Rating>;
  onOnly: (slug: string) => void;
}) {
  const { t } = useTranslation();
  const rating = answerFor(a, b, byPair);
  return (
    <div>
      {rating ? (
        (() => {
          const v = interactionVisual(rating.status);
          const Icon = v.Icon;
          return (
            <div
              data-testid="pair-verdict"
              className="rounded-container p-4"
              style={{ backgroundColor: `hsl(${v.tint})`, color: `hsl(${v.ink})` }}
            >
              <div className="flex items-center gap-2">
                <Icon className="h-6 w-6 shrink-0" aria-hidden="true" />
                <p className="text-title font-bold">
                  {aName} + {bName}: {v.label}
                </p>
              </div>
              <p className="mt-2 text-13 leading-relaxed">{v.meaning}</p>
              {rating.note && (
                <p className="mt-2 text-13 leading-relaxed">
                  <SourcedText text={rating.note} from={sourceLabel(rating.source)} />
                </p>
              )}
              <p className="mt-2 text-2xs uppercase tracking-label opacity-80">
                {t('interactions.perPairCredit', 'Source')}: <Source rating={rating} />
              </p>
            </div>
          );
        })()
      ) : (
        // Not in the data is its own answer, and it is not "safe".
        <p className="bg-muted rounded-element p-4 text-13 leading-relaxed">
          {t(
            'interactions.noData',
            'This chart has no entry for that pair. That means no information, not a clean bill of health.',
          )}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {[a, b].map((x) => (
          <button
            key={x.id}
            type="button"
            onClick={() => onOnly(x.slug)}
            className="min-h-11 rounded-element bg-muted px-4 text-13 font-bold hover:bg-foreground hover:text-background"
          >
            {t('interactions.everythingWith', 'Everything else with {{name}}', { name: x.name })}
          </button>
        ))}
      </div>
    </div>
  );
}

function OneSubstance({
  subject,
  axis,
  byPair,
}: {
  subject: Substance;
  axis: readonly Substance[];
  byPair: ReadonlyMap<string, Rating>;
}) {
  const { t } = useTranslation();
  const { groups, unrated } = ratingsFor(subject, axis, byPair);
  const rated = groups.reduce((n, g) => n + g.rows.length, 0);

  if (rated === 0) {
    return (
      <p className="text-13 text-muted-foreground">
        {t('interactions.noneRated', 'No source rates combinations with {{name}} yet.', {
          name: subject.name,
        })}
      </p>
    );
  }

  return (
    <div data-testid="substance-ratings">
      <p className="text-13 text-muted-foreground">
        {t('interactions.ratedCount', '{{rated}} combinations rated, {{unrated}} not rated.', {
          rated,
          unrated: unrated.length,
        })}
      </p>
      {groups.map((g) => {
        const v = interactionVisual(g.status);
        const list = (
          <ul className="m-0 list-none p-0">
            {g.rows.map(({ partner, rating }) => (
              <li
                key={partner.id}
                className="grid grid-cols-1 gap-1 border-b border-border-hairline py-2 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4"
              >
                <span className="text-13 font-bold">{partner.name}</span>
                <span className="text-13 leading-relaxed">
                  {rating.note ? (
                    <SourcedText text={rating.note} from={sourceLabel(rating.source)} />
                  ) : (
                    v.meaning
                  )}{' '}
                  <span className="text-2xs text-muted-foreground">
                    · <Source rating={rating} />
                  </span>
                </span>
              </li>
            ))}
          </ul>
        );
        const heading = (
          <span className="inline-flex items-center gap-2">
            <StatusPill status={g.status} />
            <span className="text-13 text-muted-foreground">{g.rows.length}</span>
          </span>
        );
        // Low-risk groups start folded: the list exists to find the dangers.
        return g.status.startsWith('low_risk') ? (
          <details key={g.status} className="mt-4">
            <summary className="cursor-pointer">{heading}</summary>
            {list}
          </details>
        ) : (
          <section key={g.status} className="mt-4">
            <h3 className="m-0">{heading}</h3>
            {list}
          </section>
        );
      })}
      {unrated.length > 0 && (
        <section className="mt-4">
          <h3 className="m-0 text-13 font-bold">
            {t('interactions.notRated', 'Not rated')} · {unrated.length}
          </h3>
          <p className="mt-1 text-13 text-muted-foreground">
            {t(
              'interactions.notRatedMeaning',
              'No source rates these pairs. Not the same as safe.',
            )}
          </p>
          <p className="mt-1 text-13">{unrated.map((x) => x.name).join(', ')}</p>
        </section>
      )}
    </div>
  );
}
