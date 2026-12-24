import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Ban, ChevronDown, Lock, MessageCircle, Star } from '@/components/icons';
import { Badge } from '@/components/ui/badge';
import { useKinkTaxonomy } from '@/hooks/useKinkTaxonomy';
import { useMyKinkRatings } from '@/hooks/useKinkRatings';
import { useKinkVisibleList } from '@/hooks/useKinkVisibleList';
import { KinkRadar } from '@/components/kinks/KinkRadar';
import { RATING_META, SIDE_LABEL } from '@/components/kinks/kinkRatingMeta';
import { kinkLabel } from '@/lib/kinks/types';
import {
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
      {/* The bar runs a -> b left to right, so the marker sits nearer the stronger side. */}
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
 * "Test results" for the interests & boundaries checklist: a category radar,
 * role leans, and a ranked category list that expands to items.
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
  const [selected, setSelected] = useState<string | null>(null);

  const model = useMemo(() => {
    if (!taxonomy) return null;
    const catById = new Map(taxonomy.categories.map((c) => [c.id, c]));
    const itemById = new Map(taxonomy.items.map((i) => [i.id, i]));
    const labels = new Map<string, string>();
    for (const c of taxonomy.categories) labels.set(`c:${c.slug}`, kinkLabel(c, lang));
    for (const it of taxonomy.items) labels.set(`i:${it.slug}`, kinkLabel(it, lang));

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

    const scores = categoryScores(subject, taxonomy.categories, taxonomy.itemsByCategory);
    const myScores = categoryScores(mine, taxonomy.categories, taxonomy.itemsByCategory);
    return {
      labels,
      mine,
      subject,
      scores,
      myScores,
      leans: roleLeans(subject.filter((r) => isPositive(r.rating))),
      myLeans: roleLeans(mine.filter((r) => isPositive(r.rating))),
      match: peerMode ? peerMatch(mine, theirs) : null,
    };
  }, [taxonomy, ratings, visible, lang, peerMode]);

  if (!model || !taxonomy) return null;
  const { labels, mine, subject, scores, myScores, leans, myLeans, match } = model;
  if (!subject.some((r) => isPositive(r.rating))) return null;

  const name = otherName || t('profile.dating.thisMember', { defaultValue: 'this member' });
  const meLabel = t('kinks.results.you', { defaultValue: 'You' });
  const themLabel = name;
  // In peer mode, show only categories they share with me.
  const shownCats = new Set(subject.map((r) => r.category_slug));
  const axes = taxonomy.categories
    .filter((c) => !peerMode || shownCats.has(c.slug))
    .map((c) => ({ slug: c.slug, label: labels.get(`c:${c.slug}`) ?? c.slug }));
  const scoreOf = (list: typeof scores, slug: string) =>
    list.find((s) => s.slug === slug)?.score ?? 0;
  const ranked = [...axes].sort((x, y) => scoreOf(scores, y.slug) - scoreOf(scores, x.slug));

  const counts = { favorite: 0, like: 0, curious: 0, limits: 0 };
  for (const r of mine) {
    if (r.rating === 'favorite') counts.favorite++;
    else if (r.rating === 'like') counts.like++;
    else if (r.rating === 'curious' || r.rating === 'maybe') counts.curious++;
    else counts.limits++;
  }

  const series = peerMode
    ? [
        { name: themLabel, values: axes.map((a) => scoreOf(scores, a.slug)), className: THEM_POLY },
        {
          name: meLabel,
          values: axes.map((a) => scoreOf(myScores, a.slug)),
          className: ME_POLY,
          dashed: true,
        },
      ]
    : [{ name: meLabel, values: axes.map((a) => scoreOf(scores, a.slug)), className: ME_POLY }];

  const itemsIn = (slug: string, rows: ScoredRow[]) => rows.filter((r) => r.category_slug === slug);
  const sharedKeys = new Set((match?.shared ?? []).map((r) => `${r.item_slug}:${r.side}`));

  return (
    <div className="flex flex-col gap-6" data-testid="kink-results">
      {peerMode && match && match.percent !== null && (
        <div className="flex items-center gap-4 rounded-container bg-surface-container p-4">
          <div className="relative grid h-20 w-20 shrink-0 place-items-center" aria-hidden="true">
            <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90">
              <circle cx="18" cy="18" r="15.9" className="fill-none stroke-muted" strokeWidth="4" />
              <circle
                cx="18"
                cy="18"
                r="15.9"
                className="fill-none stroke-foreground"
                strokeWidth="4"
                strokeDasharray={`${match.percent} 100`}
                pathLength={100}
              />
            </svg>
            <span className="text-title font-bold">{match.percent}%</span>
          </div>
          <div className="flex flex-col gap-1">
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
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(
            [
              ['favorite', t('kinks.results.favorites', { defaultValue: 'Favorites' })],
              ['like', t('kinks.results.likes', { defaultValue: 'Likes' })],
              ['curious', t('kinks.results.curious', { defaultValue: 'Curious or maybe' })],
              ['limits', t('kinks.results.limits', { defaultValue: "No's and limits" })],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="rounded-element bg-surface-container p-4">
              <dt className="flex items-center gap-1 text-2xs uppercase tracking-wide text-muted-foreground">
                {key === 'limits' && <Lock className="h-3 w-3" aria-hidden="true" />}
                {label}
              </dt>
              <dd className="text-headline font-display">{counts[key]}</dd>
            </div>
          ))}
        </dl>
      )}
      {!peerMode && counts.limits > 0 && (
        <p className="-mt-4 text-xs2 text-muted-foreground">
          {t('kinks.results.limitsPrivate', {
            defaultValue: 'Only you see this count. No one else is ever shown your no’s or limits.',
          })}
        </p>
      )}

      <div className="flex flex-col items-center gap-2">
        <KinkRadar
          axes={axes}
          series={series}
          selected={selected}
          onSelect={(s) => setSelected((cur) => (cur === s ? null : s))}
        />
        <ul className="flex flex-wrap justify-center gap-4 text-13">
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

      {(peerMode ? leans : myLeans).length > 0 && (
        <section className="flex flex-col gap-4">
          <h4 className="text-2xs uppercase tracking-wide text-muted-foreground">
            {t('kinks.results.roles', { defaultValue: 'Role lean' })}
          </h4>
          {(peerMode ? leans : myLeans).map((l) => (
            <Meter
              key={l.a}
              lean={l}
              peer={peerMode ? myLeans.find((m) => m.a === l.a) : undefined}
              meLabel={meLabel}
              themLabel={themLabel}
            />
          ))}
        </section>
      )}

      <section className="flex flex-col gap-1">
        <h4 className="mb-2 text-2xs uppercase tracking-wide text-muted-foreground">
          {t('kinks.results.byCategory', { defaultValue: 'By category' })}
        </h4>
        <ol className="flex flex-col gap-1">
          {ranked.map((a) => {
            const idx = axes.findIndex((x) => x.slug === a.slug) + 1;
            const score = scoreOf(scores, a.slug);
            const mineScore = scoreOf(myScores, a.slug);
            const open = selected === a.slug;
            const shared = match?.byCategory.get(a.slug) ?? 0;
            const rows = itemsIn(a.slug, subject).filter((r) => peerMode || isPositive(r.rating));
            const myHidden = peerMode
              ? []
              : itemsIn(a.slug, mine).filter((r) => !isPositive(r.rating));
            return (
              <li key={a.slug}>
                <button
                  type="button"
                  onClick={() => setSelected(open ? null : a.slug)}
                  aria-expanded={open}
                  className="flex w-full items-center gap-4 rounded-element px-2 py-2 text-left hover:bg-muted"
                >
                  <span className="w-5 shrink-0 text-right text-xs2 font-bold text-muted-foreground">
                    {idx}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate font-bold">{a.label}</span>
                      <span className="shrink-0 text-13 text-muted-foreground">
                        {peerMode && shared > 0
                          ? t('kinks.results.sharedCount', {
                              defaultValue: '{{count}} shared · {{score}}%',
                              count: shared,
                              score,
                            })
                          : `${score}%`}
                      </span>
                    </span>
                    <span className="flex flex-col gap-0.5" aria-hidden="true">
                      <span className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <span
                          className={`block h-full rounded-full ${peerMode ? 'bg-track-pink' : 'bg-foreground'}`}
                          style={{ width: `${score}%` }}
                        />
                      </span>
                      {peerMode && (
                        <span className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <span
                            className="block h-full rounded-full bg-foreground"
                            style={{ width: `${mineScore}%` }}
                          />
                        </span>
                      )}
                    </span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                {open && (
                  <div className="flex flex-col gap-2 px-2 pb-4 pl-12 pt-1">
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
                              {labels.get(`i:${r.item_slug}`) ?? r.item_slug}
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
                            {labels.get(`i:${r.item_slug}`) ?? r.item_slug}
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
