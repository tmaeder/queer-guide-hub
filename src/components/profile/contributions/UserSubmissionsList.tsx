import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/hooks/useAuth';
import { usePublishedSubmissionLinks } from '@/hooks/usePublishedSubmissionLinks';
import { useSubmissionRejectionReasons } from '@/hooks/useSubmissionRejectionReasons';
import { useUserSubmissions } from '@/hooks/useUserSubmissions';
import { describeRejection } from '@/lib/submissionRejectionReasons';

const DECLINED = ['rejected', 'duplicate', 'needs_info'];

/** The signed-in user's community submissions with review status. Own profile only. */
export function UserSubmissionsList() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { data: submissions = [], isLoading } = useUserSubmissions(user?.id, true);
  const hasRejected = submissions.some((s) => !s.promoted && s.status === 'rejected');
  const { data: reasons = {} } = useSubmissionRejectionReasons(!!user?.id && hasRejected);
  const { data: liveLinks = {} } = usePublishedSubmissionLinks(submissions);

  if (isLoading) {
    return <div className="h-20 rounded-container bg-card" />;
  }
  if (submissions.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('profile.submissions.empty')}</p>;
  }

  return (
    <ul className="flex flex-col gap-2">
      {submissions.map((s) => (
        <li key={s.id} className="flex flex-col gap-1 rounded-element bg-card px-4 py-2">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium truncate">
                {s.promoted_to_id && liveLinks[s.promoted_to_id] ? (
                  <LocalizedLink
                    to={liveLinks[s.promoted_to_id]}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {s.name ?? s.content_type}{' '}
                    <span className="sr-only">
                      {t('profile.submissions.opensInNewTab', '(opens in a new tab)')}
                    </span>
                  </LocalizedLink>
                ) : (
                  (s.name ?? s.content_type)
                )}
              </p>
              <p className="text-2xs uppercase tracking-wider text-muted-foreground">
                {t(`contributeForm.types.${s.content_type}`, { defaultValue: s.content_type })} ·{' '}
                {new Date(s.submitted_at).toLocaleDateString(i18n.language)}
              </p>
            </div>
            <Badge variant={s.promoted ? 'default' : 'outline'} className="rounded-badge shrink-0">
              {t(`profile.submissions.status.${s.promoted ? 'published' : s.status}`, {
                defaultValue: s.promoted ? 'published' : s.status,
              })}
            </Badge>
          </div>
          {!s.promoted && DECLINED.includes(s.status) && (
            <SubmissionReason
              status={s.status}
              note={s.reviewer_notes}
              checks={describeRejection(reasons[s.id] ?? [], t, i18n.language)}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * Why a submission was declined: the reviewer's note, else the failed
 * automatic checks, else (for a rejection) a plain line, so a rejected
 * submission never shows no reason at all.
 */
function SubmissionReason({
  status,
  note,
  checks,
}: {
  status: string;
  note: string | null;
  checks: string[];
}) {
  const { t } = useTranslation();
  if (note) {
    return <p className="text-sm text-muted-foreground">{note}</p>;
  }
  if (checks.length === 0) {
    if (status !== 'rejected') return null;
    return <p className="text-sm text-muted-foreground">{t('profile.submissions.noReason')}</p>;
  }
  return (
    <div className="text-sm text-muted-foreground">
      <p>{t('profile.submissions.notPublished')}</p>
      <ul className="list-disc pl-4">
        {checks.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </div>
  );
}
