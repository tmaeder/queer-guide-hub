/**
 * TagResults — one result set, four ways to look at it.
 *
 * Grid and list virtualize through the existing VirtualizedGrid (window-
 * scrolled, self-measuring, already shipping on /personalities); below its
 * `virtualizeAfter` threshold it renders the plain grid, so a small category
 * view stays byte-identical for the SEO and a11y snapshots.
 *
 * **Chips are capped, not virtualized.** They wrap at variable widths, and
 * fixed-row virtualization cannot express that. A "show more" escalation is the
 * honest version — and with a line or a letter selected the set is almost
 * always under the cap anyway.
 *
 * One to three columns leave readable space for definitions alongside the
 * desktop taxonomy rail.
 */

import { useState, useMemo, Suspense, lazy } from 'react';
import { useTranslation } from 'react-i18next';
import { VirtualizedGrid } from '@/components/ui/VirtualizedGrid';
import { useGridColumns } from '@/components/ui/useGridColumns';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { TagChip } from '@/components/tags/TagChip';
import { TagIndexCard, TagIndexRow } from './TagIndexCard';
import type { TransitIconName } from '@/components/transit/transitIconPaths';
import type { TagView } from '@/lib/tags/tagsIndexState';
import type { CentralizedTag } from '@/hooks/useCentralizedTags';

const TagRelationshipGraph = lazy(() => import('@/components/tags/TagRelationshipGraph'));

const GRID_CLASS =
  'grid grid-cols-1 gap-4 pb-4 sm:grid-cols-2 xl:grid-cols-3 md:pb-6 [&>*]:min-w-0';
const GRID_BREAKPOINTS = [
  { minWidth: 0, columns: 1 },
  { minWidth: 640, columns: 2 },
  { minWidth: 1280, columns: 3 },
];
const LIST_CLASS = 'grid grid-cols-1 gap-2 pb-4';
const LIST_BREAKPOINTS = [{ minWidth: 0, columns: 1 }];

/** Chips are cheap, but 3,700 of them still costs a second of layout. */
const CHIP_PAGE = 400;

export interface TagResultsProps {
  view: TagView;
  paginated?: boolean;
  tags: CentralizedTag[];
  glyphFor: (tag: CentralizedTag) => TransitIconName;
  categoryLabelFor: (tag: CentralizedTag) => string | undefined;
  /** Ids the query reached through a synonym rather than the canonical name. */
  aliasIds?: Set<string>;
  /** Graph view only — narrows the graph to one parent category.
   *  Both are `tag_categories.id`, not names: `get_tag_graph_data`'s
   *  `p_category_filter` is typed `uuid`, so a name raises 22P02 and the graph
   *  shows its error state. */
  graphCategory?: string | null;
  graphCategories?: { id: string; name: string }[];
}

export function TagResults({
  view,
  paginated = false,
  tags,
  glyphFor,
  categoryLabelFor,
  aliasIds,
  graphCategory = null,
  graphCategories = [],
}: TagResultsProps) {
  const { t } = useTranslation();
  const gridColumns = useGridColumns(GRID_BREAKPOINTS);
  const listColumns = useGridColumns(LIST_BREAKPOINTS);
  const [chipLimit, setChipLimit] = useState(CHIP_PAGE);
  const [resultLimit, setResultLimit] = useState(48);
  const allowedTagIds = useMemo(() => new Set(tags.map((tag) => tag.id)), [tags]);

  // A new result set resets both pagination limits; keeping the old
  // limit means a narrower search silently renders "show 400 more" over 12 tags.
  //
  // Adjusted during render rather than in an effect. `useEffect(() => setState(),
  // [dep])` renders the stale limit, paints it, then re-renders — the cascade
  // React explicitly warns about, and what `react-hooks/set-state-in-effect`
  // flagged here. Comparing the previous value in render re-renders before any
  // paint, so the wrong limit is never shown.
  const [prevTags, setPrevTags] = useState(tags);
  if (prevTags !== tags) {
    setPrevTags(tags);
    setChipLimit(CHIP_PAGE);
    setResultLimit(48);
  }

  if (view === 'graph') {
    return (
      <Suspense fallback={<TrackLoader label={t('tags.loading', 'Loading the glossary')} />}>
        <div className="h-[520px] w-full border border-border-hairline md:h-[640px]">
          <TagRelationshipGraph
            categoryFilter={graphCategory}
            categories={graphCategories}
            allowedTagIds={allowedTagIds}
          />
        </div>
      </Suspense>
    );
  }

  if (view === 'chips') {
    const shown = tags.slice(0, chipLimit);
    return (
      <>
        <div className="flex flex-wrap gap-2">
          {shown.map((tag) => (
            <TagChip key={tag.id} tag={tag.slug} name={tag.name} icon={glyphFor(tag)} />
          ))}
        </div>
        {tags.length > shown.length && (
          <button
            type="button"
            onClick={() => setChipLimit((n) => n + CHIP_PAGE)}
            className="mt-6 px-4 py-2 text-13 font-bold transition-colors hover:bg-foreground hover:text-background"
          >
            {t('tags.showMore', 'Show {{count}} more', {
              count: Math.min(CHIP_PAGE, tags.length - shown.length),
            })}
          </button>
        )}
      </>
    );
  }

  const visibleTags = paginated ? tags.slice(0, resultLimit) : tags;
  const Result = view === 'list' ? TagIndexRow : TagIndexCard;
  return (
    <>
      <VirtualizedGrid
        packPhotos={view === 'grid'}
        items={visibleTags}
        columns={view === 'list' ? listColumns : gridColumns}
        rowClassName={view === 'list' ? LIST_CLASS : GRID_CLASS}
        estimateRowHeight={view === 'list' ? 92 : 268}
        virtualizeAfter={paginated ? Infinity : undefined}
        itemKey={(tag) => tag.id}
        renderItem={(tag) => (
          <Result
            tag={tag}
            icon={glyphFor(tag)}
            categoryLabel={categoryLabelFor(tag)}
            aliasMatch={aliasIds?.has(tag.id)}
          />
        )}
      />
      {paginated && tags.length > visibleTags.length && (
        <button
          type="button"
          onClick={() => setResultLimit((limit) => limit + 48)}
          className="mt-6 min-h-11 rounded-element bg-foreground px-6 py-4 font-bold text-background hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground"
        >
          {t('tags.showMore', 'Show {{count}} more', {
            count: Math.min(48, tags.length - visibleTags.length),
          })}
        </button>
      )}
    </>
  );
}
