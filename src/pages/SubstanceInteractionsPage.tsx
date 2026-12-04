import { KnowledgeSectionIntro } from '@/components/knowledge/KnowledgeSectionIntro';
import { KNOWLEDGE_PHOTOS_BY_SECTION } from '@/config/knowledgeEditorial';
import { KnowledgeReadingLinks } from '@/components/knowledge/KnowledgeReadingLinks';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { tr } from '@/lib/knowledgeI18n';
import { supabase } from '@/integrations/supabase/client';
import { PageContainer } from '@/components/layout/PageContainer';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { TagsSectionNav } from '@/components/tags/index/TagsSectionNav';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useMeta } from '@/hooks/useMeta';
import { interactionVisual, creditSources, INTERACTION_ORDER } from '@/lib/substanceRisk';
import { useSubstanceAliases } from '@/hooks/useSubstanceAliases';
import { InteractionLookup, MAX_PICKS } from '@/components/interactions/InteractionLookup';
import { InteractionChart } from '@/components/interactions/InteractionChart';
import { InteractionCellPanel } from '@/components/interactions/InteractionCellPanel';
import {
  buildChartGroups,
  indexRatings,
  pairKey,
  type Rating,
  type Substance,
} from '@/lib/interactions/lookupModel';
import { FOLDS_INTO } from '@/lib/interactions/substanceClasses';

/**
 * /tags/interactions — the whole grid, plus a two-substance checker.
 *
 * WHY THE CHECKER IS FIRST
 *
 * The poster this is modelled on is a browsing artifact: 30x30 cells you scan
 * with a finger. On a phone that is close to unusable, and the actual question
 * is nearly always about a specific pair. So the checker leads and the grid
 * follows for people who want the overview.
 *
 * THE GRID IS RENDERED, NOT SIMULATED
 *
 * One <table> with real <th> row/column headers, so a screen reader announces
 * "MDMA, Alcohol, Caution" instead of reading 900 unlabelled cells. Each cell
 * carries its status as text in the accessible name; the colour is decoration
 * on top of that, never the message. It scrolls inside its own container —
 * `overflow-x: auto` on the wrapper, never on the page body.
 */

interface MatrixAxis {
  id: string;
  slug: string;
  name: string;
  nameEn?: string;
}
interface MatrixCell {
  a: string;
  b: string;
  status: string;
  severity: number;
  note: string | null;
  /** Which body rated THIS pair. Not every cell comes from the same source. */
  source: string;
  source_url: string;
}
interface MatrixSource {
  source: string;
  source_url: string;
  /** How many cells this source contributed, so 421 and 7 are distinguishable. */
  cells: number;
}
interface Matrix {
  axis: MatrixAxis[];
  cells: MatrixCell[];
  /**
   * The distinct sources actually present among `cells`, most-cited first.
   *
   * There is deliberately NO top-level `source` scalar. The RPC used to return
   * one and it was a literal 'tripsit' over a grid where 55 of 476 rows are
   * eve&rave or FDA labels; `20261207100000` removed it precisely so no caller
   * can state a single provenance for a multi-source grid.
   */
  sources?: MatrixSource[];
}

function useInteractionMatrix() {
  const { i18n } = useTranslation();
  return useQuery({
    // Substance names are translated here, keyed by slug, so the cache is per language.
    queryKey: ['substance-interaction-matrix', i18n.language],
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<Matrix> => {
      const { data, error } = await supabase.rpc('substance_interaction_matrix');
      if (error) throw error;
      const m = data as unknown as Matrix;
      return {
        ...m,
        axis: m.axis.map((s) => ({
          ...s,
          name: tr(`knowledge.substance.${s.slug}`, s.name),
          nameEn: s.name,
        })),
      };
    },
  });
}

