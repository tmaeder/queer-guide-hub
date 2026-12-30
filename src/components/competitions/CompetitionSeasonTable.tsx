import { useMemo, useState, useTransition } from 'react';
import { useTranslation } from 'react-i18next';

import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useCompetitionWinnerPortraits, type WinnerPortrait } from '@/hooks/useCompetitions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { Competition, CompetitionKind } from '@/types/competition';
import { cn } from '@/lib/utils';

import { compareNullable, formatAired, formatList } from './formatters';

/**
 * One row per EDITION, not per competition.
 *
 * A competition is a franchise and carries no dates, no entrant count and no
 * winner of its own — every fact a reader wants is on the edition. So the table
 * flattens, and the competition name is repeated down the column rather than
 * being a grouping header: a grouped table cannot be sorted by anything but the
 * group, which would make "which season had the most entrants" unanswerable.
 *
 * WINNERS, RUNNERS-UP AND MISS CONGENIALITY ARE ARRAYS AND ARE RENDERED WHOLE.
 * Several seasons have two runners-up and at least one has a Miss Congeniality
 * tie; taking `[0]` deletes a real person from the record for no visible
 * reason. `formatList` joins them, and an empty array renders an em dash rather
 * than a blank cell so "no winner yet" is distinguishable from a layout gap.
 *
 * Default order is the order the RPC returned (competition, then edition), and
 * sorting is opt-in tri-state, following `TmmCountryTable`.
 */

const WINDOW = 25;

type SortKey = 'competition' | 'edition' | 'entrants' | 'episodes' | 'first' | 'last';
type SortDir = 'asc' | 'desc';
/**
 * The chips group by FORMAT, not by a two-way kind.
 *
 * They used to be "All / Drag Race / Pageants", which defined eleven
 * independent competitions by what they were not and then mislabelled the
 * residue — International Mr. Leather is "a multi-day convention and
 * competition", not a pageant. Each format now names itself, and the list is
 * derived from the data so a new one appears without a code change.
 */
const ALL = '\u0000all';

interface EditionRow {
  key: string;
  competition: string;
  kind: CompetitionKind;
  format: string | null;
  title: string;
  entrants: number;
  /** `episode_count` is what the season HAS; `episodes` is how many we hold a
   *  row for. Prefer the former and fall back, so a season whose episode list
   *  has not been imported still reports a number rather than a zero that reads
   *  as "this season had no episodes". */
  episodes: number | null;
  firstAired: string | null;
  lastAired: string | null;
  winners: string[];
  runnersUp: string[];
  missCongeniality: string[];
  outlet: string | null;
}

function SortHeader({
  label,
  columnKey,
  sort,
  onSort,
  align,
  className,
}: {
  label: string;
  columnKey: SortKey;
  sort: { key: SortKey; dir: SortDir } | null;
  onSort: (key: SortKey) => void;
  align?: 'right';
  className?: string;
}) {
  const active = sort?.key === columnKey ? sort.dir : null;
  return (
    <TableHead
      className={cn(align === 'right' && 'text-right', className)}
      aria-sort={active === 'asc' ? 'ascending' : active === 'desc' ? 'descending' : 'none'}
    >
      <button
        type="button"
        onClick={() => onSort(columnKey)}
        className="-mx-2 px-2 py-2 font-medium hover:text-foreground"
      >
        {label}
        {active === 'asc' ? ' ↑' : active === 'desc' ? ' ↓' : ''}
      </button>
    </TableHead>
  );
}

