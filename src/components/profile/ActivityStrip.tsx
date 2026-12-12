import {
  Activity,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  CircleCheck,
  Heart,
  MapPin,
  Megaphone,
  MessageSquare,
  PencilLine,
  Plane,
  Sparkles,
  UserPlus,
  Users,
  type LucideIcon,
} from '@/components/icons';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { useRecentActivity } from '@/hooks/useRecentActivity';
import { eventIcon, eventLabel } from '@/lib/activityLabels';

const ICON_MAP: Record<string, LucideIcon> = {
  Activity,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  CircleCheck,
  Heart,
  MapPin,
  Megaphone,
  MessageSquare,
  PencilLine,
  Plane,
  Sparkles,
  UserPlus,
  Users,
};

/** Short relative time in the page language ("5 min ago", "vor 5 Min."). */
function relativeTime(iso: string, locale: string, justNow: string): string {
  const then = new Date(iso).getTime();
  const diff = Math.max(0, Date.now() - then);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return justNow;
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'always', style: 'narrow' });
  if (minutes < 60) return rtf.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return rtf.format(-hours, 'hour');
  const days = Math.floor(hours / 24);
  if (days < 7) return rtf.format(-days, 'day');
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return rtf.format(-weeks, 'week');
  return new Date(iso).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}

interface ActivityStripProps {
  className?: string;
  limit?: number;
  /** Whose activity to show. Defaults to the signed-in user. */
  userId?: string;
  /** Render nothing (instead of an empty-state card) when there are no events.
   *  Used when viewing another user — their feed is empty either because they
   *  have none or because they haven't shared it; either way, show nothing. */
  hideWhenEmpty?: boolean;
}

/**
 * Compact recent-activity feed. Own feed by default; pass `userId` to show
 * another user's — RLS (`can_view_user_activity`) only returns rows when they've
 * opted in, so this never reveals private activity. Live via Realtime for self.
 */
export function ActivityStrip({ className, limit = 8, userId, hideWhenEmpty }: ActivityStripProps) {
  const { t, i18n } = useTranslation();
  const { events, loading } = useRecentActivity(limit, userId);

  if (loading) {
    if (hideWhenEmpty) return null;
    return <div className={cn('h-24 rounded-container bg-card animate-pulse', className)} />;
  }

  if (events.length === 0) {
    if (hideWhenEmpty) return null;
    return (
      <div className={cn('rounded-container bg-card p-4 text-sm text-muted-foreground', className)}>
        {t('profile.activity.empty', { defaultValue: 'No activity yet.' })}
      </div>
    );
  }

  return (
    <section
      className={cn('rounded-container bg-card p-6 shadow-soft', className)}
      aria-label={t('profile.activity.title', { defaultValue: 'Recent activity' })}
    >
      <h3 className="mb-4 font-sans text-title font-bold">
        {t('profile.activity.title', { defaultValue: 'Recent activity' })}
      </h3>
      {/* A vertical line with each event as a stop on it. */}
      <ol className="relative flex flex-col gap-4 before:absolute before:bottom-2 before:left-4 before:-translate-x-1/2 before:top-2 before:w-0.5 before:bg-border">
        {events.map((ev) => {
          const Icon = ICON_MAP[eventIcon(ev.event_type)] ?? Activity;
          return (
            <li key={ev.id} className="relative flex items-start gap-4">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full border-2 border-foreground bg-card">
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <div className="flex min-w-0 flex-1 items-baseline justify-between gap-2 pt-1">
                <p className="truncate text-15 text-foreground">
                  {t(`profile.activity.events.${ev.event_type.replace(/\./g, '_')}`, {
                    defaultValue: eventLabel(ev.event_type),
                  })}
                  {ev.points_delta > 0 && (
                    <span className="ms-2 text-13 font-bold tabular-nums text-muted-foreground">
                      {t('profile.activity.points', {
                        count: ev.points_delta,
                        defaultValue: `+${ev.points_delta} pts`,
                      })}
                    </span>
                  )}
                </p>
                <span className="shrink-0 text-13 tabular-nums text-muted-foreground">
                  {relativeTime(
                    ev.created_at,
                    i18n.language,
                    t('profile.activity.justNow', { defaultValue: 'just now' }),
                  )}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
