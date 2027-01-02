import * as React from 'react';
import { cn } from '@/lib/utils';
import { AdminArchetypeHeader } from './AdminArchetypeHeader';

interface AdminRegistryFrameProps {
  title: React.ReactNode;
  routeLine?: string | null;
  filters?: React.ReactNode;
  actions?: React.ReactNode;
  /** The registry body: `AdminRegistryRow`s, a table, whatever the data needs. */
  children: React.ReactNode;
  /** Rendered as a tab inside a hub: the title becomes an h2. */
  embedded?: boolean;
  className?: string;
}

/**
 * Archetype H — Registry.
 *
 * *"Named rules or tokens with a state toggle and a fired-count."*
 *
 * **The frame owns the chrome; the caller owns the body** — the same contract
 * as archetype A, and for the same reason. This shipped with a row shape baked
 * in, and the first real migration showed why that was wrong:
 * `/admin/automation` is the page H was modelled on, and it renders seven
 * columns (name, managed-by, schedule, next run, last run, status, actions)
 * with row-click to open a detail. Flattening that into name-plus-toggle would
 * have been a downgrade dressed as consistency — a schedule and a next-fire
 * time are exactly the things an operator scans down a column.
 *
 * So H constrains the *grammar*, not the markup: header, filter row, primary
 * action, and a body of named things with their state. `AdminRegistryRow` is
 * there for the registries that really are three facts wide.
 *
 * **Rows separate by hairline, never by shadow.** A registry is a dense list,
 * and dense list rows are the one place the design system still permits a line
 * between surfaces (Brand Guidelines §02b). They are not cards.
 *
 * **`alert` is weight, never colour.** The mock colours a flagged row's pill
 * magenta, but CLAUDE.md holds in two locked places that a track colour may
 * never encode a state, and an internal console is not a good enough reason to
 * erode a rule the public safety surfaces depend on. `--destructive` stays
 * available for genuine failure — red is the one hue that does mean something.
 */
export function AdminRegistryFrame({
  title,
  routeLine,
  filters,
  actions,
  children,
  embedded = false,
  className,
}: AdminRegistryFrameProps) {
  return (
    <div className={cn('flex min-w-0 flex-col', className)}>
      <AdminArchetypeHeader
        title={title}
        routeLine={routeLine}
        filters={filters}
        actions={actions}
        headingLevel={embedded ? 'h2' : 'h1'}
      />
      <div className="min-w-0 overflow-x-auto pb-6">{children}</div>
    </div>
  );
}