/** Winner with a small portrait (initial when there is no photo). */
function WinnerCell({ names, portraits }: { names: string[]; portraits?: WinnerPortrait[] }) {
  if (!portraits?.length) return <>{formatList(names)}</>;
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {portraits.map((p) => {
        const face = (
          <>
            <Avatar className="h-10 w-10 shrink-0">
              {p.imageUrl && <AvatarImage src={p.imageUrl} alt="" className="object-contain" />}
              <AvatarFallback className="text-13 font-bold">
                {p.name.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span>{p.name}</span>
          </>
        );
        return (
          <li key={p.name}>
            {p.slug ? (
              <LocalizedLink
                to={`/personalities/${p.slug}`}
                className="inline-flex items-center gap-2 no-underline hover:underline"
              >
                {face}
              </LocalizedLink>
            ) : (
              <span className="inline-flex items-center gap-2">{face}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function CompetitionSeasonTable({ competitions }: { competitions: Competition[] }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;

  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<string>(ALL);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir } | null>(null);
  const [expanding, expand] = useTransition();
  const [showAll, setShowAll] = useState(false);
  // Spoiler control: results can be hidden before anyone reads a winner.
  const [showResults, setShowResults] = useState(true);
  // Phones get the columns that answer "who won which season, when"; the full
  // ten-column table is one tap away. Desktop always shows every column.
  const [allColumns, setAllColumns] = useState(false);
  const secondary = allColumns ? undefined : 'hidden md:table-cell';
  const { data: portraits } = useCompetitionWinnerPortraits();

  const rows = useMemo<EditionRow[]>(
    () =>
      competitions.flatMap((c) =>
        c.editions.map((e) => ({
          key: `${c.slug}/${e.slug}`,
          competition: c.name,
          kind: c.kind,
          format: c.format,
          title: e.title,
          entrants: e.entrants,
          episodes: e.episode_count ?? (e.episodes || null),
          firstAired: e.first_aired,
          lastAired: e.last_aired,
          winners: e.winners,
          runnersUp: e.runners_up,
          missCongeniality: e.miss_congeniality,
          outlet: e.network ?? c.network ?? c.organizer,
        })),
      ),
    [competitions],
  );

  /**
   * A column is shown only where this category can populate it. A title contest
   * is decided in one night, so `Episodes` and `Miss Congeniality` were columns
   * of nothing but em dashes on three of the six pages — the table is shared,
   * and it used to render every column for every type.
   *
   * Derived from the DATA, never from a hardcoded list of categories: if a
   * title contest ever gains episodes, or a series drops Miss Congeniality, the
   * table follows without an edit here.
   *
   * Computed over ALL rows for the category, deliberately NOT the filtered
   * ones. Keying off the visible subset would make columns appear and vanish as
   * someone types in the filter, which reads as the table breaking.
   */
  const columns = useMemo(
    () => ({
      episodes: rows.some((r) => r.episodes != null),
      missCongeniality: rows.some((r) => r.missCongeniality.length > 0),
      firstAired: rows.some((r) => r.firstAired != null),
      /* A one-night contest ends the day it starts, so `lastAired` earns its
       * column only where it says something `firstAired` does not. Measured:
       * every dated gay-title and trans-pageant edition has last === first,
       * and leather titles and drag pageants carry no date at all. */
      lastAired: rows.some((r) => r.lastAired != null && r.lastAired !== r.firstAired),
    }),
    [rows],
  );

  const formats = useMemo(() => {
    const out = new Map<string, number>();
    for (const r of rows) {
      const f = r.format ?? '';
      if (f) out.set(f, (out.get(f) ?? 0) + 1);
    }
    // Biggest first, then alphabetical, so the ordering is a fact about the
    // corpus rather than a hand-kept list that goes stale.
    return [...out.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [rows]);

  // Reset the window during render so "Show all N" always names the CURRENT
  // result set. An effect would paint the new set behind the old window for a
  // frame. Lifted from TmmCountryTable.
  const viewKey = `${kind} ${search}`;
  const [prevViewKey, setPrevViewKey] = useState(viewKey);
  if (viewKey !== prevViewKey) {
    setPrevViewKey(viewKey);
    setShowAll(false);
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (kind !== ALL && (r.format ?? '') !== kind) return false;
      if (q === '') return true;
      return (
        r.competition.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        (r.outlet ?? '').toLowerCase().includes(q) ||
        r.winners.some((w) => w.toLowerCase().includes(q)) ||
        r.runnersUp.some((w) => w.toLowerCase().includes(q)) ||
        r.missCongeniality.some((w) => w.toLowerCase().includes(q))
      );
    });
  }, [rows, kind, search]);

  const sorted = useMemo(() => {
    if (!sort) return filtered;
    const dir: 1 | -1 = sort.dir === 'asc' ? 1 : -1;
    const pick = (r: EditionRow): number | string | null => {
      switch (sort.key) {
        case 'competition':
          return r.competition;
        case 'edition':
          return r.title;
        case 'entrants':
          return r.entrants;
        case 'episodes':
          return r.episodes;
        case 'first':
          return r.firstAired;
        case 'last':
          return r.lastAired;
      }
    };
    return [...filtered].sort((a, b) => compareNullable(pick(a), pick(b), dir));
  }, [filtered, sort]);

  const visible = showAll ? sorted : sorted.slice(0, WINDOW);
  const hidden = (
    <span className="text-muted-foreground">{t('competitions.table.hidden', 'Hidden')}</span>
  );

  const onSort = (key: SortKey) =>
    setSort((s) => {
      if (s?.key !== key) return { key, dir: 'asc' };
      if (s.dir === 'asc') return { key, dir: 'desc' };
      return null;
    });

  return (
    <div>
      <div className="mb-4 flex flex-col gap-4">
        <div className="min-w-0 flex-1 md:max-w-[480px]">
          <Input
            type="search"
            aria-label={t('competitions.table.search', 'Search seasons')}
            placeholder={t('competitions.table.searchPlaceholder', 'Search seasons…')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-end gap-4">
          {/* A native select instead of 34 chips: type-ahead finds a format by
              name, and it costs one row instead of a sideways-scrolling strip. */}
          {formats.length > 1 && (
            <label className="flex flex-col gap-1 text-13 font-medium">
              {t('competitions.table.filterFormat', 'Filter by format')}
              <select
                className="h-10 max-w-full rounded-element border border-input bg-background px-2 text-base md:text-13"
                value={kind}
                onChange={(e) => setKind(e.target.value)}
              >
                <option value={ALL}>
                  {t('competitions.table.allFormats', 'All formats ({{n}})', { n: rows.length })}
                </option>
                {formats.map(([f, n]) => (
                  <option key={f} value={f}>
                    {f} ({n})
                  </option>
                ))}
              </select>
            </label>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-pressed={!showResults}
            onClick={() => setShowResults((v) => !v)}
          >
            {showResults
              ? t('competitions.table.hideResults', 'Hide results (spoilers)')
              : t('competitions.table.showResults', 'Show results')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="md:hidden"
            aria-pressed={allColumns}
            onClick={() => setAllColumns((v) => !v)}
          >
            {allColumns
              ? t('competitions.table.fewerColumns', 'Fewer columns')
              : t('competitions.table.allColumns', 'All columns')}
          </Button>
        </div>
      </div>

      <Table>
        <caption className="sr-only">
          {t(
            'competitions.table.caption',
            'One row per season or edition, with its entrants and results.',
          )}
        </caption>
        <TableHeader>
          <TableRow>
            <SortHeader
              label={t('competitions.table.competition', 'Competition')}
              columnKey="competition"
              sort={sort}
              onSort={onSort}
            />
            <SortHeader
              label={t('competitions.table.edition', 'Edition')}
              columnKey="edition"
              sort={sort}
              onSort={onSort}
            />
            <TableHead>{t('competitions.table.winners', 'Winner(s)')}</TableHead>
            <TableHead className={secondary}>
              {t('competitions.table.runnersUp', 'Runner(s)-up')}
            </TableHead>
            <SortHeader
              label={t('competitions.table.entrants', 'Entrants')}
              columnKey="entrants"
              sort={sort}
              onSort={onSort}
              align="right"
              className={secondary}
            />
            {columns.episodes && (
              <SortHeader
                label={t('competitions.table.episodes', 'Episodes')}
                columnKey="episodes"
                sort={sort}
                onSort={onSort}
                align="right"
                className={secondary}
              />
            )}
            {columns.firstAired && (
              <SortHeader
                label={t('competitions.table.firstAired', 'First aired')}
                columnKey="first"
                sort={sort}
                onSort={onSort}
              />
            )}
            {columns.lastAired && (
              <SortHeader
                label={t('competitions.table.lastAired', 'Last aired')}
                columnKey="last"
                sort={sort}
                onSort={onSort}
                className={secondary}
              />
            )}
            {columns.missCongeniality && (
              <TableHead className={secondary}>
                {t('competitions.table.missCongeniality', 'Miss Congeniality')}
              </TableHead>
            )}
            <TableHead className={secondary}>
              {t('competitions.table.outlet', 'Network / organizer')}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((r) => (
            <TableRow key={r.key}>
              <TableCell className="font-medium">{r.competition}</TableCell>
              <TableCell>{r.title}</TableCell>
              <TableCell>
                {showResults ? (
                  <WinnerCell names={r.winners} portraits={portraits?.get(r.key)} />
                ) : (
                  hidden
                )}
              </TableCell>
              <TableCell className={secondary}>
                {showResults ? formatList(r.runnersUp) : hidden}
              </TableCell>
              <TableCell className={cn('text-right tabular-nums', secondary)}>
                {r.entrants}
              </TableCell>
              {columns.episodes && (
                <TableCell className={cn('text-right tabular-nums', secondary)}>
                  {r.episodes ?? '—'}
                </TableCell>
              )}
              {columns.firstAired && (
                <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">
                  {formatAired(r.firstAired, locale)}
                </TableCell>
              )}
              {columns.lastAired && (
                <TableCell
                  className={cn('whitespace-nowrap tabular-nums text-muted-foreground', secondary)}
                >
                  {formatAired(r.lastAired, locale)}
                </TableCell>
              )}
              {columns.missCongeniality && (
                <TableCell className={secondary}>
                  {showResults ? formatList(r.missCongeniality) : hidden}
                </TableCell>
              )}
              <TableCell className={cn('text-muted-foreground', secondary)}>
                {r.outlet ?? '—'}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {!showAll && sorted.length > WINDOW ? (
        <div className="mt-4">
          <Button
            variant="outline"
            loading={expanding}
            onClick={() => expand(() => setShowAll(true))}
          >
            {t('competitions.table.showAll', 'Show all {{n}} seasons', { n: sorted.length })}
          </Button>
        </div>
      ) : null}
      {sorted.length === 0 ? (
        <p className="mt-4 text-muted-foreground">
          {t('competitions.table.empty', 'No season matches.')}
        </p>
      ) : null}
    </div>
  );
}

export default CompetitionSeasonTable;
