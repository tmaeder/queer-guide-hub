/* eslint-disable react-refresh/only-export-components --
   this file intentionally co-locates the BreadcrumbProvider component with its
   companion hooks; splitting them gains nothing but a fast-refresh edge case. */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type BreadcrumbItem = { label: ReactNode; href?: string };

// Publishers only need the stable setter. Subscribing them to the trail also
// rerenders the whole detail page whenever its own breadcrumb effect publishes.
const BreadcrumbStateContext = createContext<BreadcrumbItem[] | null>(null);
const BreadcrumbPublishContext = createContext<((items: BreadcrumbItem[] | null) => void) | null>(
  null,
);

export function BreadcrumbProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<BreadcrumbItem[] | null>(null);
  return (
    <BreadcrumbPublishContext.Provider value={setItems}>
      <BreadcrumbStateContext.Provider value={items}>{children}</BreadcrumbStateContext.Provider>
    </BreadcrumbPublishContext.Provider>
  );
}

/** Read the current page-published trail (the global bar uses this). */
export function useBreadcrumbState(): BreadcrumbItem[] | null {
  return useContext(BreadcrumbStateContext);
}

/**
 * Publish a breadcrumb trail for the current page. Pass `null`/`undefined`
 * to defer to the route-config fallback. Clears on unmount so the next route
 * doesn't inherit a stale trail. Safe to call outside a provider (no-op).
 */
export function useBreadcrumbs(items: BreadcrumbItem[] | null | undefined): void {
  const setItems = useContext(BreadcrumbPublishContext);
  // Serialize the trail so the effect only re-runs when labels/hrefs change,
  // not on every render that produces a fresh array reference.
  const key = items ? items.map((c) => `${labelKey(c.label)}|${c.href ?? ''}`).join('>') : '';
  useEffect(() => {
    if (!setItems) return;
    setItems(items ?? null);
    return () => setItems(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, setItems]);
}

function labelKey(label: ReactNode): string {
  return typeof label === 'string' || typeof label === 'number' ? String(label) : '∎';
}
