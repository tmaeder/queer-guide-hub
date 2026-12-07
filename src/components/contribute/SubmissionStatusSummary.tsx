import { useTranslation } from 'react-i18next';
import { ArrowRight } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useAuth } from '@/hooks/useAuth';
import { summarizeSubmissions, useUserSubmissions } from '@/hooks/useUserSubmissions';
import { cn } from '@/lib/utils';

/**
 * "Your submissions: 2 in review · 5 accepted", linking to the full list on
 * the profile Activity tab. Renders nothing signed out or with no submissions.
 * ponytail: counts the hook's latest 50; add a count RPC if that ever matters.
 */
export function SubmissionStatusSummary({
  className,
  onNavigate,
}: {
  className?: string;
  /** Close the surrounding menu or dialog. */
  onNavigate?: () => void;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { data: submissions = [] } = useUserSubmissions(user?.id, !!user);
  if (!user || submissions.length === 0) return null;

  const { inReview, accepted, declined } = summarizeSubmissions(submissions);
  const parts = [
    inReview > 0 &&
      t('contribute.status.inReview', { count: inReview, defaultValue: '{{count}} in review' }),
    accepted > 0 &&
      t('contribute.status.accepted', { count: accepted, defaultValue: '{{count}} accepted' }),
    declined > 0 &&
      t('contribute.status.declined', { count: declined, defaultValue: '{{count}} declined' }),
  ].filter(Boolean);
  if (parts.length === 0) return null;

  return (
    <LocalizedLink
      to={`/user/${user.id}/activity#contribution-submissions`}
      onClick={onNavigate}
      className={cn(
        'flex min-h-11 items-center gap-2 rounded-element bg-surface-container px-4 py-2 text-sm no-underline transition-colors hover:bg-surface-container-high',
        className,
      )}
    >
      <span className="font-bold">{t('contribute.status.label', 'Your submissions')}</span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{parts.join(' · ')}</span>
      <ArrowRight size={14} aria-hidden className="shrink-0 text-muted-foreground" />
    </LocalizedLink>
  );
}
