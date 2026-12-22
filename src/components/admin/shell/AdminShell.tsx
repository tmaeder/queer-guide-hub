import { useQueryClient } from '@tanstack/react-query';
/**
 * AdminShell -- Main layout wrapper for the unified admin console.
 * Replaces CMSShell with route-based navigation via react-router-dom Outlet.
 *
 * Features:
 * - Sidebar (persistent on desktop, drawer on mobile)
 * - Breadcrumbs bar derived from current route
 * - Content area rendered via <Outlet />
 * - Editor overlay support via React context (any child can open the CMS editor)
 * - Negative margins to break out of App.tsx Container maxWidth
 */

import {
  useState,
  useCallback,
  useEffect,
  lazy,
  Suspense,
  createContext,
  useContext,
  Fragment,
} from 'react';
import { Outlet, useLocation, useNavigate, Link } from 'react-router';
import { Skeleton } from '@/components/ui/skeleton';
import { LoadingRegion } from '@/components/ui/loading-region';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { useIsMobile } from '@/hooks/use-mobile';
import { Menu, Search } from '@/components/icons';
import { AdminSidebar } from './AdminSidebar';
import { OPEN_COMMAND_PALETTE_EVENT } from '@/components/admin/command-palette/commandPaletteBus';
import { ErrorBoundary } from '@/components/error/ErrorBoundary';
import { getBreadcrumbsForRoute, getRouteMinRole } from '@/config/adminNavigation';
import { hasAdoptedFrame } from '@/config/adminArchetypes';
import { roleAtLeast, type EffectiveRole } from '@/config/adminRoles';
import { useGranularRoles } from '@/hooks/useGranularRoles';
import { Lock } from '@/components/icons';
import { AdminCommandPaletteHost } from '@/components/admin/command-palette/AdminCommandPalette';
import { AdminCommandActionsProvider } from '@/components/admin/command-palette/useAdminCommandActions';
import { GlobalAdminActions } from '@/components/admin/command-palette/useGlobalAdminActions';
import { PAGE_GUTTER, PAGE_VERTICAL } from '@/components/layout/PageContainer';

// ── Editor Context ────────────────────────────────────────────────────────────

/** One entry in a review/edit queue (cockpit mode). */
export interface EditorQueueItem {
  contentType: string;
  itemId: string;
}

/** Ordered queue the editor steps through, with the active position. */
export interface EditorQueue {
  items: EditorQueueItem[];
  index: number;
}

interface EditorContext {
  contentType: string;
  itemId: string | null;
  queue?: EditorQueue;
}

interface AdminShellContextValue {
  effectiveRole?: EffectiveRole;
  /** Open the editor for one record, or — when `queue` is passed — over an ordered
   *  queue starting at `queue.index` (cockpit mode: N/M nav + auto-advance). */
  openEditor: (contentType: string, itemId: string | null, queue?: EditorQueue) => void;
  closeEditor: () => void;
}

// eslint-disable-next-line react-refresh/only-export-components
export const AdminShellContext = createContext<AdminShellContextValue>({
  openEditor: () => {},
  closeEditor: () => {},
});

// eslint-disable-next-line react-refresh/only-export-components
export function useAdminShell(): AdminShellContextValue {
  return useContext(AdminShellContext);
}

// ── Lazy-load the CMS editor ─────────────────────────────────────────────────

const CMSEditorLayout = lazy(() =>
  import('@/components/cms/editor/CMSEditorLayout').then((m) => ({
    default: m.CMSEditorLayout,
  })),
);

// ── Shell Skeleton ───────────────────────────────────────────────────────────

/** Skeleton loading placeholder that mimics the sidebar + content layout */
function ShellSkeleton() {
  return (
    <div style={{ minHeight: 'var(--admin-content-min-h)' }}>
      <LoadingRegion className="flex w-full">
        {/* Skeleton sidebar */}
        <div className="hidden md:block w-[260px] flex-shrink-0 border-r border-border bg-background p-4">
          <Skeleton className="w-40 h-6 mb-2" />
          <Skeleton className="w-24 h-4 mb-6" />
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="flex items-center gap-4 mb-2">
              <Skeleton className="h-7 w-7 rounded-element" />
              <Skeleton className="h-5" style={{ width: 80 + (i % 3) * 20 }} />
            </div>
          ))}
        </div>

        {/* Skeleton main content */}
        <div className="flex-1 p-6">
          <Skeleton className="w-[200px] h-8 mb-2" />
          <Skeleton className="w-[300px] h-5 mb-6" />
          <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 md:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-[120px] rounded-container" />
            ))}
          </div>
        </div>
      </LoadingRegion>
    </div>
  );
}

// ── Main Component ───────────────────────────────────────────────────────────

