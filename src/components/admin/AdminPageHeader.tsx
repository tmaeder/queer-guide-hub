import { AdminBreadcrumbs } from './frames/AdminArchetypeHeader';
import { AdminTitleBullet } from './AdminBullet';
import * as React from 'react';
import { hasAdminHeader } from '@/config/adminArchetypes';
import { Link, useLocation, useSearchParams } from 'react-router';
import { ArrowLeft } from '@/components/icons';
import { cn } from '@/lib/utils';
import { getNavItemByRoute } from '@/config/adminNavigation';
import { sanitizeRedirect } from '@/lib/authRedirect';

interface AdminPageHeaderProps {
  /** Optional context supplied by the page. The shell owns route orientation,
   *  so no second route label is added automatically. */
  eyebrow?: React.ReactNode | null;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  /** Optional explicit back link. When omitted, a `?from=` query param (a route)
   *  renders an automatic "← Back" link. */
  backTo?: { label: string; route: string };
  className?: string;
  children?: React.ReactNode;
}

/**
 * Static page header for the admin console — no motion imports
 * (admin tree forbids framer-motion / motion/react).
 *
 * Sits below the AdminShell breadcrumb bar and replaces ad-hoc <h1>
 * blocks across admin pages. Route orientation stays in the shell, so
 * pages only need to pass a title.
 */
export function AdminPageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  backTo,
  className,
  children,
}: AdminPageHeaderProps) {
  const sharedHeader = hasAdminHeader(useLocation().pathname);
  const [searchParams] = useSearchParams();

  const resolvedEyebrow = eyebrow;

  // Auto back-link: explicit prop wins, else a `?from=` route param.
  // Same-origin paths only: `?from=https://other.site` used to render a "Back"
  // link off the site, and admin routes skip the leave-site notice, so one
  // click left queer.guide with no warning. sanitizeRedirect is the guard the
  // login and onboarding redirects already use.
  const fromParam = sanitizeRedirect(searchParams.get('from'));
  const back =
    backTo ??
    (fromParam ? { route: fromParam, label: getNavItemByRoute(fromParam)?.label ?? 'Back' } : null);

  return (
    <header
      className={cn(
        'mb-4 flex flex-col gap-4 md:mb-6 sm:flex-row sm:items-end sm:justify-between',
        sharedHeader && 'pt-4',
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        {sharedHeader && !back && <AdminBreadcrumbs />}
        {back && (
          <Link
            to={back.route}
            className="mb-2 inline-flex items-center gap-1 text-2xs font-medium text-muted-foreground no-underline hover:text-foreground"
          >
            <ArrowLeft size={12} aria-hidden />
            Back to {back.label}
          </Link>
        )}
        {resolvedEyebrow && <p className="mb-2 text-xs text-muted-foreground">{resolvedEyebrow}</p>}
        <h1 className="m-0 flex items-center gap-4 font-display text-headline leading-tight text-foreground">
          <AdminTitleBullet />
          {title}
        </h1>
        {subtitle && <div className="mt-2 max-w-2xl text-13 text-muted-foreground">{subtitle}</div>}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
      {children && <div className="w-full">{children}</div>}
    </header>
  );
}
