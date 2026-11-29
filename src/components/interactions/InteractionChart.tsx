import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Switch } from '@/components/ui/switch';
import { interactionVisual, sourceLabel } from '@/lib/substanceRisk';
import {
  pairKey,
  type ChartGroup,
  type Rating,
  type Substance,
} from '@/lib/interactions/lookupModel';
import { cn } from '@/lib/utils';
import { useMedicalText } from '@/hooks/useMedicalText';
import { standaloneWarning } from '@/lib/interactions/standaloneWarnings';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { StandaloneWarningNote } from './StandaloneWarningNote';

interface Props {
  groups: readonly ChartGroup[];
  byPair: ReadonlyMap<string, Rating>;
  hideSparse: boolean;
  onHideSparseChange: (v: boolean) => void;
  onToggleGroup: (slug: string) => void;
  selectedKey: string | null;
  onSelect: (row: Substance, col: Substance) => void;
}

/**
 * The full grid, grouped by class. One <table> with real row and column
 * headers so a screen reader announces "MDMA, Alcohol, Caution"; the tint and
 * glyph are decoration over the text. Headers stay put while the grid scrolls
 * inside its own box, and the row and column under the pointer are tinted.
 */
export function InteractionChart({
  groups,
  byPair,
  hideSparse,
  onHideSparseChange,
  onToggleGroup,
  selectedKey,
  onSelect,
}: Props) {
  const { t } = useTranslation();
  const translateNote = useMedicalText();
  const [hover, setHover] = useState<{ r: string; c: string } | null>(null);
  const columns = groups.flatMap((g) => g.rows.map((row) => row.substance));

  return (
    <div>
      <label className="flex min-h-11 items-center gap-2 text-13">
        <Switch checked={hideSparse} onCheckedChange={onHideSparseChange} />
        {t('interactions.hideSparse', 'Hide substances with fewer than 5 ratings')}
      </label>

      <div
        className="mt-2 max-h-[75vh] overflow-auto rounded-element bg-muted"
        onPointerLeave={() => setHover(null)}
      >
        <table className="border-separate border-spacing-0.5 text-2xs">
          <caption className="sr-only">
            {t(
              'interactions.tableCaption',
              'Drug interaction matrix. Each cell gives the risk of combining the row substance with the column substance.',
            )}
          </caption>
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky left-0 top-0 z-20 bg-muted after:absolute after:inset-y-0 after:-right-0.5 after:w-0.5 after:bg-foreground/20 p-2 text-left"
              >
                <span className="sr-only">{t('interactions.substance', 'Substance')}</span>
              </th>
              {columns.map((c) => (
                <th
                  key={c.id}
                  scope="col"
                  className={cn(
                    'sticky top-0 z-10 h-28 w-9 min-w-9 whitespace-nowrap bg-muted p-1 align-bottom font-normal',
                    hover?.c === c.id && 'bg-background',
                  )}
                >
                  <span className="mx-auto block rotate-180 text-left text-2xs font-bold [writing-mode:vertical-rl]">
                    {c.name}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => [
              <tr key={`band-${g.cls}`}>
                <th
                  scope="rowgroup"
                  colSpan={columns.length + 1}
                  className="sticky left-0 rounded-badge bg-foreground px-2 py-1.5 text-left text-2xs font-bold uppercase tracking-label text-background"
                >
                  <span className="sticky left-2">{g.label}</span>
                </th>
              </tr>,
              ...g.rows.map((row) => (
                <tr key={row.substance.id}>
                  <th
                    scope="row"
                    className={cn(
                      'sticky left-0 z-10 whitespace-nowrap bg-muted after:absolute after:inset-y-0 after:-right-0.5 after:w-0.5 after:bg-foreground/20 px-2 py-1 text-left text-13 font-bold',
                      row.isMember && 'pl-6 font-normal text-muted-foreground',
                      hover?.r === row.substance.id && 'bg-background',
                    )}
                  >
                    <LocalizedLink
                      to={`/tags/${encodeURIComponent(row.substance.slug)}`}
                      className="text-foreground no-underline hover:underline"
                    >
                      {row.substance.name}
                    </LocalizedLink>
                    {standaloneWarning(row.substance.slug) && (
                      <Popover>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            className="ml-1 min-h-6 rounded-badge px-1 font-bold hover:bg-background"
                            aria-label={t(
                              'interactions.aloneTitle',
                              '{{name}} is dangerous on its own.',
                              {
                                name: row.substance.name,
                              },
                            )}
                          >
                            <span aria-hidden="true">⚠</span>
                          </button>
                        </PopoverTrigger>
                        <PopoverContent align="start" className="w-80 p-0">
                          <StandaloneWarningNote
                            slug={row.substance.slug}
                            name={row.substance.name}
                          />
                        </PopoverContent>
                      </Popover>
                    )}
                    {row.memberCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onToggleGroup(row.substance.slug)}
                        aria-expanded={row.expanded}
                        aria-label={
                          row.expanded
                            ? t('interactions.hideMembers', 'Fold {{n}} back into {{name}}', {
                                n: row.memberCount,
                                name: row.substance.name,
                              })
                            : t('interactions.showMembers', 'Show {{n}} more under {{name}}', {
                                n: row.memberCount,
                                name: row.substance.name,
                              })
                        }
                        title={row.members.map((m) => m.name).join(', ') || undefined}
                        className="ml-2 min-h-6 rounded-badge bg-background px-1.5 text-2xs font-bold hover:bg-foreground hover:text-background"
                      >
                        {row.expanded ? '−' : `+${row.memberCount}`}
                      </button>
                    )}
                  </th>
                  {columns.map((col) => (
                    <Cell
                      key={col.id}
                      row={row.substance}
                      col={col}
                      rating={byPair.get(pairKey(row.substance.id, col.id))}
                      highlighted={hover?.r === row.substance.id || hover?.c === col.id}
                      selected={selectedKey === pairKey(row.substance.id, col.id)}
                      onEnter={() => setHover({ r: row.substance.id, c: col.id })}
                      onSelect={() => onSelect(row.substance, col)}
                      note={(() => {
                        const n = byPair.get(pairKey(row.substance.id, col.id))?.note;
                        return translateNote(n) ?? n;
                      })()}
                    />
                  ))}
                </tr>
              )),
            ])}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Cell({
  row,
  col,
  rating,
  highlighted,
  selected,
  onEnter,
  onSelect,
  note,
}: {
  /** The rating note in the reader's language (or English). */
  note: string | null | undefined;
  row: Substance;
  col: Substance;
  rating: Rating | undefined;
  highlighted: boolean;
  selected: boolean;
  onEnter: () => void;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const ring = selected && 'outline outline-2 -outline-offset-2 outline-foreground';
  if (row.id === col.id) {
    return (
      <td className="h-9 w-9 rounded-badge bg-background/60" onPointerEnter={onEnter}>
        <span className="sr-only">{row.name}</span>
      </td>
    );
  }
  if (!rating) {
    return (
      <td
        className={cn('h-9 w-9 rounded-badge', highlighted && 'bg-background/60', ring)}
        onPointerEnter={onEnter}
      >
        <span className="sr-only">
          {row.name}, {col.name}: {t('interactions.noEntry', 'no entry')}
        </span>
      </td>
    );
  }
  const v = interactionVisual(rating.status);
  const Icon = v.Icon;
  return (
    <td
      className={cn('h-9 w-9 cursor-pointer rounded-badge text-center', ring)}
      style={{
        backgroundColor: `hsl(${v.tint})`,
        color: `hsl(${v.ink})`,
        // The crosshair darkens the tint rather than replacing it, so the
        // status stays readable under the pointer.
        filter: highlighted ? 'brightness(0.94)' : undefined,
      }}
      title={[`${row.name} + ${col.name}: ${v.label}`, note, sourceLabel(rating.source)]
        .filter(Boolean)
        .join('\n')}
      onPointerEnter={onEnter}
      onClick={onSelect}
    >
      <Icon className="mx-auto h-4 w-4" aria-hidden="true" />
      <span className="sr-only">
        {row.name}, {col.name}: {v.label}
        {note ? `. ${note}` : ''}
      </span>
    </td>
  );
}