function Legend() {
  const { t } = useTranslation();
  return (
    <div>
      {/* One row of chips is the key; the sentences behind each rating are one
          click away instead of a wall of text between the lookup and the chart. */}
      <ul
        className="m-0 flex list-none flex-wrap gap-2 p-0"
        aria-label={t('interactions.legend', 'What the colours mean')}
      >
        {INTERACTION_ORDER.map((s) => {
          const v = interactionVisual(s);
          const Icon = v.Icon;
          return (
            <li
              key={s}
              className="inline-flex items-center gap-1.5 rounded-badge px-2 py-1 text-2xs font-bold"
              style={{ backgroundColor: `hsl(${v.tint})`, color: `hsl(${v.ink})` }}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {v.label}
            </li>
          );
        })}
      </ul>
      <details className="mt-2">
        <summary className="cursor-pointer text-13 font-bold">
          {t('interactions.legendMore', 'What each rating means')}
        </summary>
        <dl className="m-0 mt-2 grid grid-cols-1 gap-x-4 gap-y-2 text-13 sm:grid-cols-[12rem_minmax(0,1fr)]">
          {INTERACTION_ORDER.map((s) => {
            const v = interactionVisual(s);
            return (
              <div key={s} className="contents">
                <dt className="font-bold">{v.label}</dt>
                <dd className="m-0 leading-relaxed text-muted-foreground">{v.meaning}</dd>
              </div>
            );
          })}
        </dl>
      </details>
    </div>
  );
}

