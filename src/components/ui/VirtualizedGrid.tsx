import { packPhotoGrid } from '@/components/ui/photoGrid';
import * as React from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';

/**
 * Window-scroll virtualization for the infinite-scroll grids. The browse
 * surfaces accumulate every fetched row into the DOM (hundreds of cards with
 * images after a few pages); this renders only the visible rows.
 *
 * Items are chunked into ROWS of `columns` and each virtual row renders the
 * surface's existing grid classes — so the visual grid (and its Tailwind
 * breakpoints) stays exactly as designed. `columns` must mirror the breakpoint
 * column counts of `rowClassName`; pass it from useGridColumns with the same
 * breakpoints.
 *
 * Below `virtualizeAfter` items it renders the plain grid (no virtualization
 * overhead for a page-one result set, and SEO/a11y snapshots stay identical).
 *
 * The responsive column resolver lives in ./useGridColumns (re-exported here
 * for existing import sites; this file only *exports* the component itself).
 */

interface VirtualizedGridProps<T> {
  items: T[];
  packPhotos?: boolean;
  columns: number;
  /** The surface's existing grid classes, applied per virtual row. */
  rowClassName: string;
  /** Estimated row height in px (card height incl. gap) — self-corrects via measureElement. */
  estimateRowHeight: number;
  overscan?: number;
  /** Render the plain grid below this item count. */
  virtualizeAfter?: number;
  renderItem: (item: T, index: number) => React.ReactNode;
  itemKey: (item: T, index: number) => React.Key;
}

function GridContent<T>({
  items,
  packPhotos = false,
  columns,
  rowClassName,
  estimateRowHeight,
  overscan = 4,
  virtualizeAfter = 48,
  renderItem,
  itemKey,
}: VirtualizedGridProps<T>) {
  const virtualize = items.length > virtualizeAfter;
  const [scrollMargin, setScrollMargin] = React.useState(0);
  const listRef = React.useCallback((el: HTMLDivElement | null) => {
    if (el) setScrollMargin(el.offsetTop);
  }, []);
  const lanes = packPhotos && columns > 1 ? columns : 1;
  const rowCount = Math.ceil(items.length / Math.max(1, columns));

  const virtualizer = useWindowVirtualizer({
    // Plain grids need neither window observations nor the initial scroll read.
    // Keep the hook mounted so crossing the threshold is safe in either direction.
    enabled: virtualize,
    count: lanes > 1 ? items.length : rowCount,
    lanes,
    estimateSize: () => estimateRowHeight,
    overscan,
    scrollMargin,
  });

  if (!virtualize) {
    return (
      <div ref={lanes > 1 ? packPhotoGrid : undefined} className={rowClassName}>
        {items.map((item, i) => (
          <React.Fragment key={itemKey(item, i)}>{renderItem(item, i)}</React.Fragment>
        ))}
      </div>
    );
  }

  return (
    <div ref={listRef}>
      <div
        style={{
          height: virtualizer.getTotalSize(),
          position: 'relative',
          width: '100%',
        }}
      >
        {virtualizer.getVirtualItems().map((vRow) => {
          if (lanes > 1) {
            const item = items[vRow.index];
            return (
              <div
                key={itemKey(item, vRow.index)}
                ref={virtualizer.measureElement}
                data-index={vRow.index}
                className="absolute top-0 px-2 pb-4 md:pb-4"
                style={{
                  width: `${100 / lanes}%`,
                  insetInlineStart: `${(vRow.lane * 100) / lanes}%`,
                  transform: `translateY(${vRow.start - virtualizer.options.scrollMargin}px)`,
                }}
              >
                {renderItem(item, vRow.index)}
              </div>
            );
          }
          const start = vRow.index * columns;
          const rowItems = items.slice(start, start + columns);
          return (
            <div
              key={vRow.key}
              ref={virtualizer.measureElement}
              data-index={vRow.index}
              className={rowClassName}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${vRow.start - virtualizer.options.scrollMargin}px)`,
              }}
            >
              {rowItems.map((item, i) => (
                <React.Fragment key={itemKey(item, start + i)}>
                  {renderItem(item, start + i)}
                </React.Fragment>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Query cache notifications arrive synchronously. Keep the current grid visible
// while React prepares the next result set in interruptible work, rather than
// building every card inside that notification's long task. Scroll/measurement
// updates remain inside GridContent and are not deferred.
const MemoizedGridContent = React.memo(GridContent) as typeof GridContent;
export function VirtualizedGrid<T>(props: VirtualizedGridProps<T>) {
  const deferred = React.useDeferredValue(props);
  return <MemoizedGridContent {...deferred} />;
}
