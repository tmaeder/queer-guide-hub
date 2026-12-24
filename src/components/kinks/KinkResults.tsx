import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeftRight,
  Ban,
  ChevronDown,
  Lock,
  MessageCircle,
  Sparkles,
  Star,
} from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useKinkTaxonomy } from '@/hooks/useKinkTaxonomy';
import { useMyKinkRatings } from '@/hooks/useKinkRatings';
import { useKinkVisibleList } from '@/hooks/useKinkVisibleList';
import { KinkRadar } from '@/components/kinks/KinkRadar';
import { KinkTerm } from '@/components/kinks/KinkTerm';
import { ARCHETYPE_META, CATEGORY_TAGS } from '@/components/kinks/kinkArchetypeMeta';
import { KINK_CATEGORY_ICONS } from '@/components/kinks/kinkCategoryIcons';
import { RATING_META, SIDE_LABEL } from '@/components/kinks/kinkRatingMeta';
import { kinkLabel, type KinkItem } from '@/lib/kinks/types';
import {
  ARCHETYPES,
  COMPLEMENTARY_ROLES,
  archetypeScores,
  categoryScores,
  isPositive,
  peerMatch,
  roleLeans,
  type Lean,
  type ScoredRow,
} from '@/lib/kinks/results';

const RATING_LABEL = Object.fromEntries(RATING_META.map((m) => [m.value, m.label]));
const ME_POLY = 'fill-foreground/15 stroke-foreground';
const THEM_POLY = 'fill-track-pink/30 stroke-track-ring';
/** Own view: one shape, so it can carry the accent. */
const SOLO_POLY = 'fill-track-pink/25 stroke-track-ring';
const TOP_ROLES = 8;
/** Below this many answered items the results are labelled early. */
const EARLY_RESULTS = 30;
const TOP_GRID = ['', 'max-w-xs', 'grid-cols-2', 'grid-cols-3'];
type TallyKey = 'favorite' | 'like' | 'curious' | 'limits';
const tallyOf = (rating: ScoredRow['rating']): TallyKey =>
  rating === 'favorite'
    ? 'favorite'
    : rating === 'like'
      ? 'like'
      : rating === 'curious' || rating === 'maybe'
        ? 'curious'
        : 'limits';
const SECTION_TITLE = 'text-2xs uppercase tracking-wide text-muted-foreground';

