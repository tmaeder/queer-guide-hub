/* eslint-disable react-refresh/only-export-components --
   this file intentionally co-locates the PageEntityProvider component with its
   companion hooks, matching BreadcrumbContext next door; splitting them gains
   nothing but a fast-refresh edge case. */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

/**
 * Which entity the page a reader is currently looking at is ABOUT.
 *
 * This exists for one reason: the contribute dialog is global chrome, mounted
 * once in LayoutShell, so it knows the URL and nothing else. "Correct this
 * page" needs more than a URL — a report that says "the address is wrong" is
 * only actionable if it names the venue. A URL would have to be re-resolved to
 * an id by slug, which needs a lookup per content type and is exactly the
 * resolve-by-name-alone pattern this codebase refuses elsewhere.
 *
 * The shape deliberately mirrors `AdminEditButtonProps` (contentType /
 * contentId / contentName), because the ~14 detail pages that already render
 * `AdminEditButton` have computed precisely this triple already. They publish
 * it here instead of only passing it down, so one value feeds both.
 *
 * `contentType` is a `contentTypeRegistry` key (`venues`, `events`,
 * `personalities`, …) — the same vocabulary `cmsLinks` uses — NOT a
 * `submissionRegistry` id and NOT a bare table name.
 */
export type PageEntity = {
  /** `contentTypeRegistry` key, e.g. `venues`. */
  contentType: string;
  /** Row id. */
  contentId: string;
  /** Human-readable name, for the dialog to show what is being corrected. */
  contentName?: string;
};

type PageEntityContextValue = {
  /** The page-published entity, or null when the page is not about one. */
  entity: PageEntity | null;
  setEntity: (entity: PageEntity | null) => void;
};

const PageEntityContext = createContext<PageEntityContextValue | null>(null);

export function PageEntityProvider({ children }: { children: ReactNode }) {
  const [entity, setEntity] = useState<PageEntity | null>(null);
  const value = useMemo(() => ({ entity, setEntity }), [entity]);
  return <PageEntityContext.Provider value={value}>{children}</PageEntityContext.Provider>;
}

/**
 * Read the current page's entity (the contribute dialog uses this).
 *
 * Null is a normal answer, not a failure: most routes are listings, hubs or
 * static pages and are about no single row. The correction form degrades to a
 * URL-only report in that case rather than refusing to open — a reader on
 * `/venues` who wants to report something should still be able to.
 */
export function usePageEntity(): PageEntity | null {
  const ctx = useContext(PageEntityContext);
  return ctx?.entity ?? null;
}

/**
 * Publish the entity this page is about. Pass `null`/`undefined` while the row
 * is still loading or when the page is not about one entity.
 *
 * Clears on unmount so the next route cannot inherit a stale entity. That
 * matters more here than for breadcrumbs: a stale value would attach a
 * correction to the PREVIOUS page's venue, which is a wrong-entity report that
 * looks entirely plausible to whoever reviews it.
 *
 * Safe to call outside a provider (no-op), so a page can publish
 * unconditionally without caring how it is mounted — including in unit tests
 * that render it bare.
 */
export function usePublishPageEntity(entity: PageEntity | null | undefined): void {
  const ctx = useContext(PageEntityContext);
  const setEntity = ctx?.setEntity;

  // Serialize so the effect re-runs on a real identity change rather than on
  // every render that rebuilds the object literal — the same reason
  // BreadcrumbContext keys its effect on a joined string.
  const key = entity ? `${entity.contentType}|${entity.contentId}|${entity.contentName ?? ''}` : '';

  useEffect(() => {
    if (!setEntity) return;
    setEntity(entity ?? null);
    return () => setEntity(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, setEntity]);
}
