import { badgeVariants } from '@/components/ui/badge';
import { AdminTitleBullet } from '../AdminBullet';
import * as React from 'react';
import { Link, useLocation } from 'react-router';
import { ChevronRight, Home } from '@/components/icons';
import { getBreadcrumbsForRoute } from '@/config/adminNavigation';
import { hasAdminHeader } from '@/config/adminArchetypes';
import { cn } from '@/lib/utils';

interface AdminArchetypeHeaderProps {
  /** Anton title. The only required part of the grammar. */
  title: React.ReactNode;
  marker?: React.ReactNode;
  count?: React.ReactNode;
  /**
   * Overrides the derived breadcrumb navigation. Pass a string
   * for a record whose identity is not in the URL; pass `null` to suppress it
   * on an exempt route.
   */
  routeLine?: string | null;
  /**
   * The filter row. Part of the header grammar, not a sibling of it — the
   * design document lists it alongside the title and the primary action, and
   * every archetype that filters puts it in the same place.
   */
  filters?: React.ReactNode;
  /** Right-aligned button cluster. Primary action last, as in the mocks. */
  actions?: React.ReactNode;
  /**
   * `h2` when the page is rendered as a tab inside a hub that owns the h1
   * (the Automation area embeds Sources and Pipelines this way). Breadcrumbs
   * are suppressed then too; the hub draws them once.
   */
  headingLevel?: 'h1' | 'h2';
  className?: string;
}

export function AdminBreadcrumbs() {
  const { pathname } = useLocation();
  if (!hasAdminHeader(pathname)) return null;
  const breadcrumbs = getBreadcrumbsForRoute(pathname).slice(0, -1);
  if (!breadcrumbs.length) return null;
  return (
    <nav aria-label="Breadcrumb" className="mb-2">
      <ol className="m-0 flex list-none flex-wrap items-center gap-2 p-0 text-xs text-muted-foreground">
        {breadcrumbs.map((crumb, index) => (
          <li key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-2">
            {index > 0 && <ChevronRight size={12} aria-hidden="true" />}
            {crumb.route ? (
              <Link
                to={crumb.route}
                aria-label={index === 0 ? 'Admin home' : undefined}
                title={index === 0 ? 'Admin home' : undefined}
                className="inline-flex min-h-6 min-w-6 items-center justify-center rounded-element no-underline transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {index === 0 ? <Home size={14} aria-hidden="true" /> : crumb.label}
              </Link>
            ) : (
              <span>{crumb.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Shared page hierarchy: parent navigation, title, filters and primary action.
 * Horizontal spacing belongs to AdminShell.
 */
export function AdminArchetypeHeader({
  title,
  marker,
  count,
  routeLine,
  filters,
  actions,
  headingLevel = 'h1',
  className,
}: AdminArchetypeHeaderProps) {
  return (
    <header
      className={cn(
        'flex flex-col gap-4 py-4 sm:flex-row sm:items-end sm:justify-between',
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        {routeLine === undefined && headingLevel === 'h1' && <AdminBreadcrumbs />}
        {routeLine && <p className="mb-2 text-xs text-muted-foreground">{routeLine}</p>}
        {headingLevel === 'h1' ? (
          <h1 className="m-0 flex items-center gap-4 font-display text-headline leading-tight">
            {marker ?? <AdminTitleBullet />}
            {count == null ? (
              title
            ) : (
              <span className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
                {title}
                <span
                  className={cn(
                    badgeVariants({ variant: 'count' }),
                    'h-auto min-h-6 px-2 font-sans text-xs tabular-nums',
                  )}
                >
                  {count}
                </span>
              </span>
            )}
          </h1>
        ) : (
          <h2 className="m-0 text-title font-bold leading-tight">{title}</h2>
        )}
        {filters && <div className="mt-4 flex flex-wrap items-center gap-2">{filters}</div>}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