function Disc({ roleKey, size = 'md' }: { roleKey: string; size?: 'md' | 'lg' }) {
  const meta = ARCHETYPE_META[roleKey];
  if (!meta) return null;
  const Icon = meta.icon;
  const box = size === 'lg' ? 'h-12 w-12' : 'h-8 w-8';
  const glyph = size === 'lg' ? 'h-6 w-6' : 'h-4 w-4';
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-full border border-track-ring text-track-ring ${meta.disc} ${box}`}
      aria-hidden="true"
    >
      <Icon className={glyph} aria-hidden />
    </span>
  );
}

/** `fill` overrides the tone colour (a role's family track); track fills carry the ring. */
function Bar({ pct, tone, fill }: { pct: number; tone: 'me' | 'them'; fill?: string }) {
  const color = fill
    ? `border border-track-ring ${fill}`
    : tone === 'them'
      ? 'border border-track-ring bg-track-pink'
      : 'bg-foreground';
  return (
    <span className="block h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
      <span
        className={`block h-full rounded-full ${pct > 0 ? color : ''}`}
        style={{ width: `${pct}%` }}
      />
    </span>
  );
}

function Meter({
  lean,
  peer,
  meLabel,
  themLabel,
}: {
  lean: Lean;
  peer?: Lean;
  meLabel: string;
  themLabel: string;
}) {
  const a = SIDE_LABEL[lean.a];
  const b = SIDE_LABEL[lean.b];
  const marker = (pct: number, label: string, cls: string) => (
    <span
      className={`absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-track-ring ${cls}`}
      style={{ left: `${100 - pct}%` }}
      title={`${label}: ${a} ${pct}% · ${b} ${100 - pct}%`}
    />
  );
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between text-13">
        <span>
          <span className="font-bold">{a}</span>{' '}
          <span className="text-muted-foreground">{lean.pctA}%</span>
        </span>
        <span>
          <span className="text-muted-foreground">{100 - lean.pctA}%</span>{' '}
          <span className="font-bold">{b}</span>
        </span>
      </div>
      {/* a on the left, b on the right: the marker sits nearer the stronger side. */}
      <div className="relative h-2 rounded-full bg-muted">
        {marker(lean.pctA, peer ? themLabel : meLabel, peer ? 'bg-track-pink' : 'bg-foreground')}
        {peer && marker(peer.pctA, meLabel, 'bg-foreground')}
      </div>
      {peer && (
        <p className="text-xs2 text-muted-foreground">
          {meLabel}: {a} {peer.pctA}% · {b} {100 - peer.pctA}%
        </p>
      )}
    </div>
  );
}

/**
 * "Test results" for the interests & boundaries checklist: top roles, a role
 * radar, role leans and a ranked category list that expands to items. Every
 * role, category and item is a glossary link with its definition on hover.
 *
 * Own mode (no `ownerId`): the viewer's full ratings, including private counts
 * of no's and limits — shown only to themselves.
 * Peer mode: only what `ownerId` already shows the viewer (positives, their tier
 * ladder applied server-side), overlaid on the viewer's own list. Nothing of the
 * viewer's is sent anywhere; the match is computed in the browser.
 */
export function KinkResults({
  ownerId,
  otherName,
}: {
  ownerId?: string;
  otherName?: string | null;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.split('-')[0] ?? 'en';
  const peerMode = !!ownerId;
  const { data: taxonomy } = useKinkTaxonomy();
  const { data: ratings } = useMyKinkRatings();
  const { data: visible } = useKinkVisibleList(ownerId);
  const [openCat, setOpenCat] = useState<string | null>(null);
  const [hoverRole, setHoverRole] = useState<string | null>(null);
  const [openTally, setOpenTally] = useState<TallyKey | null>(null);
  const [allRoles, setAllRoles] = useState(false);

  const model = useMemo(() => {
    if (!taxonomy) return null;
    const catById = new Map(taxonomy.categories.map((c) => [c.id, c]));
    const itemById = new Map(taxonomy.items.map((i) => [i.id, i]));
    const itemBySlug = new Map<string, KinkItem>(taxonomy.items.map((i) => [i.slug, i]));

    const mine: ScoredRow[] = [];
    for (const r of ratings?.values() ?? []) {
      const it = itemById.get(r.item_id);
      const cat = it && catById.get(it.category_id);
      if (!it || !cat) continue;
      mine.push({
        category_slug: cat.slug,
        item_slug: it.slug,
        side: r.side,
        rating: r.rating,
        needs_discussion: r.needs_discussion,
      });
    }
    const theirs: ScoredRow[] = (visible ?? []).map((r) => ({ ...r }));
    const subject = peerMode ? theirs : mine;
    const { categories, itemsByCategory } = taxonomy;

    return {
      itemBySlug,
      mine,
      subject,
      scores: categoryScores(subject, categories, itemsByCategory),
      myScores: categoryScores(mine, categories, itemsByCategory),
      roles: archetypeScores(subject, categories, itemsByCategory),
      myRoles: archetypeScores(mine, categories, itemsByCategory),
      leans: roleLeans(subject.filter((r) => isPositive(r.rating))),
      myLeans: roleLeans(mine.filter((r) => isPositive(r.rating))),
      match: peerMode ? peerMatch(mine, theirs) : null,
    };
  }, [taxonomy, ratings, visible, peerMode]);

  if (!model || !taxonomy) return null;
  const { itemBySlug, mine, subject, scores, myScores, roles, myRoles, leans, myLeans, match } =
    model;
  if (!subject.some((r) => isPositive(r.rating))) return null;

  const name = otherName || t('profile.dating.thisMember', { defaultValue: 'this member' });
  const meLabel = t('kinks.results.you', { defaultValue: 'You' });
  const roleLabel = (key: string) =>
    t(`kinks.archetypes.${key}`, {
      defaultValue: ARCHETYPES.find((a) => a.key === key)?.label ?? key,
    });
  const roleBlurb = (key: string) =>
    t(`kinks.archetypes.${key}Blurb`, { defaultValue: ARCHETYPE_META[key]?.blurb ?? '' });
  const roleTerm = (roleKey: string, className?: string) => (
    <KinkTerm
      tagSlug={ARCHETYPE_META[roleKey]?.tag}
      description={roleBlurb(roleKey)}
      className={className}
    >
      {roleLabel(roleKey)}
    </KinkTerm>
  );
  const itemTerm = (slug: string) => {
    const it = itemBySlug.get(slug);
    return (
      <KinkTerm
        tagSlug={it?.glossary_tag_slug}
        description={it ? (it.description_i18n?.[lang] ?? it.description) : null}
      >
        {it ? kinkLabel(it, lang) : slug}
      </KinkTerm>
    );
  };

  const rankedRoles = ARCHETYPES.map((a) => a.key).sort(
    (x, y) => (roles.get(y) ?? 0) - (roles.get(x) ?? 0),
  );
  const topThree = rankedRoles.filter((k) => (roles.get(k) ?? 0) > 0).slice(0, 3);
  const nonZeroRoles = rankedRoles.filter((k) => (roles.get(k) ?? 0) > 0);
  const defaultRoles = nonZeroRoles.slice(0, TOP_ROLES);
  const visibleRoles = allRoles ? rankedRoles : defaultRoles;
  const answered = new Set(mine.map((r) => r.item_slug)).size;
  const totalItems = taxonomy.items.length;
  const early = !peerMode && answered < EARLY_RESULTS;

  // Radar axes follow the archetype order so neighbours stay related.
  const axes = ARCHETYPES.map((a) => ({
    key: a.key,
    label: roleLabel(a.key),
    icon: ARCHETYPE_META[a.key]?.icon,
    disc: ARCHETYPE_META[a.key]?.disc,
    description: roleBlurb(a.key),
    href: ARCHETYPE_META[a.key] ? `/tags/${ARCHETYPE_META[a.key].tag}` : undefined,
  }));
  const series: {
    name: string;
    values: number[];
    className: string;
    dotClassName: string;
    dashed?: boolean;
    dotsByAxis?: boolean;
  }[] = peerMode
    ? [
        {
          name,
          values: axes.map((a) => roles.get(a.key) ?? 0),
          className: THEM_POLY,
          dotClassName: 'fill-track-pink',
        },
        {
          name: meLabel,
          values: axes.map((a) => myRoles.get(a.key) ?? 0),
          className: ME_POLY,
          dotClassName: 'fill-foreground',
          dashed: true,
        },
      ]
    : [
        {
          name: meLabel,
          values: axes.map((a) => roles.get(a.key) ?? 0),
          className: SOLO_POLY,
          dotClassName: 'fill-foreground',
          dotsByAxis: true,
        },
      ];

  // Where one of you leans into what the other leans into.
  const fits = peerMode
    ? COMPLEMENTARY_ROLES.flatMap(([a, b]) => [
        [a, b],
        [b, a],
      ])
        .map(([mineKey, theirKey]) => ({
          mineKey,
          theirKey,
          fit: Math.min(myRoles.get(mineKey) ?? 0, roles.get(theirKey) ?? 0),
        }))
        .filter((f) => f.fit >= 20)
        .sort((x, y) => y.fit - x.fit)
    : [];

  const shownCats = new Set(subject.map((r) => r.category_slug));
  const cats = taxonomy.categories.filter((c) => !peerMode || shownCats.has(c.slug));
  const scoreOf = (list: typeof scores, slug: string) =>
    list.find((s) => s.slug === slug)?.score ?? 0;
  const rankedCats = [...cats].sort((x, y) => scoreOf(scores, y.slug) - scoreOf(scores, x.slug));

  const counts = { favorite: 0, like: 0, curious: 0, limits: 0 };
  for (const r of mine) {
    if (r.rating === 'favorite') counts.favorite++;
    else if (r.rating === 'like') counts.like++;
    else if (r.rating === 'curious' || r.rating === 'maybe') counts.curious++;
    else counts.limits++;
  }

  const itemsIn = (slug: string, rows: ScoredRow[]) => rows.filter((r) => r.category_slug === slug);
  const sharedKeys = new Set((match?.shared ?? []).map((r) => `${r.item_slug}:${r.side}`));

  return (
    <div className="flex flex-col gap-8" data-testid="kink-results">
      {peerMode && match && match.percent !== null && (
        <div className="flex items-center gap-4 rounded-container bg-surface-container p-4">
          <div className="relative grid h-20 w-20 shrink-0 place-items-center" aria-hidden="true">
            <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90">
              <circle cx="18" cy="18" r="15.9" className="fill-none stroke-muted" strokeWidth="4" />
              <circle
                cx="18"
                cy="18"
                r="15.9"
                className="fill-none stroke-track-pink"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={`${match.percent} 100`}
                pathLength={100}
              />
            </svg>
            <span className="text-title font-bold">{match.percent}%</span>
          </div>
          <div className="flex flex-col gap-1">
            <p className={SECTION_TITLE}>
              {t('kinks.results.chemistry', { defaultValue: 'Chemistry' })}
            </p>
            <p className="text-sm font-bold">
              {t('kinks.results.matchTitle', {
                defaultValue: '{{percent}}% in common with {{name}}',
                percent: match.percent,
                name,
              })}
            </p>
            <p className="text-13 text-muted-foreground">
              {t('kinks.results.matchHint', {
                defaultValue:
                  'Counted only on what {{name}} shows you, with giving and receiving matched. Your own list is never sent to them. For the full two-way picture, ask to compare.',
                name,
              })}
            </p>
          </div>
        </div>
      )}

      {!peerMode && (
        <div className="flex flex-col gap-2 rounded-container bg-surface-container p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">
              <span className="font-bold">
                {t('kinks.results.answeredTotal', {
                  defaultValue: '{{answered}} of {{total}} answered',
                  answered,
                  total: totalItems,
                })}
              </span>
              {early && (
                <span className="text-muted-foreground">
                  {' · '}
                  {t('kinks.results.early', {
                    defaultValue: 'Early results. They sharpen as you answer more.',
                  })}
                </span>
              )}
            </p>
            <Button asChild variant={early ? 'default' : 'outline'} size="sm" className="gap-1.5">
              <LocalizedLink to="/tools/checklist">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                {answered < totalItems
                  ? t('kinks.results.continue', { defaultValue: 'Continue the checklist' })
                  : t('kinks.results.edit', { defaultValue: 'Edit answers' })}
              </LocalizedLink>
            </Button>
          </div>
          <Bar pct={totalItems ? Math.round((answered / totalItems) * 100) : 0} tone="me" />
        </div>
      )}

      {topThree.length > 0 && (
        <section className="flex flex-col gap-4">
          <h4 className={SECTION_TITLE}>
            {peerMode
              ? t('kinks.results.theirTop', { defaultValue: '{{name}}’s strongest roles', name })
              : t('kinks.results.yourTop', { defaultValue: 'Your strongest roles' })}
          </h4>
          <ol className={`grid gap-2 ${TOP_GRID[topThree.length]}`}>
            {topThree.map((key, i) => (
              <li
                key={key}
                onMouseEnter={() => setHoverRole(key)}
                onMouseLeave={() => setHoverRole(null)}
                className="flex min-w-0 flex-col gap-1 rounded-container bg-surface-container p-2 sm:gap-2 sm:p-4"
              >
                <span className="flex items-center justify-between gap-2">
                  <Disc roleKey={key} size="lg" />
                  <span className="hidden text-2xs font-bold uppercase tracking-wide text-muted-foreground sm:inline">
                    #{i + 1}
                  </span>
                </span>
                {roleTerm(key, 'self-start truncate text-sm font-bold sm:text-title')}
                <span className="text-title font-bold sm:text-headline">{roles.get(key)}%</span>
                <span className="hidden text-13 text-muted-foreground sm:block">
                  {roleBlurb(key)}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <div className="flex flex-col items-center gap-2">
        <KinkRadar axes={axes} series={series} selected={hoverRole} onSelect={setHoverRole} />
        <ul className="mt-6 flex flex-wrap justify-center gap-4 text-13 sm:mt-0">
          {series.map((s) => (
            <li key={s.name} className="flex items-center gap-1.5">
              <svg width="20" height="10" aria-hidden="true">
                <rect
                  x="1"
                  y="1"
                  width="18"
                  height="8"
                  className={s.className}
                  strokeWidth={2}
                  strokeDasharray={s.dashed ? '4 2' : undefined}
                />
              </svg>
              {s.name}
            </li>
          ))}
        </ul>
      </div>

      <section className="flex flex-col gap-2">
        <h4 className={SECTION_TITLE}>{t('kinks.results.allRoles', { defaultValue: 'Roles' })}</h4>
        <ol className="flex flex-col gap-1">
          {visibleRoles.map((key) => {
            const score = roles.get(key) ?? 0;
            const mineScore = myRoles.get(key) ?? 0;
            return (
              <li
                key={key}
                onMouseEnter={() => setHoverRole(key)}
                onMouseLeave={() => setHoverRole(null)}
                className={`flex items-center gap-4 rounded-element px-2 py-2 ${hoverRole === key ? 'bg-muted' : ''}`}
              >
                <Disc roleKey={key} />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex items-baseline justify-between gap-2 text-sm">
                    {roleTerm(key, 'truncate font-bold')}
                    <span className="shrink-0 text-13 tabular-nums text-muted-foreground">
                      {peerMode ? `${score}% · ${meLabel} ${mineScore}%` : `${score}%`}
                    </span>
                  </span>
                  <Bar
                    pct={score}
                    tone={peerMode ? 'them' : 'me'}
                    fill={peerMode ? undefined : ARCHETYPE_META[key]?.disc}
                  />
                  {peerMode && <Bar pct={mineScore} tone="me" />}
                </span>
              </li>
            );
          })}
        </ol>
        {visibleRoles.length === 0 && (
          <p className="text-13 text-muted-foreground">
            {t('kinks.results.noRoles', { defaultValue: 'No roles yet. Rate a few more items.' })}
          </p>
        )}
        {rankedRoles.length > defaultRoles.length && (
          <Button
            variant="ghost"
            size="sm"
            className="self-start rounded-element"
            onClick={() => setAllRoles((v) => !v)}
          >
            {allRoles
              ? t('kinks.results.fewerRoles', { defaultValue: 'Show fewer' })
              : t('kinks.results.moreRoles', {
                  defaultValue: 'Show all {{count}} roles',
                  count: rankedRoles.length,
                })}
          </Button>
        )}
      </section>

      {fits.length > 0 && (
        <section className="flex flex-col gap-2">
          <h4 className={SECTION_TITLE}>
            {t('kinks.results.roleFit', { defaultValue: 'Where you click' })}
          </h4>
          <ul className="flex flex-col gap-2">
            {fits.slice(0, 5).map((f) => (
              <li
                key={`${f.mineKey}-${f.theirKey}`}
                className="flex items-center gap-2 rounded-element bg-surface-container p-2"
              >
                <Disc roleKey={f.mineKey} />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="font-bold">{meLabel}</span> {roleTerm(f.mineKey)}
                </span>
                <ArrowLeftRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 text-right text-sm">
                  <span className="font-bold">{name}</span> {roleTerm(f.theirKey)}
                </span>
                <Disc roleKey={f.theirKey} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {(peerMode ? leans : myLeans).length > 0 && (
        <section className="flex flex-col gap-4">
          <h4 className={SECTION_TITLE}>
            {t('kinks.results.roles', { defaultValue: 'Role lean' })}
          </h4>
          {(peerMode ? leans : myLeans).map((l) => (
            <Meter
              key={l.a}
              lean={l}
              peer={peerMode ? myLeans.find((m) => m.a === l.a) : undefined}
              meLabel={meLabel}
              themLabel={name}
            />
          ))}
        </section>
      )}

      {!peerMode && (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                ['favorite', t('kinks.results.favorites', { defaultValue: 'Favorites' })],
                ['like', t('kinks.results.likes', { defaultValue: 'Likes' })],
                ['curious', t('kinks.results.curious', { defaultValue: 'Curious or maybe' })],
                ['limits', t('kinks.results.limits', { defaultValue: "No's and limits" })],
              ] as const
            ).map(([key, label]) => {
              const open = openTally === key;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={counts[key] === 0}
                  onClick={() => setOpenTally(open ? null : key)}
                  aria-expanded={open}
                  aria-controls="kink-results-tally"
                  className={`flex flex-col items-start rounded-element p-4 text-left transition-colors disabled:cursor-default ${
                    open ? 'bg-foreground text-background' : 'bg-surface-container hover:bg-muted'
                  }`}
                >
                  <span
                    className={`flex w-full items-center gap-1 text-2xs uppercase tracking-wide ${open ? 'text-background/80' : 'text-muted-foreground'}`}
                  >
                    {key === 'limits' && <Lock className="h-3 w-3" aria-hidden="true" />}
                    {label}
                    <ChevronDown
                      className={`ml-auto h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                  </span>
                  <span className="text-headline font-display">{counts[key]}</span>
                </button>
              );
            })}
          </div>
          {openTally && (
            <div
              id="kink-results-tally"
              className="flex flex-col gap-4 rounded-container bg-surface-container p-4"
            >
              {cats
                .map((c) => ({
                  c,
                  rows: itemsIn(c.slug, mine).filter((r) => tallyOf(r.rating) === openTally),
                }))
                .filter((g) => g.rows.length > 0)
                .map(({ c, rows }) => (
                  <section key={c.slug} className="flex flex-col gap-1.5">
                    <h5 className={SECTION_TITLE}>{kinkLabel(c, lang)}</h5>
                    <ul className="flex flex-wrap gap-1.5">
                      {rows.map((r) => (
                        <li key={`${r.item_slug}:${r.side}`}>
                          <Badge
                            variant={openTally === 'limits' ? 'outline' : 'secondary'}
                            className="gap-1 rounded-badge"
                          >
                            {r.rating === 'hard_limit' && (
                              <Ban className="h-3 w-3" aria-hidden="true" />
                            )}
                            {itemTerm(r.item_slug)}
                            {r.side !== 'general' && (
                              <span className="opacity-70">
                                · {SIDE_LABEL[r.side].toLowerCase()}
                              </span>
                            )}
                            {(openTally === 'curious' || openTally === 'limits') && (
                              <span className="opacity-70">
                                · {RATING_LABEL[r.rating]?.toLowerCase()}
                              </span>
                            )}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
            </div>
          )}
          {counts.limits > 0 && (
            <p className="text-xs2 text-muted-foreground">
              {t('kinks.results.limitsPrivate', {
                defaultValue:
                  'Only you see this count. No one else is ever shown your no’s or limits.',
              })}
            </p>
          )}
        </div>
      )}

      <section className="flex flex-col gap-1">
        <h4 className={`mb-2 ${SECTION_TITLE}`}>
          {t('kinks.results.byCategory', { defaultValue: 'By category' })}
        </h4>
        <ol className="flex flex-col gap-1">
          {rankedCats.map((c) => {
            const label = kinkLabel(c, lang);
            const score = scoreOf(scores, c.slug);
            const mineScore = scoreOf(myScores, c.slug);
            const open = openCat === c.slug;
            const shared = match?.byCategory.get(c.slug) ?? 0;
            const total = taxonomy.itemsByCategory.get(c.id)?.length ?? 0;
            const answered = new Set(itemsIn(c.slug, mine).map((r) => r.item_slug)).size;
            const rows = itemsIn(c.slug, subject).filter((r) => peerMode || isPositive(r.rating));
            const myHidden = peerMode
              ? []
              : itemsIn(c.slug, mine).filter((r) => !isPositive(r.rating));
            const CatIcon = KINK_CATEGORY_ICONS[c.slug];
            const panelId = `kink-results-cat-${c.slug}`;
            return (
              <li key={c.slug}>
                <div className="flex items-center gap-4 rounded-element px-2 py-2">
                  <span
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-muted"
                    aria-hidden="true"
                  >
                    {CatIcon && <CatIcon className="h-4 w-4" aria-hidden />}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex items-baseline justify-between gap-2 text-sm">
                      <KinkTerm
                        tagSlug={CATEGORY_TAGS[c.slug]}
                        description={c.description_i18n?.[lang] ?? c.description}
                        className="truncate font-bold"
                      >
                        {label}
                      </KinkTerm>
                      <span className="shrink-0 text-13 tabular-nums">{score}%</span>
                    </span>
                    <span className="text-xs2 text-muted-foreground">
                      {peerMode
                        ? shared > 0
                          ? t('kinks.results.sharedCount', {
                              defaultValue: '{{count}} shared with you',
                              count: shared,
                            })
                          : t('kinks.results.noneShared', { defaultValue: 'Nothing shared yet' })
                        : t('kinks.results.answered', {
                            defaultValue: '{{answered}} of {{total}} answered',
                            answered,
                            total,
                          })}
                    </span>
                    <Bar pct={score} tone={peerMode ? 'them' : 'me'} />
                    {peerMode && <Bar pct={mineScore} tone="me" />}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="shrink-0 rounded-element"
                    onClick={() => setOpenCat(open ? null : c.slug)}
                    aria-expanded={open}
                    aria-controls={panelId}
                    aria-label={t('kinks.results.toggleItems', {
                      defaultValue: 'Items in {{category}}',
                      category: label,
                    })}
                  >
                    <ChevronDown
                      className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                  </Button>
                </div>
                {open && (
                  <div id={panelId} className="flex flex-col gap-2 px-2 pb-4 pl-16 pt-1">
                    {rows.length === 0 && myHidden.length === 0 && (
                      <p className="text-13 text-muted-foreground">
                        {t('kinks.results.nothingHere', {
                          defaultValue: 'Nothing rated here yet.',
                        })}
                      </p>
                    )}
                    <ul className="flex flex-wrap gap-1.5">
                      {rows.map((r) => {
                        const isShared = sharedKeys.has(`${r.item_slug}:${r.side}`);
                        return (
                          <li key={`${r.item_slug}:${r.side}`}>
                            <Badge
                              variant={
                                isShared || r.rating === 'favorite' ? 'default' : 'secondary'
                              }
                              className="gap-1 rounded-badge"
                            >
                              {r.rating === 'favorite' && (
                                <Star className="h-3 w-3" aria-hidden="true" />
                              )}
                              {itemTerm(r.item_slug)}
                              {r.side !== 'general' && (
                                <span className="opacity-70">
                                  · {SIDE_LABEL[r.side].toLowerCase()}
                                </span>
                              )}
                              <span className="opacity-70">
                                · {RATING_LABEL[r.rating]?.toLowerCase()}
                              </span>
                              {r.needs_discussion && (
                                <MessageCircle
                                  className="h-3 w-3"
                                  aria-label={t('kinks.results.discussFirst', {
                                    defaultValue: 'Talk about it first',
                                  })}
                                />
                              )}
                              {isShared && (
                                <span className="font-bold">
                                  · {t('kinks.results.shared', { defaultValue: 'shared' })}
                                </span>
                              )}
                            </Badge>
                          </li>
                        );
                      })}
                      {myHidden.map((r) => (
                        <li key={`${r.item_slug}:${r.side}`}>
                          <Badge
                            variant="outline"
                            className="gap-1 rounded-badge text-muted-foreground"
                          >
                            <Ban className="h-3 w-3" aria-hidden="true" />
                            {itemTerm(r.item_slug)}
                            {r.side !== 'general' && (
                              <span>· {SIDE_LABEL[r.side].toLowerCase()}</span>
                            )}
                            <span>· {RATING_LABEL[r.rating]?.toLowerCase()}</span>
                          </Badge>
                        </li>
                      ))}
                    </ul>
                    {peerMode && mineScore === 0 && score > 0 && (
                      <p className="text-13 text-muted-foreground">
                        {t('kinks.results.notRatedByYou', {
                          defaultValue: 'You have not rated anything positive here.',
                        })}
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
