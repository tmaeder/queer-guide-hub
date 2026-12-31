/**
 * ContentEntityTabs — List / Quality / Duplicates tab strip for entity admin
 * pages. The *-quality pages no longer sit in the sidebar (IA consolidation);
 * this strip is how they're reached from the entity, and how the quality page
 * links back. Pass the entity's route `type` segment (e.g. "venues").
 */

import { Link, useLocation } from 'react-router';
import { List, ShieldCheck, Copy, Users } from '@/components/icons';
import { cn } from '@/lib/utils';
import { getContentType } from '@/config/contentTypeRegistry';

interface EntityTab {
  label: string;
  route: string;
}

/** Returns the tab set for a type, or null when it has no companion pages.
 * Companion routes come from the type's registry `admin` block. */
function entityTabsFor(type: string | undefined): EntityTab[] | null {
  if (!type) return null;
  const companion = getContentType(type)?.admin;
  if (!companion?.qualityRoute && !companion?.duplicatesRoute && !companion?.requestsRoute) {
    return null;
  }
  const tabs: EntityTab[] = [{ label: 'List', route: `/admin/content/${type}` }];
  if (companion.qualityRoute) tabs.push({ label: 'Quality', route: companion.qualityRoute });
  if (companion.duplicatesRoute)
    tabs.push({ label: 'Duplicates', route: companion.duplicatesRoute });
  if (companion.requestsRoute)
    tabs.push({ label: 'Join requests', route: companion.requestsRoute });
  return tabs;
}

export function ContentEntityTabs({ type }: { type: string | undefined }) {
  const location = useLocation();
  const tabs = entityTabsFor(type);
  if (!tabs) return null;

  return (
    <nav
      aria-label="Content sections"
      className="mb-4 flex w-fit max-w-full items-center gap-2 overflow-x-auto rounded-element bg-surface-container p-1"
    >
      {tabs.map((tab) => {
        const active = location.pathname === tab.route;
        const Icon =
          tab.label === 'List'
            ? List
            : tab.label === 'Quality'
              ? ShieldCheck
              : tab.label === 'Duplicates'
                ? Copy
                : Users;
        return (
          <Link
            key={tab.route}
            to={tab.route}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'inline-flex min-h-11 shrink-0 items-center gap-2 rounded-element px-4 py-2 text-sm font-medium no-underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              active
                ? 'bg-foreground text-background'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <Icon size={16} aria-hidden="true" />
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