export function AdminShell() {
  const isMobile = useIsMobile();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  // Editor overlay state
  const [editor, setEditor] = useState<EditorContext | null>(null);

  // Close mobile drawer on route change
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
    setMobileOpen(false);
  }, [location.pathname, location.search]);

  const openEditor = useCallback(
    (contentType: string, itemId: string | null, queue?: EditorQueue) => {
      setEditor({ contentType, itemId, queue });
    },
    [],
  );

  const closeEditor = useCallback(() => {
    setEditor(null);
    const params = new URLSearchParams(location.search);
    if (params.get('editorTab') === 'editorial') {
      params.delete('editorTab');
      navigate({ pathname: location.pathname, search: params.toString() }, { replace: true });
    }
  }, [location.pathname, location.search, navigate]);

  // Move to a different position in the queue (cockpit prev/next + auto-advance).
  const navigateQueue = useCallback((index: number) => {
    setEditor((prev) => {
      if (!prev?.queue) return prev;
      const clamped = Math.max(0, Math.min(index, prev.queue.items.length - 1));
      const next = prev.queue.items[clamped];
      if (!next) return prev;
      return {
        contentType: next.contentType,
        itemId: next.itemId,
        queue: { ...prev.queue, index: clamped },
      };
    });
  }, []);

  const queryClient = useQueryClient();
  const handleEditorSaved = useCallback(
    (_id: string) => {
      void queryClient.invalidateQueries();
      window.dispatchEvent(new Event('cms:record-saved'));
    },
    [queryClient],
  );

  // Per-route role enforcement. AdminRouteGuard already gated console entry at
  // 'editor'; here each route's minRole (system → admin, automation → moderator,
  // content/import-review → editor) is enforced via the nav config so admin-only
  // pages can't be reached by URL even though the sidebar hides them.
  const { effectiveRole, loading: rolesLoading } = useGranularRoles();
  const requiredRole = getRouteMinRole(location.pathname);
  const routeDenied = !rolesLoading && !roleAtLeast(effectiveRole, requiredRole);
  // Avoid flashing restricted content while roles resolve on elevated routes.
  const routeGatingPending = rolesLoading && requiredRole !== 'editor';

  // Build breadcrumbs from current route
  const breadcrumbs = getBreadcrumbsForRoute(location.pathname);

  /**
   * The archetype migration switch.
   *
   * A page on a frame emits its own header — route line, title, filter row,
   * primary action — so the legacy breadcrumb bar and area hint above it would
   * be a THIRD and FOURTH heading band stacked on the same screen. ADOPTING
   * the header therefore retires those bands for that route.
   *
   * Keyed on adoption, NOT on registry membership: the registry already
   * describes all forty routes, so gating on membership would strip the
   * breadcrumbs from 35 unmigrated pages at once. Migration proceeds one
   * route at a time, and the app is shippable at every commit.
   *
   * Deliberately a PURE function of the pathname, not a context flag written
   * from a child's effect: `react-hooks/set-state-in-effect` is an ERROR
   * across the admin tree, and a render-phase read has no ordering hazard.
   */
  const reviewWorkspace = location.pathname === '/admin' && !editor;
  const onArchetypeFrame = reviewWorkspace || hasAdoptedFrame(location.pathname);

  // Sidebar component
  const sidebar = <AdminSidebar />;

  return (
    <AdminShellContext.Provider value={{ openEditor, closeEditor, effectiveRole }}>
      <AdminCommandActionsProvider>
        <AdminCommandPaletteHost />
        <GlobalAdminActions />
        <a
          href="#admin-main-content"
          className="absolute -left-[9999px] top-2 z-[2000] px-4 py-2 bg-background text-foreground no-underline font-semibold focus:left-2 focus:outline-2 focus:outline-[hsl(var(--foreground))]"
        >
          Skip to admin content
        </a>
        <div
          className={
            reviewWorkspace
              ? 'flex w-full overflow-hidden bg-surface-container-low'
              : 'flex w-full bg-surface-container-low'
          }
          style={{
            minHeight: 'var(--admin-content-min-h)',
            height: reviewWorkspace ? 'var(--admin-content-min-h)' : undefined,
          }}
        >
          {/* Sidebar -- drawer on mobile, persistent on desktop */}
          {isMobile ? (
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              {/* aria-label, not a SheetTitle: the drawer's whole body IS the
                  nav, and a visible heading above it would be chrome the desktop
                  sidebar does not have. Without a name this is a role="dialog"
                  with nothing to announce. */}
              <SheetContent
                side="left"
                className="w-[min(300px,85vw)] p-0"
                aria-label="Admin navigation"
              >
                <AdminSidebar inDrawer />
              </SheetContent>
            </Sheet>
          ) : (
            <div className="flex-shrink-0">{sidebar}</div>
          )}

          {/* Main content */}
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
            {/* Mobile top bar: menu + current page + ⌘K */}
            {isMobile && (
              <div
                className={`sticky top-0 z-[1200] flex items-center gap-2 border-b border-border bg-background pb-1 pt-[calc(0.25rem+var(--safe-top))] ${PAGE_GUTTER}`}
              >
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-11 w-11 p-0"
                  aria-label="Open admin navigation"
                  onClick={() => setMobileOpen(true)}
                >
                  <Menu size={18} />
                </Button>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                  {breadcrumbs[breadcrumbs.length - 1]?.label ?? 'Admin'}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-11 w-11 p-0"
                  aria-label="Open command palette"
                  onClick={() => window.dispatchEvent(new Event(OPEN_COMMAND_PALETTE_EVENT))}
                >
                  <Search size={16} />
                </Button>
              </div>
            )}

            {/* Breadcrumb bar (hidden on mobile: the top bar already names the page) */}
            {breadcrumbs.length > 1 && !onArchetypeFrame && (
              <div
                className={`${isMobile ? 'hidden' : 'flex'} ${PAGE_GUTTER} py-2.5 bg-background border-b border-border items-center min-h-11`}
              >
                <Breadcrumb>
                  <BreadcrumbList className="flex-nowrap text-13">
                    {breadcrumbs.map((crumb, i) => {
                      const isLast = i === breadcrumbs.length - 1;
                      return (
                        <Fragment key={i}>
                          {i > 0 && <BreadcrumbSeparator />}
                          <BreadcrumbItem>
                            {isLast || !crumb.route ? (
                              <BreadcrumbPage className="font-semibold whitespace-nowrap overflow-hidden text-ellipsis max-w-[150px] sm:max-w-[300px] md:max-w-[500px] inline-block">
                                {crumb.label}
                              </BreadcrumbPage>
                            ) : (
                              <BreadcrumbLink
                                asChild
                                className="font-medium whitespace-nowrap hover:underline"
                              >
                                <Link to={crumb.route}>{crumb.label}</Link>
                              </BreadcrumbLink>
                            )}
                          </BreadcrumbItem>
                        </Fragment>
                      );
                    })}
                  </BreadcrumbList>
                </Breadcrumb>
              </div>
            )}

            {/* Content area */}
            {/* The ONE owner of admin page spacing. Pages render bare content —
              they must not add their own px/py/max-w on top, which is what
              produced 48px gutters on some pages and 16px on others across six
              different content widths. Same gutter ladder and cap as the public
              tree, so /admin reads as the same product. */}
            <main
              id="admin-main-content"
              tabIndex={-1}
              // The admin console scrolls THIS element, not the window, so
              // ScrollManager has to be told where to look — without the
              // marker it would reset a window that never moves and admin
              // would keep landing at the previous page's offset.
              data-scroll-container=""
              className={
                reviewWorkspace
                  ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
                  : `flex-1 overflow-auto ${PAGE_GUTTER} ${isMobile ? 'py-4' : PAGE_VERTICAL}`
              }
            >
              <div
                className={
                  reviewWorkspace ? 'flex min-h-0 flex-1 flex-col' : 'mx-auto w-full max-w-page'
                }
              >
                {/* Editor overlay takes priority when open */}
                {editor ? (
                  <Suspense fallback={<ShellSkeleton />}>
                    <CMSEditorLayout
                      contentType={editor.contentType}
                      itemId={editor.itemId}
                      queue={editor.queue}
                      onNavigate={navigateQueue}
                      onClose={closeEditor}
                      onSaved={handleEditorSaved}
                    />
                  </Suspense>
                ) : (
                  <ErrorBoundary>
                    <div
                      key={location.pathname}
                      className={
                        reviewWorkspace
                          ? 'relative min-h-0 flex-1 overflow-hidden'
                          : 'content-enter'
                      }
                    >
                      {routeDenied ? (
                        <div
                          className="flex flex-col items-center gap-2 rounded-container bg-muted/30 p-8 text-center"
                          role="alert"
                        >
                          <Lock className="h-6 w-6 text-muted-foreground" aria-hidden />
                          <p className="text-13 font-medium">You don't have access to this area</p>
                          <p className="text-2xs text-muted-foreground">
                            Requires {requiredRole} role. Ask an admin if you need it.
                          </p>
                          <Button variant="outline" size="sm" onClick={() => navigate('/admin')}>
                            Back to Review queue
                          </Button>
                        </div>
                      ) : routeGatingPending ? (
                        <Skeleton className="h-64 w-full rounded-container" />
                      ) : (
                        <Outlet />
                      )}
                    </div>
                  </ErrorBoundary>
                )}
              </div>
            </main>
          </div>
        </div>
      </AdminCommandActionsProvider>
    </AdminShellContext.Provider>
  );
}
