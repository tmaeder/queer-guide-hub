import * as React from 'react';

import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';

const TableVariantContext = React.createContext<'default' | 'admin'>('default');

/**
 * Phones: label every body cell from its column header so `.admin-table-cards`
 * (index.css) can stack the row as a card. The first column becomes the card
 * title; a cell that already carries data-label/data-slot/data-primary, or that
 * spans several columns (empty states), is left alone. Runs after every render
 * because rows are the caller's children and change with it.
 */
function labelStackedCells(table: HTMLTableElement) {
  const headerRow = table.tHead?.rows[table.tHead.rows.length - 1];
  const headers = headerRow
    ? Array.from(headerRow.cells).flatMap((th) =>
        Array<string>(th.colSpan).fill(th.textContent?.trim() ?? ''),
      )
    : [];
  for (const body of Array.from(table.tBodies)) {
    for (const row of Array.from(body.rows)) {
      let col = 0;
      for (const cell of Array.from(row.cells)) {
        const span = cell.colSpan;
        const managed =
          cell.hasAttribute('data-label') ||
          cell.hasAttribute('data-slot') ||
          cell.hasAttribute('data-primary');
        if (span === 1 && !managed) {
          if (col === 0) cell.setAttribute('data-primary', '');
          else if (headers[col]) cell.setAttribute('data-label', headers[col]);
        }
        col += span;
      }
    }
  }
}

const Table = React.forwardRef<
  HTMLTableElement,
  React.HTMLAttributes<HTMLTableElement> & {
    variant?: 'default' | 'admin';
    /** Phones: render rows as labelled cards instead of scrolling sideways. */
    stackOnMobile?: boolean;
  }
>(({ className, style, variant = 'default', stackOnMobile = false, ...props }, ref) => {
  const inner = React.useRef<HTMLTableElement>(null);
  React.useImperativeHandle(ref, () => inner.current as HTMLTableElement);
  const isMobile = useIsMobile();
  const stacked = stackOnMobile && isMobile;
  React.useLayoutEffect(() => {
    if (stacked && inner.current) labelStackedCells(inner.current);
  });
  return (
    <TableVariantContext.Provider value={variant}>
      <div style={{ width: '100%' }} className="relative overflow-auto">
        <table
          ref={inner}
          className={cn(
            variant === 'admin' ? 'text-13' : 'text-sm',
            stacked && 'admin-table-cards',
            className,
          )}
          style={{
            width: '100%',
            captionSide: 'bottom',
            borderCollapse: variant === 'admin' ? 'collapse' : 'separate',
            borderSpacing: variant === 'admin' ? '0' : '0 4px',
            ...style,
          }}
          {...props}
        />
      </div>
    </TableVariantContext.Provider>
  );
});
Table.displayName = 'Table';

const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, style, ...props }, ref) => (
  <thead ref={ref} className={className} style={style} {...props} />
));
TableHeader.displayName = 'TableHeader';

const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, style, ...props }, ref) => (
  <tbody
    ref={ref}
    className={cn('[&_tr:last-child]:border-0', className)}
    style={style}
    {...props}
  />
));
TableBody.displayName = 'TableBody';

const TableFooter = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, style, ...props }, ref) => (
  <tfoot
    ref={ref}
    className={className}
    // Inline style beats every class and the @layer base reset, so the footer
    // rule had to be removed here rather than in a className.
    style={{ fontWeight: 500, ...style }}
    {...props}
  />
));
TableFooter.displayName = 'TableFooter';

const TableRow = React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>(
  ({ className, style, ...props }, ref) => {
    const admin = React.useContext(TableVariantContext) === 'admin';
    return (
      <tr
        ref={ref}
        className={cn(
          // Rows are striped plates, not ruled lines.
          admin
            ? 'transition-colors duration-fast odd:bg-muted/30 hover:bg-muted/60 data-[state=selected]:bg-muted'
            : 'odd:[&>td]:bg-surface-container/60 odd:[&>th]:bg-surface-container/60 [&>:first-child]:rounded-l-element [&>:last-child]:rounded-r-element transition-colors duration-fast',
          className,
        )}
        style={style}
        {...props}
      />
    );
  },
);
TableRow.displayName = 'TableRow';

/**
 * Admin rows are one continuous fill painted on the <tr>. The global th/td
 * radius (index.css) clips that fill at every cell corner, which shows as light
 * notches between cells. Inline because `rounded-none` is aliased to 12px.
 */
const ADMIN_CELL_SHAPE: React.CSSProperties = { borderRadius: 0 };

const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement>
>(({ className, style, ...props }, ref) => {
  const admin = React.useContext(TableVariantContext) === 'admin';
  return (
    <th
      ref={ref}
      className={cn(admin && 'text-13 font-sans', className)}
      style={{
        height: 48,
        padding: '0 16px',
        textAlign:
          admin && className?.includes('text-right')
            ? 'right'
            : admin && className?.includes('text-center')
              ? 'center'
              : 'left',
        verticalAlign: 'middle',
        fontWeight: admin ? 600 : 500,
        color: 'hsl(var(--muted-foreground))',
        ...(admin && ADMIN_CELL_SHAPE),
        ...style,
      }}
      {...props}
    />
  );
});
TableHead.displayName = 'TableHead';

const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement>
>(({ className, style, ...props }, ref) => {
  const admin = React.useContext(TableVariantContext) === 'admin';
  return (
    <td
      ref={ref}
      className={className}
      style={{
        padding: admin ? '12px 16px' : 16,
        verticalAlign: 'middle',
        ...(admin && ADMIN_CELL_SHAPE),
        ...style,
      }}
      {...props}
    />
  );
});
TableCell.displayName = 'TableCell';

const TableCaption = React.forwardRef<
  HTMLTableCaptionElement,
  React.HTMLAttributes<HTMLTableCaptionElement>
>(({ className, style, ...props }, ref) => (
  <caption
    ref={ref}
    className={cn('text-sm', className)}
    style={{ marginTop: 16, color: 'hsl(var(--muted-foreground))', ...style }}
    {...props}
  />
));
TableCaption.displayName = 'TableCaption';

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption };
