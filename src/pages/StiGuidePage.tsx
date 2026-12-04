import { FeedbackButton } from '@/components/feedback/FeedbackButton';
import { SexRelationshipsPhoto } from '@/components/knowledge/SexRelationshipsPhoto';
import { useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { PageContainer } from '@/components/layout/PageContainer';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { TagsSectionNav } from '@/components/tags/index/TagsSectionNav';
import { Eyebrow } from '@/components/ui/Eyebrow';
import { PageIntro } from '@/components/layout/PageIntro';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { RouteStrip, type RouteStation } from '@/components/transit/RouteStrip';
import { useActiveStation } from '@/hooks/useActiveStation';
import { useMeta } from '@/hooks/useMeta';
import { tr } from '@/lib/knowledgeI18n';
import { SourcedText } from '@/components/interactions/SourcedText';
import { useGeoCountry } from '@/hooks/useGeoCountry';
import { TestingSitesBand } from '@/components/health/TestingSitesBand';
import { RiskMark } from '@/components/health/RiskMark';
import { PracticeLookup } from '@/components/sti/PracticeLookup';
import { StiCellPanel } from '@/components/sti/StiCellPanel';
import { groupLabel, practiceDescription } from '@/lib/stiGuide/practiceLookup';
import { Clock, FlaskConical, Syringe } from '@/components/icons';
import { protectionIcon } from '@/lib/stiProtectionIcons';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { TRANSMISSION_RISK_ORDER, transmissionRiskVisual } from '@/lib/stiRisk';
import {
  groupPractices,
  orderedPractices,
  routesFor,
  weekOffsetPercent,
  barStartPercent,
  WEEK_TICKS,
  SCALE_WEEKS,
  type Cell,
  type Practice,
  type Sti,
} from '@/lib/stiGuideModel';

/**
 * /tags/sti-guide — the full sexual-health reference: how infections spread,
 * what prevents them, and when a test can detect them.
 *
 * THE FORM IS A WALL CHART, not a spreadsheet. This descends from a printed
 * harm-reduction card (Depistage.be, handed out by Kink Responsibly at
 * Darklands), and the redesign of 2026-09-04 took it back toward that: numbered
 * plates, upright labels, a key you read once, and one question answered per
 * plate in the order a person actually asks them — what am I at risk of, what
 * protects me, when do I test, where do I go.
 *
 * What that replaced, and why each thing had to go:
 *
 * - **Diagonal column headers.** Both wide tables set their `<th>` to `h-32`
 *   and rotated the label -45°. That spent 128px — 23% of the transmission
 *   table's height and 28% of the protection table's — on labels that are
 *   harder to read than upright ones, overflowed the table box on the right
 *   (measured: last header ended at x=1156 inside a table ending at 1286, and
 *   at mobile "Faecal contact (scat)" simply ran out of the frame), and drifted
 *   left of the columns they name because `origin-bottom-left` moves a rotated
 *   box away from its cell. Upright labels wrapping in a narrow column cost
 *   ~56px and sit over their own data.
 *
 * - **Horizontal scroll as the mobile story.** The transmission grid needed
 *   3.66× the viewport at 375px (1254px of table in 343px of container), so a
 *   phone reader saw 3 of 13 practices at a time under 280px of slanted text.
 *   This is the sexual-health reference linked from the main nav; it cannot be
 *   a chart you have to drag. Below `lg` it is now one block per infection
 *   listing only the routes that exist, worst first — no scroll at all. The
 *   grid is the cross-reference view and appears when it fits.
 *
 * - **"Match & protect" as an 11×8 dot grid followed by the same 8 methods as
 *   a description list.** The grid was 663px wide in a 1376px container — half
 *   empty, never scrolling, its `overflow-x-auto` inert — and answered
 *   "method M covers what?" only by cross-referencing a legend printed
 *   directly beneath it. Folding the two into one block per method puts the
 *   name, the description and the infections it covers in one place. The
 *   inverse question ("what protects me from HIV?") is answered where it is
 *   actually asked: on that infection's own card here, and on /tags/hiv.
 *
 * - **A bar with no scale.** The testing bars varied in length against nothing,
 *   so their length carried no quantity. They now sit on a labelled 0–16 week
 *   axis with ticks behind them.
 *
 * Two invariants this page inherits and must keep:
 *
 * 1. **Every filled mark carries its ink border** — see `RiskMark`, which is
 *    now the only thing allowed to draw one. This page previously drew fills
 *    with `border-width: 0`, against an explicit contract in `stiRisk.ts`.
 * 2. **Motion-free.** Health content one click from the crisis surfaces, so it
 *    follows the /help convention: no reveals, no transitions beyond focus.
 */

/** The RPC payload names these three; the shapes live in `stiGuideModel` so
 *  the pure model and the page cannot describe the same row differently. */
type MatrixSti = Sti;
type MatrixPractice = Practice;
type MatrixCell = Cell;

interface TransmissionMatrix {
  stis: MatrixSti[];
  practices: MatrixPractice[];
  cells: MatrixCell[];
  source: string;
  source_url: string;
  /** Every source that rated a visible cell, Depistage.be first. */
  sources?: { name: string; url: string }[];
}
interface ProtectionLink {
  tag: string;
  method: string;
}
interface TestingRow {
  tag: string;
  test_kind: string;
  sample: string;
  earliest_weeks: number | null;
  symptoms_only: boolean;
  note: string | null;
}
interface ProtectionMatrix {
  stis: MatrixSti[];
  methods: { slug: string; label: string; description: string }[];
  links: ProtectionLink[];
  testing: TestingRow[];
}

// Names from the RPCs are English; they are translated here, keyed by slug, so
// the cache is per language.
const slugKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const trInfection = <T extends { slug: string; name: string }>(s: T): T => ({
  ...s,
  name: tr(`stiGuide.infections.${s.slug}`, s.name),
});

function useTransmissionMatrix() {
  const { i18n } = useTranslation();
  return useQuery({
    queryKey: ['sti-transmission-matrix', i18n.language],
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<TransmissionMatrix> => {
      const { data, error } = await untypedRpc<TransmissionMatrix>('sti_transmission_matrix');
      if (error) throw new Error(error.message);
      const m = data as unknown as TransmissionMatrix;
      return {
        ...m,
        stis: m.stis.map(trInfection),
        practices: m.practices.map((p) => ({
          ...p,
          label: tr(`stiGuide.practices.${p.slug}`, p.label),
        })),
      };
    },
  });
}

function useProtectionMatrix() {
  const { i18n } = useTranslation();
  return useQuery({
    queryKey: ['sti-protection-matrix', i18n.language],
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<ProtectionMatrix> => {
      const { data, error } = await untypedRpc<ProtectionMatrix>('sti_protection_matrix');
      if (error) throw new Error(error.message);
      const m = data as unknown as ProtectionMatrix;
      return {
        ...m,
        stis: m.stis.map(trInfection),
        // Test types have no slug; the key is the English label, slugified.
        testing: m.testing.map((x) => ({
          ...x,
          test_kind: tr(`stiGuide.testKind.${slugKey(x.test_kind)}`, x.test_kind),
        })),
        methods: m.methods.map((x) => ({
          ...x,
          label: tr(`stiGuide.methods.${x.slug}.label`, x.label),
          description: tr(`stiGuide.methods.${x.slug}.description`, x.description),
        })),
      };
    },
  });
}

/**
 * A numbered reference section, separated like the overview reading groups.
 */
function Plate({
  n,
  id,
  title,
  lead,
  children,
}: {
  n: string;
  id: string;
  title: string;
  lead?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="mt-10 border-t border-border pt-8 md:mt-12 md:pt-10">
      <div className="flex items-baseline gap-4">
        <span aria-hidden="true" className="font-display text-headline">
          {n}
        </span>
        <h2
          id={id}
          className="scroll-mt-24 text-balance font-display text-headline md:text-display"
        >
          {title}
        </h2>
      </div>
      {lead && (
        <p className="mt-4 max-w-reading text-body-lg leading-relaxed text-muted-foreground">
          {lead}
        </p>
      )}
      <div className="mt-8">{children}</div>
    </section>
  );
}

/**
 * One testing window: the value as TEXT, then the bar as a pure graphic.
 *
 * The first draft printed `{kind} · {n}w+` INSIDE the bar. The bar is
 * `left:{weeks}% right:0`, so its width is `16 − weeks` — the later the window,
 * the narrower the box that has to hold the longer label. Measured at 375px:
 * HIV's *"Rapid test / self-test · 12w+"* got a 76px box, wrapped to three
 * lines inside a fixed 28px one, and the overflow rendered `text-background` on
 * the page background — paper on paper. The `12w+` was sliced in half and the
 * rest was invisible. The single number a reader opens this plate to get was
 * destroyed on the narrowest layout, i.e. exactly where it matters most.
 *
 * No amount of clamping fixes text inside a box whose width is the inverse of
 * the text's importance, so the text moved out. The bar is now 12px of pure
 * graphic and carries no glyphs at all; it can shrink to nothing without
 * costing a character. Its left edge is the datum — see the plate's lead.
 */
function TestingWindow({ row, axis = false }: { row: TestingRow; axis?: boolean }) {
  const { t } = useTranslation();

  if (row.symptoms_only) {
    return (
      <span className="inline-block rounded-element bg-surface-container px-2 py-1.5 text-2xs font-bold uppercase tracking-label">
        {t('stiGuide.symptomsOnly', 'Only when symptoms are present')}
      </span>
    );
  }

  return (
    <>
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-13 font-bold">{row.test_kind}</span>
        <span className="inline-flex items-center gap-1 rounded-badge bg-foreground px-2 py-0.5 text-2xs font-bold text-background">
          <Clock size={12} aria-hidden />
          {t('stiGuide.fromWeekN', 'from week {{n}}', { n: row.earliest_weeks })}
        </span>
      </span>
      <span
        aria-hidden="true"
        data-information-geometry="true"
        className="relative mt-2 block h-3 overflow-hidden rounded-full bg-card"
      >
        {/* Ticks sit behind the bar so a value can be read off the chart
            without a trip back to the axis. */}
        {WEEK_TICKS.map((w) => (
          <span
            key={w}
            className="absolute inset-y-0 w-px bg-border"
            style={{ left: `${weekOffsetPercent(w)}%` }}
          />
        ))}
        <span
          className="absolute inset-y-0 right-0 rounded-full bg-foreground"
          style={{ left: `${barStartPercent(row.earliest_weeks ?? 0)}%` }}
        />
      </span>
      {axis && (
        <span
          aria-hidden="true"
          className="relative mt-1 block h-4 text-3xs font-bold text-muted-foreground"
        >
          {WEEK_TICKS.map((w, i) => (
            <span
              key={w}
              className="absolute top-0 whitespace-nowrap"
              style={{
                left: `${weekOffsetPercent(w)}%`,
                transform:
                  i === 0
                    ? undefined
                    : i === WEEK_TICKS.length - 1
                      ? 'translateX(-100%)'
                      : 'translateX(-50%)',
              }}
            >
              {i === WEEK_TICKS.length - 1 ? `${w} wk` : w}
            </span>
          ))}
        </span>
      )}
      <span className="sr-only">
        {t('stiGuide.reliableFrom', '{{kind}} reliable from {{n}} weeks', {
          kind: row.test_kind,
          n: row.earliest_weeks,
        })}
      </span>
    </>
  );
}

/** The key. Read once, applies to every mark on the page. */
function Key() {
  const { t } = useTranslation();
  return (
    <div className="mt-10 rounded-container bg-surface-container p-4">
      <Eyebrow>{t('stiGuide.legend', 'What the marks mean')}</Eyebrow>
      <ul className="mt-4 grid grid-cols-1 list-none gap-x-8 gap-y-4 p-0 sm:grid-cols-2 xl:grid-cols-4">
        {TRANSMISSION_RISK_ORDER.map((risk) => (
          <li key={risk} className="flex items-start gap-2">
            <RiskMark risk={risk} label className="mt-0.5 shrink-0" />
            <span className="text-13 leading-relaxed text-muted-foreground">
              {transmissionRiskVisual(risk).meaning}
            </span>
          </li>
        ))}
        {/* The droplet is drawn ON a tinted mark everywhere else on this page —
            it is a modifier, never a standalone chip. The first draft hand-rolled
            a paper swatch here, which broke the row's grammar (1px against every
            real mark's 2px) and taught a mark the chart never draws. It also
            reached for `border-foreground` — the theme token `RISK_MARK_BORDER`
            exists to avoid, inverting in dark mode — inside the very legend that
            defines the vocabulary. It is a real mark now. */}
        <li className="flex items-start gap-2">
          <span className="mt-0.5 flex shrink-0 items-center gap-2">
            <RiskMark risk="high" blood describedByRow />
            <span className="text-2xs font-bold uppercase tracking-label">
              {t('stiGuide.blood', 'With blood')}
            </span>
          </span>
          <span className="text-13 leading-relaxed text-muted-foreground">
            {t(
              'stiGuide.bloodMeaning',
              'Risk exists, or rises sharply, when blood is involved (fisting, menstruation, lesions, slamming).',
            )}
          </span>
        </li>
        <li className="flex items-start gap-2">
          <span
            aria-hidden="true"
            className="mt-0.5 block h-7 w-12 shrink-0 rounded-badge border border-dashed border-input"
          />
          <span className="text-13 leading-relaxed text-muted-foreground">
            {t('stiGuide.noRouteKey', 'No documented route. Not proof of zero risk.')}
          </span>
        </li>
      </ul>
    </div>
  );
}

/**
 * No stations until the plates exist.
 *
 * `useActiveStation` seeds itself from the inbound fragment, then an effect
 * re-runs the jump once the headings are in the DOM. Handing it the real list
 * while the page is still a `<TrackLoader/>` meant that effect fired against a
 * document with none of those ids: `getElementById` returned null, it never
 * pinned, its dep list (`[sections.length]`) never changed so it never retried,
 * and its scroll spy fell through to `sections[0]` — which differs from the
 * seeded id, so it recorded a USER MOVE and rewrote the hash.
 *
 * Measured: a cold load of `/tags/sti-guide#testing-h` scrolled to the right
 * plate, then relabelled the rail `transmission-h` and rewrote the URL to
 * `#transmission-h`. The rail exists so a reader can send someone one plate;
 * this made every such link decay to plate 01 on arrival. Swapping to the real
 * list only once the data has landed changes `sections.length` 0 → 4, which is
 * exactly the signal that effect waits for.
 */
const NO_PLATES: RouteStation[] = [];

export default function StiGuidePage() {
  const { t } = useTranslation();
  const { data: matrix, isLoading: loadingMatrix, isError: matrixError } = useTransmissionMatrix();
  const {
    data: protection,
    isLoading: loadingProtection,
    isError: protectionError,
  } = useProtectionMatrix();
  const geo = useGeoCountry();

  const ready = !loadingMatrix && !loadingProtection && !matrixError && !protectionError;

  /** Titles go through `t()` like the headings they name. As a module constant
   *  this list could not, so the first translation to land would have put an
   *  English rail over translated plates — and `useActiveStation` matches on
   *  `id`, so nothing would have complained. */
  const plates = useMemo<RouteStation[]>(
    () => [
      { id: 'transmission-h', title: t('stiGuide.matrixTitle', 'How STIs are transmitted') },
      { id: 'protect-h', title: t('stiGuide.protectTitle', 'What protects you') },
      { id: 'testing-h', title: t('stiGuide.testingTitle', 'When to test') },
      // The id `TestingSitesBand` puts on its own heading.
      { id: 'testing-sites', title: t('testing.where_to_test', 'Where to get tested') },
    ],
    [t],
  );

  const { activeId, goToStation } = useActiveStation(ready ? plates : NO_PLATES);

  // Translated per locale and self-canonical: the edge serves the same strings
  // (functions/_lib/translatedRoutes.ts), checked by translatedRouteMeta.test.ts.
  useMeta({
    title: t('stiGuide.meta.title', 'STI Guide: Transmission, Testing, Protection | Queer Guide'),
    description: t(
      'stiGuide.meta.description',
      'How STIs spread, when a test can detect them, and which prevention method protects against which infection. A harm-reduction reference.',
    ),
    selfCanonical: true,
  });

  /** Grouped by KEY, ordered by the declared vocabulary — never run-length
   *  encoded off arrival order. See the note in `stiGuideModel.ts`: the RPC
   *  does not sort, and the old encoding printed two of the four bands twice. */
  const groups = useMemo(() => groupPractices(matrix?.practices ?? []), [matrix]);
  const practices = useMemo(() => orderedPractices(groups), [groups]);

  const cellByKey = useMemo(() => {
    const m = new Map<string, MatrixCell>();
    for (const c of matrix?.cells ?? []) m.set(`${c.tag}|${c.practice}`, c);
    return m;
  }, [matrix]);

  /**
   * `sti_protection_matrix`'s `links` aggregate carries no ORDER BY — unlike
   * its `methods` and `testing` arrays — so both maps below inherit whatever
   * order Postgres hands back. Left alone that means "Protects against" can
   * reorder between two deploys with no data change, and the same infection's
   * protections print in one order here and another on `/tags/<slug>` (which
   * gets `m.sort` from `get_tag_sti_profile`).
   *
   * Both are therefore sorted against a list that IS ordered: `stis` for the
   * chips, `methods` for the reverse lookup. Client-side, because the fix has
   * to hold for the deployed RPC as it exists today.
   */
  const stiRank = useMemo(
    () => new Map((protection?.stis ?? []).map((s, i) => [s.id, i])),
    [protection],
  );
  const methodRank = useMemo(
    () => new Map((protection?.methods ?? []).map((m, i) => [m.slug, i])),
    [protection],
  );

  /** method slug → the infections it meaningfully protects against. Built in
   *  the methods' direction because that is the direction plate 02 reads. */
  const stisByMethod = useMemo(() => {
    const byId = new Map((protection?.stis ?? []).map((s) => [s.id, s]));
    const m = new Map<string, MatrixSti[]>();
    for (const l of protection?.links ?? []) {
      const sti = byId.get(l.tag);
      if (!sti) continue;
      const list = m.get(l.method) ?? [];
      list.push(sti);
      m.set(l.method, list);
    }
    for (const list of m.values()) {
      list.sort((a, b) => (stiRank.get(a.id) ?? 0) - (stiRank.get(b.id) ?? 0));
    }
    return m;
  }, [protection, stiRank]);

  /** The reverse lookup, for the per-infection cards. */
  const methodsBySti = useMemo(() => {
    const bySlug = new Map((protection?.methods ?? []).map((x) => [x.slug, x]));
    const m = new Map<string, { slug: string; label: string }[]>();
    for (const l of protection?.links ?? []) {
      const method = bySlug.get(l.method);
      if (!method) continue;
      const list = m.get(l.tag) ?? [];
      list.push(method);
      m.set(l.tag, list);
    }
    for (const list of m.values()) {
      list.sort((a, b) => (methodRank.get(a.slug) ?? 0) - (methodRank.get(b.slug) ?? 0));
    }
    return m;
  }, [protection, methodRank]);

  const testingByTag = useMemo(() => {
    const m = new Map<string, TestingRow[]>();
    for (const row of protection?.testing ?? []) {
      const list = m.get(row.tag) ?? [];
      list.push(row);
      m.set(row.tag, list);
    }
    return m;
  }, [protection]);

  // "What I do" picks live in the URL (?do=rimming,kissing) so a result can
  // be shared; unknown slugs are dropped. A link with picks opens that view.
  const [searchParams, setSearchParams] = useSearchParams();
  const [mode, setMode] = useState<'practice' | 'infection'>(() =>
    searchParams.get('do') ? 'practice' : 'infection',
  );
  const picked = useMemo(() => {
    const known = new Set(practices.map((p) => p.slug));
    return [...new Set((searchParams.get('do') ?? '').split(',').filter((x) => known.has(x)))];
  }, [searchParams, practices]);
  const setPicked = (slugs: string[]) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (slugs.length) next.set('do', slugs.join(','));
        else next.delete('do');
        return next;
      },
      { replace: true },
    );
  const [openCell, setOpenCell] = useState<{
    sti: MatrixSti;
    practice: MatrixPractice;
    cell: MatrixCell | undefined;
  } | null>(null);

  if (loadingMatrix || loadingProtection) {
    return (
      <>
        <KnowledgeHeader section="health">
          <TagsSectionNav active="sti-guide" />
        </KnowledgeHeader>
        <PageContainer>
          <TrackLoader />
        </PageContainer>
      </>
    );
  }

  // Only `isLoading` was consumed before, so a failed RPC rendered the whole
  // chart EMPTY and authoritative — masthead, key, four plates, and a lead
  // reading "0 infections across 0 practices" — with no error and no retry. On
  // a page whose entire subject is which activities carry risk, a blank grid
  // does not read as "we could not load this", it reads as "no risk here". An
  // empty safety chart is worse than no safety chart.
  if (matrixError || protectionError) {
    return (
      <>
        <KnowledgeHeader section="health">
          <TagsSectionNav active="sti-guide" />
        </KnowledgeHeader>
        <PageContainer>
          <Eyebrow>{t('stiGuide.eyebrow', 'Sexual health')}</Eyebrow>
          <h2 className="mt-2 font-display text-display">{t('stiGuide.title', 'The STI guide')}</h2>
          <p className="mt-6 max-w-reading text-body-lg leading-relaxed">
            {t(
              'stiGuide.loadError',
              'This reference could not be loaded, so nothing below it can be trusted right now. Reload the page, and if it keeps failing, use the source directly rather than assuming an activity is safe.',
            )}
          </p>
          <p className="mt-6">
            <a href="https://depistage.be/" target="_blank" rel="noopener noreferrer">
              Depistage.be
            </a>
          </p>
        </PageContainer>
      </>
    );
  }

  const stis = matrix?.stis ?? [];
  const extraSources = (matrix?.sources ?? []).filter((src) => src.name !== 'Depistage.be');
  const methods = protection?.methods ?? [];
  const pathogenLabel = (p: string) =>
    p === 'virus' ? t('stiGuide.virus', 'virus') : t('stiGuide.bacteria', 'bacteria');

  return (
    <>
      <KnowledgeHeader
        section="health"
        intro={
          <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-12">
            <div>
              <LocalizedLink
                to="/tags/sex-relationships"
                className="mb-4 inline-flex min-h-11 items-center text-body font-bold underline underline-offset-4"
              >
                {t('knowledge.sexRelationships', 'Sex & relationships')}
              </LocalizedLink>
              <PageIntro
                title={t('stiGuide.title', 'The STI guide')}
                lede={t(
                  'stiGuide.intro',
                  'How infections spread during unprotected sex, when a test can detect them, and which prevention method covers which infection. A quick reference, not medical advice.',
                )}
              />
            </div>
            <div className="w-full max-w-sm lg:justify-self-end">
              <SexRelationshipsPhoto
                photo="coffee-hands"
                alt={t('sexRelationships.photos.coffee-hands')}
                priority
                sizes="(min-width: 640px) 384px, 100vw"
              />
            </div>
          </div>
        }
      >
        <TagsSectionNav active="sti-guide" />
      </KnowledgeHeader>
      <PageContainer>
        {/* Stated up here rather than as a footnote by the chart. A gap in the
          grid is the single most misreadable thing on this page, and the
          sentence that disarms it has to arrive before the grid, not after. */}
        <p className="mt-2 max-w-reading text-13 font-bold leading-relaxed">
          {t(
            'stiGuide.unmarked',
            'A practice that is not marked is one this data says nothing about. That is not the same as no risk.',
          )}
        </p>

        {/* The four plates as stations. Earns its place on length alone: the
          per-infection blocks put the narrow layout at ~12,600px, so "when do I
          test" is eleven infection blocks below the fold and a reader who came
          for it would otherwise scroll the whole transmission chart to reach
          it. Anchors, not buttons — see RouteStrip: a section of this page
          becomes linkable, which for a reference someone sends to a partner is
          the difference between "read the STI guide" and "read this bit". */}
        <RouteStrip
          stations={plates}
          activeId={activeId}
          onNavigate={goToStation}
          orientation="horizontal"
          label={t('stiGuide.sections', 'Sections')}
          className="mt-4"
        />
        <Key />

        {/* ── 01 · How it spreads ──────────────────────────────────────────── */}
        <Plate
          n="01"
          id="transmission-h"
          title={t('stiGuide.matrixTitle', 'How STIs are transmitted')}
          lead={t(
            'stiGuide.matrixLead',
            'Every documented route, during sex without protection. {{s}} infections across {{p}} practices.',
            { s: stis.length, p: practices.length },
          )}
        >
          <div
            role="group"
            aria-label={t('stiGuide.viewBy', 'Start from')}
            className="mb-6 inline-flex rounded-element bg-surface-container p-1"
          >
            {(
              [
                ['practice', t('stiGuide.byPractice', 'What I do')],
                ['infection', t('stiGuide.byInfection', 'An infection')],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={mode === key}
                onClick={() => setMode(key)}
                className={
                  mode === key
                    ? 'min-h-11 rounded-element bg-foreground px-4 text-13 font-bold text-background'
                    : 'min-h-11 rounded-element px-4 text-13 font-bold'
                }
              >
                {label}
              </button>
            ))}
          </div>

          {mode === 'practice' ? (
            <PracticeLookup
              stis={stis}
              groups={groups}
              cells={matrix?.cells ?? []}
              methodsBySti={methodsBySti}
              picked={picked}
              onPickedChange={setPicked}
            />
          ) : (
            <>
              {/* Cross-reference view. Appears only where all 13 columns fit; below
            that the reader gets the per-infection blocks instead, which say the
            same thing without a drag gesture. */}
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full min-w-[60rem] border-collapse">
                  <caption className="sr-only">
                    {t(
                      'stiGuide.matrixCaption',
                      'STI transmission matrix. Each cell gives the transmission risk of the column practice for the row infection during unprotected sex.',
                    )}
                  </caption>
                  {/* Real <colgroup> elements. `scope="colgroup"` names the group a
                header spans, and with no colgroups in the table there were no
                groups for it to name — the attribute was decoration, and the
                four practice bands existed only as a visual rule. Emitting them
                makes the grouping a structure assistive tech can actually walk,
                which on a 13-column risk chart is the difference between "which
                band am I in" and counting columns. */}
                  <colgroup />
                  {groups.map((g) => (
                    <colgroup key={g.group} span={g.practices.length} />
                  ))}
                  <thead>
                    <tr>
                      <td className="w-40" />
                      {groups.map((g) => (
                        <th
                          key={g.group}
                          scope="colgroup"
                          colSpan={g.practices.length}
                          className="rounded-element bg-surface-container-high px-2 py-2 text-left text-2xs font-bold uppercase tracking-label"
                        >
                          {groupLabel(g.group)}
                        </th>
                      ))}
                    </tr>
                    <tr>
                      <th scope="col" className="w-40 align-bottom">
                        <span className="sr-only">{t('stiGuide.sti', 'Infection')}</span>
                      </th>
                      {groups.flatMap((g) =>
                        g.practices.map((p) => (
                          <th
                            key={p.slug}
                            scope="col"
                            className="w-[7.5%] px-1.5 pb-2 pt-4 align-bottom text-2xs font-bold leading-tight"
                            title={practiceDescription(p.slug)}
                          >
                            {p.label}
                          </th>
                        )),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {stis.map((sti) => (
                      <tr key={sti.id}>
                        <th
                          scope="row"
                          className="rounded-element bg-surface-container py-1.5 pl-4 pr-4 text-left align-middle"
                        >
                          <LocalizedLink
                            to={`/tags/${encodeURIComponent(sti.slug)}`}
                            className="text-13 font-bold text-foreground no-underline hover:underline"
                          >
                            {sti.name}
                          </LocalizedLink>
                          <span className="ml-2 text-3xs uppercase tracking-label text-muted-foreground">
                            {pathogenLabel(sti.pathogen)}
                          </span>
                        </th>
                        {groups.flatMap((g) =>
                          g.practices.map((p) => {
                            const cell = cellByKey.get(`${sti.id}|${p.slug}`);
                            if (!cell) {
                              return (
                                <td
                                  key={p.slug}
                                  className="cursor-pointer px-0.5 py-1.5 text-center align-middle"
                                  onClick={() => setOpenCell({ sti, practice: p, cell: undefined })}
                                >
                                  {/* A gap is a statement, not a void: a dashed outline
                                says "considered, no documented route" without
                                reading as an empty — i.e. safe — square. */}
                                  <span
                                    aria-hidden="true"
                                    className="mx-auto block h-7 w-full max-w-12 rounded-badge border border-dashed border-input"
                                  />
                                  <span className="sr-only">
                                    {sti.name}, {p.label}:{' '}
                                    {t('stiGuide.noEntry', 'no documented route')}
                                  </span>
                                </td>
                              );
                            }
                            return (
                              <td
                                key={p.slug}
                                className="cursor-pointer px-0.5 py-1.5 align-middle"
                                onClick={() => setOpenCell({ sti, practice: p, cell })}
                                title={[
                                  `${sti.name}, ${p.label}: ${transmissionRiskVisual(cell.risk).label}`,
                                  cell.blood ? t('stiGuide.bloodNote', 'risk with blood') : null,
                                  cell.source,
                                ]
                                  .filter(Boolean)
                                  .join('\n')}
                              >
                                <RiskMark
                                  risk={cell.risk}
                                  blood={cell.blood}
                                  fill
                                  srLabel={`${sti.name}, ${p.label}: ${transmissionRiskVisual(cell.risk).label}${
                                    cell.blood
                                      ? ` — ${t('stiGuide.bloodNote', 'risk with blood')}`
                                      : ''
                                  }`}
                                />
                              </td>
                            );
                          }),
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Narrow view: one block per infection, worst route first. Not a
            degraded table — a different question, asked the way someone on a
            phone asks it. */}
              <ul className="m-0 list-none space-y-4 p-0 lg:hidden">
                {stis.map((sti) => {
                  const routes = routesFor(sti, practices, matrix?.cells ?? []);
                  const prevention = methodsBySti.get(sti.id) ?? [];
                  return (
                    <li key={sti.id} className="rounded-container bg-card p-6 shadow-soft">
                      <h3 className="flex flex-wrap items-baseline gap-x-2">
                        <LocalizedLink
                          to={`/tags/${encodeURIComponent(sti.slug)}`}
                          className="font-display text-headline text-foreground no-underline hover:underline"
                        >
                          {sti.name}
                        </LocalizedLink>
                        <span className="text-2xs uppercase tracking-label text-muted-foreground">
                          {pathogenLabel(sti.pathogen)}
                        </span>
                      </h3>

                      {routes.length > 0 ? (
                        <ul className="m-0 mt-4 list-none p-0">
                          {routes.map((r) => (
                            <li
                              key={r.practice.slug}
                              className="flex items-center gap-2 rounded-element px-2 py-2 even:bg-muted"
                            >
                              {/* Fixed slot so names line up when a blood route
                            carries a second glyph. */}
                              <span className="flex w-14 shrink-0">
                                <RiskMark
                                  risk={r.risk}
                                  blood={r.blood}
                                  size="sm"
                                  srLabel={`${transmissionRiskVisual(r.risk).label}${
                                    r.blood
                                      ? ` — ${t('stiGuide.bloodNote', 'risk with blood')}`
                                      : ''
                                  }`}
                                />
                              </span>
                              <span className="text-13 font-bold">{r.practice.label}</span>
                              <span className="ml-auto text-3xs uppercase tracking-label text-muted-foreground">
                                {groupLabel(r.practice.group)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-2 text-13 text-muted-foreground">
                          {t('stiGuide.noRoutes', 'No transmission route is documented here.')}
                        </p>
                      )}

                      {prevention.length > 0 && (
                        <div className="mt-4">
                          <p className="text-2xs font-bold uppercase tracking-label text-muted-foreground">
                            {t('stiGuide.protectedBy', 'Protected by')}
                          </p>
                          <ul className="m-0 mt-2 flex list-none flex-wrap gap-2 p-0">
                            {prevention.map((m) => {
                              const Icon = protectionIcon(m.slug);
                              return (
                                <li
                                  key={m.slug}
                                  className="inline-flex items-center gap-1.5 rounded-badge bg-muted px-2.5 py-1 text-13 font-bold"
                                >
                                  <Icon size={14} aria-hidden />
                                  {m.label}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </Plate>

        {/* ── 02 · What protects you ───────────────────────────────────────── */}
        <Plate
          n="02"
          id="protect-h"
          title={t('stiGuide.protectTitle', 'What protects you')}
          lead={t(
            'stiGuide.protectIntro',
            'No single method covers everything. Stacking them is what public health calls combination prevention.',
          )}
        >
          <ul className="m-0 grid grid-cols-1 list-none gap-x-12 gap-y-8 p-0 md:grid-cols-2">
            {methods.map((m) => {
              const covered = stisByMethod.get(m.slug) ?? [];
              const MIcon = protectionIcon(m.slug);
              return (
                <li key={m.slug} className="rounded-container bg-surface-container p-6 shadow-soft">
                  <h3 className="flex items-center gap-2.5 text-title font-bold">
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-background">
                      <MIcon size={20} aria-hidden />
                    </span>
                    {m.label}
                  </h3>
                  <p className="mt-2 max-w-reading text-13 leading-relaxed text-muted-foreground">
                    {m.description}
                  </p>
                  <p className="mt-2 text-2xs font-bold uppercase tracking-label text-muted-foreground">
                    {covered.length > 0
                      ? t('stiGuide.covers', 'Protects against')
                      : t('stiGuide.coversNone', 'Not an infection-specific method')}
                  </p>
                  {covered.length > 0 && (
                    <ul className="m-0 mt-2 flex list-none flex-wrap gap-2 p-0">
                      {covered.map((s) => (
                        <li key={s.id}>
                          <LocalizedLink
                            to={`/tags/${encodeURIComponent(s.slug)}`}
                            className="inline-block rounded-badge bg-background px-2 py-1.5 text-2xs font-bold text-foreground no-underline hover:bg-foreground hover:text-background"
                          >
                            {s.name}
                          </LocalizedLink>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </Plate>

        {/* ── 03 · When to test ────────────────────────────────────────────── */}
        <Plate
          n="03"
          id="testing-h"
          title={t('stiGuide.testingTitle', 'When to test')}
          lead={t(
            'stiGuide.testingIntro',
            // The bar spans `weeks → 16`, so its LENGTH encodes 16 minus the
            // window, not the window: chlamydia at 2w draws the longest bar of
            // all. The first draft said "the bar shows how many weeks…", which
            // told a reader to read the exact inverse of the datum. The mark that
            // carries the number is the bar's LEFT EDGE, and the copy now says so.
            'Every infection needs an incubation period before a test can find it. Each bar starts at the point a test becomes reliable and runs to the end of the scale. Testing before it starts can miss a real infection.',
          )}
        >
          {/* Wide: one table, all four columns visible, no scroll. */}
          <div className="hidden lg:block">
            <table className="w-full border-collapse">
              <caption className="sr-only">
                {t(
                  'stiGuide.testingCaption',
                  'Testing windows per STI: earliest reliable test moment, test kind and sample.',
                )}
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="w-40 pb-2 text-left text-2xs uppercase tracking-label">
                    {t('stiGuide.sti', 'Infection')}
                  </th>
                  <th scope="col" className="w-1/2 pb-2 pl-4 text-left">
                    <span className="text-2xs uppercase tracking-label">
                      {t('stiGuide.window', 'Weeks after the risk')}
                    </span>
                    {/* The axis. A bar length only means a quantity against a
                      scale; the ruler is what makes 6w and 12w comparable.

                      Each label is placed by `weekOffsetPercent` — the SAME
                      function that places the tick rules and the bars below —
                      rather than by `justify-between`. Flex distributes label
                      BOXES while a tick is a point, so the two only coincide by
                      luck at evenly-spaced values; add a tick at 6 and the
                      numbers would silently stop naming the lines they sit
                      above. The end labels are anchored rather than centred so
                      the scale cannot overhang into the next column. */}
                    <span
                      aria-hidden="true"
                      className="relative mt-1 block h-4 text-3xs font-bold text-muted-foreground"
                    >
                      {WEEK_TICKS.map((w, i) => (
                        <span
                          key={w}
                          className="absolute top-0"
                          style={{
                            left: `${weekOffsetPercent(w)}%`,
                            transform:
                              i === 0
                                ? undefined
                                : i === WEEK_TICKS.length - 1
                                  ? 'translateX(-100%)'
                                  : 'translateX(-50%)',
                          }}
                        >
                          {w}
                        </span>
                      ))}
                    </span>
                  </th>
                  <th scope="col" className="pb-2 pl-4 text-left text-2xs uppercase tracking-label">
                    {t('stiGuide.sample', 'Sample')}
                  </th>
                  <th scope="col" className="pb-2 pl-4 text-left text-2xs uppercase tracking-label">
                    {t('stiGuide.vaccineCol', 'Vaccine?')}
                  </th>
                </tr>
              </thead>
              {/* One <tbody> per infection so `scope="rowgroup"` on the name is
                true for every row it spans. A `scope="row"` header anchors to
                its OWN row, so on the three infections with two test kinds
                (syphilis, hep C, HIV) rows 2..n lost the association. */}
              {(protection?.stis ?? []).map((sti) => {
                const rows = testingByTag.get(sti.id) ?? [];
                const nameCell = (
                  <th
                    scope="rowgroup"
                    rowSpan={Math.max(rows.length, 1)}
                    className="py-2 pr-4 text-left align-top"
                  >
                    <LocalizedLink
                      to={`/tags/${encodeURIComponent(sti.slug)}`}
                      className="text-13 font-bold text-foreground no-underline hover:underline"
                    >
                      {sti.name}
                    </LocalizedLink>
                  </th>
                );
                const vaccineCell = (
                  <td rowSpan={Math.max(rows.length, 1)} className="py-2 pl-4 align-top text-13">
                    {sti.vaccine_note ?? t('stiGuide.noVaccine', 'None')}
                  </td>
                );

                // An infection with no window row used to vanish from this plate
                // ENTIRELY — `rows.map` on an empty array emits nothing, and both
                // the name and the vaccine note were gated on `i === 0`. Nothing
                // requires a row in `sti_testing_windows`, so deleting one would
                // silently delete an infection from "When to test" and a reader
                // would conclude it cannot be tested. Same class as the `!cell`
                // branch in plate 01, which states absence out loud.
                if (rows.length === 0) {
                  return (
                    <tbody key={sti.id}>
                      <tr>
                        {nameCell}
                        <td
                          className="py-2 pl-4 align-top text-13 text-muted-foreground"
                          colSpan={2}
                        >
                          {t('stiGuide.noWindow', 'No testing window recorded.')}
                        </td>
                        {vaccineCell}
                      </tr>
                    </tbody>
                  );
                }

                return (
                  <tbody key={sti.id}>
                    {rows.map((row, i) => (
                      <tr key={`${sti.id}-${row.test_kind}-${row.sample}-${i}`}>
                        {i === 0 && nameCell}
                        <td className="py-2 pl-4 align-top">
                          <TestingWindow row={row} />
                          {row.note && (
                            <p className="mt-2 text-2xs leading-relaxed text-muted-foreground">
                              <SourcedText text={row.note} />
                            </p>
                          )}
                        </td>
                        <td className="py-2 pl-4 align-top text-13">{row.sample}</td>
                        {i === 0 && vaccineCell}
                      </tr>
                    ))}
                  </tbody>
                );
              })}
            </table>
          </div>

          {/* Narrow: blocks, not a 640px drag. The file header calls horizontal
            scroll unacceptable for this page and the first draft then shipped
            it one plate later — measured at 375px, this table needed 640px in a
            343px scroller and pushed "Sample" and "Vaccine?" off-screen. */}
          <ul className="m-0 list-none space-y-4 p-0 lg:hidden">
            {(protection?.stis ?? []).map((sti) => {
              const rows = testingByTag.get(sti.id) ?? [];
              return (
                <li key={sti.id} className="rounded-container bg-card p-6 shadow-soft">
                  <h3>
                    <LocalizedLink
                      to={`/tags/${encodeURIComponent(sti.slug)}`}
                      className="font-display text-headline text-foreground no-underline hover:underline"
                    >
                      {sti.name}
                    </LocalizedLink>
                  </h3>
                  {rows.length === 0 ? (
                    <p className="mt-2 text-13 text-muted-foreground">
                      {t('stiGuide.noWindow', 'No testing window recorded.')}
                    </p>
                  ) : (
                    rows.map((row, i) => (
                      <div
                        key={`${sti.id}-${row.test_kind}-${row.sample}-${i}`}
                        className="mt-4 rounded-element bg-muted p-4"
                      >
                        <TestingWindow row={row} axis />
                        <p className="mt-4 flex items-center gap-1.5 text-13 text-muted-foreground">
                          <FlaskConical size={14} aria-hidden className="shrink-0" />
                          {t('stiGuide.sampleIs', 'Sample: {{sample}}', { sample: row.sample })}
                        </p>
                        {row.note && (
                          <p className="mt-1.5 text-2xs leading-relaxed text-muted-foreground">
                            <SourcedText text={row.note} />
                          </p>
                        )}
                      </div>
                    ))
                  )}
                  <p className="mt-4 flex items-start gap-2 text-13 leading-relaxed text-muted-foreground">
                    <Syringe size={14} aria-hidden className="mt-1 shrink-0" />
                    <span>
                      <span className="font-bold text-foreground">
                        {t('stiGuide.vaccineLabel', 'Vaccine:')}
                      </span>{' '}
                      {sti.vaccine_note ?? t('stiGuide.noVaccineLong', 'None.')}
                    </span>
                  </p>
                </li>
              );
            })}
          </ul>

          <p className="mt-8 text-13 text-muted-foreground">
            {t('stiGuide.axisNote', 'Scale runs 0 to {{n}} weeks after the risk.', {
              n: SCALE_WEEKS,
            })}
          </p>
        </Plate>

        {/* ── 04 · Where to go ─────────────────────────────────────────────── */}
        <TestingSitesBand countryCode={geo.country} limit={8} plate="04" />

        <p className="mt-12 rounded-container bg-surface-container p-4 text-13 leading-relaxed text-muted-foreground">
          {t('stiGuide.credit', 'Based on')}{' '}
          <a
            href={matrix?.source_url ?? 'https://depistage.be/'}
            target="_blank"
            rel="noopener noreferrer"
          >
            Depistage.be
          </a>{' '}
          {t('stiGuide.creditVia', 'as presented by Kink Responsibly, Darklands.')}
          {extraSources.length > 0 && (
            <>
              {' '}
              {t('stiGuide.creditAlso', 'Additional routes from')}{' '}
              {extraSources.map((src, i) => (
                <span key={src.name}>
                  {i > 0 && ', '}
                  <a href={src.url} target="_blank" rel="noopener noreferrer">
                    {src.name}
                  </a>
                </span>
              ))}
              .
            </>
          )}
        </p>
        <div data-inline-contribution className="mt-8 md:hidden">
          <FeedbackButton inline />
        </div>
        <StiCellPanel
          open={openCell}
          methods={openCell ? (methodsBySti.get(openCell.sti.id) ?? []) : []}
          testing={openCell ? (testingByTag.get(openCell.sti.id) ?? []) : []}
          onClose={() => setOpenCell(null)}
        />
      </PageContainer>
    </>
  );
}