export default function SubstanceInteractionsPage() {
  const { t } = useTranslation();
  const { data, isLoading } = useInteractionMatrix();
  const [searchParams, setSearchParams] = useSearchParams();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [hideSparse, setHideSparse] = useState(true);
  const [opened, setOpened] = useState<{ a: Substance; b: Substance } | null>(null);

  // Translated per locale and self-canonical: the edge serves the same strings
  // (functions/_lib/translatedRoutes.ts), checked by translatedRouteMeta.test.ts.
  useMeta({
    title: t('interactions.meta.title', 'Drug Interaction Chart | Queer Guide'),
    description: t(
      'interactions.meta.description',
      'Which substances are dangerous to combine: a risk rating for each pair, credited to the harm-reduction or regulatory source that assessed it.',
    ),
    selfCanonical: true,
  });

  const axis = useMemo(() => data?.axis ?? [], [data]);
  const byPair = useMemo(() => indexRatings((data?.cells ?? []) as Rating[]), [data]);
  const { data: aliases } = useSubstanceAliases(axis.map((x) => x.id));

  // Picks live in the URL (?with=ssris,mdma) so a result can be shared.
  // Unknown slugs and duplicates are dropped rather than shown as errors.
  const picks = useMemo(() => {
    const known = new Set(axis.map((x) => x.slug));
    const raw = (searchParams.get('with') ?? '').split(',').filter((x) => known.has(x));
    return [...new Set(raw)].slice(0, MAX_PICKS);
  }, [searchParams, axis]);
  const setPicks = (slugs: string[]) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (slugs.length) next.set('with', slugs.join(','));
        else next.delete('with');
        return next;
      },
      { replace: true },
    );

  const groups = useMemo(
    () => buildChartGroups(axis, byPair, { expanded, minRatings: hideSparse ? 5 : 0 }),
    [axis, byPair, expanded, hideSparse],
  );
  const toggleGroup = (slug: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  const openedPair = opened
    ? {
        ...opened,
        rating: byPair.get(pairKey(opened.a.id, opened.b.id)),
        covers: axis.filter(
          (x) => FOLDS_INTO[x.slug] === opened.a.slug || FOLDS_INTO[x.slug] === opened.b.slug,
        ),
      }
    : null;

  // No scalar fallback. It used to read the deprecated top-level `source`,
  // which `20261207100000` deleted because it always answered 'tripsit' — so
  // falling back to it would reinstate the exact misattribution this footer
  // exists to correct. If `sources` is absent the credit renders nothing, which
  // is the honest failure: silence rather than a wrong name.
  const credits = useMemo(() => creditSources(data?.sources ?? []), [data]);

  const introduction = (
    <KnowledgeSectionIntro
      title={t('interactions.title', 'Drug interaction chart')}
      introduction={t(
        'interactions.intro',
        'What happens when two substances are combined. Check a pair, or read the whole grid. This is a quick reference and not medical advice. A combination that is not listed is one the chart says nothing about, which is not the same as safe.',
      )}
      photo={KNOWLEDGE_PHOTOS_BY_SECTION.health}
      primary={{
        to: isLoading ? '/tags/health' : '#checker-h',
        label: isLoading
          ? t('knowledge.health', 'Health')
          : t('interactions.checkTitle', 'Check a combination'),
      }}
      secondary={
        isLoading ? undefined : { to: '/tags/health', label: t('knowledge.health', 'Health') }
      }
    />
  );

  if (isLoading) {
    return (
      <>
        <KnowledgeHeader section="health" intro={introduction}>
          <TagsSectionNav active="interactions" />
        </KnowledgeHeader>
        <PageContainer>
          <TrackLoader />
        </PageContainer>
      </>
    );
  }

  return (
    <>
      <KnowledgeHeader section="health" intro={introduction}>
        <TagsSectionNav active="interactions" />
      </KnowledgeHeader>
      <PageContainer>
        <div className="mt-4">
          <KnowledgeReadingLinks
            links={[
              { href: '/tags/health', label: t('knowledge.health', 'Health') },
              { href: '#checker-h', label: t('interactions.checkTitle', 'Check a combination') },
              { href: '#grid-h', label: t('interactions.gridTitle', 'Every combination') },
              ...(credits.length > 0
                ? [
                    {
                      href: '#interaction-sources',
                      label: t('knowledge.sources', 'Sources and references'),
                    },
                  ]
                : []),
            ]}
          />
        </div>

        {/* ── Lookup ───────────────────────────────────────────────────── */}
        <section className="mt-8 bg-muted rounded-element p-4" aria-labelledby="checker-h">
          <h2 id="checker-h" className="scroll-mt-24 text-title font-bold">
            {t('interactions.checkTitle', 'Check a combination')}
          </h2>
          <p className="mt-1 text-13 text-muted-foreground">
            {t(
              'interactions.lookupHint',
              'Pick one substance to see everything it is rated against, or two for one answer.',
            )}
          </p>
          <div className="mt-4">
            <InteractionLookup
              axis={axis}
              byPair={byPair}
              aliases={aliases}
              picks={picks}
              onPicksChange={setPicks}
            />
          </div>
        </section>

        {/* ── Full grid ────────────────────────────────────────────────── */}
        <section className="mt-8" aria-labelledby="grid-h">
          <h2 id="grid-h" className="scroll-mt-24 text-title font-bold">
            {t('interactions.gridTitle', 'Every combination')}
          </h2>
          <p className="mt-2 text-13 text-muted-foreground">
            {t('interactions.gridHint', 'Scroll sideways. {{n}} substances, {{c}} combinations.', {
              n: axis.length,
              c: data?.cells.length ?? 0,
            })}
          </p>
          <div className="mt-4">
            <Legend />
          </div>
          <div className="mt-4">
            <InteractionChart
              groups={groups}
              byPair={byPair}
              hideSparse={hideSparse}
              onHideSparseChange={setHideSparse}
              onToggleGroup={toggleGroup}
              selectedKey={opened ? pairKey(opened.a.id, opened.b.id) : null}
              onSelect={(a, b) => setOpened({ a, b })}
            />
          </div>
        </section>

        <InteractionCellPanel
          pair={openedPair}
          onClose={() => setOpened(null)}
          onCheck={(a, b) => {
            setOpened(null);
            setPicks([a.slug, b.slug]);
            document.getElementById('checker-h')?.scrollIntoView({ block: 'start' });
          }}
        />

        {/* THE CREDIT NAMES EVERY SOURCE IN THE GRID, NOT THE BIGGEST ONE.
          This read "published by TripSit" over all 476 cells while 48 of them
          are eve&rave Substanzhandbuch and 7 are FDA labels — the RPC returned
          its `source`/`source_url` keys as LITERALS, so the footer could only
          ever name one source. That denied two sources their credit and
          attributed 55 safety claims to an organisation that never made them.
          `sources` comes from the rows themselves (20261202100000).

          20261207100000 finished it: the deprecated scalars are DELETED from
          the payload, because they still answered 'tripsit' and any consumer
          reading them got the original false claim even after this footer was
          correct — and each cell now carries its own source, so the grid can
          say which body rated a given pair rather than only which bodies
          contributed somewhere. */}
        {credits.length > 0 && (
          <p
            id="interaction-sources"
            data-testid="interaction-credit"
            className="mt-8 scroll-mt-24 text-13 leading-relaxed text-muted-foreground"
          >
            {t('interactions.credit', 'Interaction data researched and published by')}{' '}
            {credits.map((s, i) => (
              <span key={s.name}>
                {/* Comma-joined, matching the per-tag band — no "and" key, because
                  conjunction placement is not translatable by concatenation. */}
                {i > 0 && ', '}
                <a href={s.url} target="_blank" rel="noopener noreferrer">
                  {s.name}
                </a>
              </span>
            ))}
            .{' '}
            {t(
              'interactions.creditTail',
              'Reproduced with attribution as a harm-reduction reference.',
            )}
          </p>
        )}
      </PageContainer>
    </>
  );
}
